export * as Mux from "./mux.js"

import { Cause, Deferred, Effect, Queue, Result, Stream } from "effect"
import type { Frames } from "./frames.js"
import type { Carrier } from "./link.js"
import type { FsError } from "./wire.js"
import {
  CONTROL_CHANNEL,
  ChannelError,
  DEFAULT_BUDGETS,
  INITIAL_CONTROL_CREDIT,
  MAX_CONCURRENT_CHANNELS,
  MAX_CONTROL_MESSAGE,
  MAX_PAYLOAD,
  MAX_WINDOW,
  MIN_CHANNEL_WINDOW,
  PER_CHANNEL_BULK_CREDIT,
  RELAYED_BULK_PAYLOAD,
  RELAYED_PER_CHANNEL_BULK_CREDIT,
  RESET_TOMBSTONE_CAP,
  ResetCode,
  classOfOpen,
  decodeFrame,
  defaultSupportedChannels,
  encodeFrame,
  quantumOfClass,
  truncateReason,
  type Channel,
  type ChannelClass,
  type DynamicChannelState,
  type Frame,
  type FrameError,
  type IncomingChannel,
  type OpenAckPayload,
  type OpenOptions,
  type OpenPayload,
  type OutboundPiece,
  type Session,
  type Settings,
} from "./mux/protocol.js"

export {
  BulkReadOpen,
  BulkWriteOpen,
  BulkWriteOutcome,
  CONTROL_CHANNEL,
  ChannelError,
  DEFAULT_BUDGETS,
  DEFAULT_BULK_CREDIT,
  DEFAULT_CONTROL_CREDIT,
  Flag,
  HEADER_LEN,
  INITIAL_CONTROL_CREDIT,
  Kind,
  MAX_CONCURRENT_CHANNELS,
  MAX_CONTROL_MESSAGE,
  MAX_PAYLOAD,
  MAX_REASON_BYTES,
  MAX_WINDOW,
  MIN_CHANNEL_WINDOW,
  OpenAckPayload,
  OpenPayload,
  PER_CHANNEL_BULK_CREDIT,
  RELAYED_BULK_CREDIT,
  RELAYED_BULK_PAYLOAD,
  RELAYED_PER_CHANNEL_BULK_CREDIT,
  RESET_TOMBSTONE_CAP,
  ResetCode,
  ResumableState,
  Settings,
  WORKERD_BUDGETS,
  continues,
  decodeBulkWriteOutcome,
  decodeFrame,
  encodeBulkWriteOutcome,
  encodeFrame,
  isMuxFrame,
  type Budgets,
  type Channel,
  type ChannelClass,
  type Frame,
  type FrameError,
  type IncomingChannel,
  type OpenOptions,
  type Session,
} from "./mux/protocol.js"

/**
 * Opens a `mux-v1` multiplexed session over an authenticated Noise carrier.
 *
 * Channel 1 (`control`) carries `ToWorker`/`FromWorker` JSON messages with `MSG_END` at Tier 1 priority, preempting
 * active `bulk`/`forward`/`mcp` transfers after at most one Noise frame. Dynamic channels (`>= 2`) enforce strict
 * receiver-budgeted per-channel flow control and end-to-end sender backpressure.
 */
export const open = <In, Out>(
  carrier: Carrier,
  ciphers: Frames.Ciphers,
  codec: Frames.Codec<In, Out>,
  options: OpenOptions,
) =>
  Effect.gen(function* () {
    const scope = yield* Effect.scope
    const budgets = options.budgets ?? DEFAULT_BUDGETS
    const supported = options.supportedChannels ?? defaultSupportedChannels
    const initial = options.initialState
    const isHome = options.role === "home"

    const relayed = options.relayed ?? false
    let peerMaxBulkPayload = initial?.mb ?? (relayed ? RELAYED_BULK_PAYLOAD : MAX_PAYLOAD)
    let peerSettingsReceived = initial?.ps ?? false
    let nextChannelID = initial?.nc ?? (isHome ? 3 : 2)
    let lastRemoteChannelID = initial?.lr ?? 0
    let peerGoAway: number | undefined
    let localGoAway = false
    let closed = false

    const availableBudget = {
      pty: budgets.pty,
      mcp: budgets.mcp,
      bulk: budgets.bulk,
    }
    const budgetWaiters: Record<keyof typeof availableBudget, Array<Deferred.Deferred<void, ChannelError>>> = {
      pty: [],
      mcp: [],
      bulk: [],
    }

    const budgetKey = (channelClass: ChannelClass): keyof typeof availableBudget =>
      channelClass === "forward" ? "bulk" : channelClass

    const wakeBudgetWaiters = (key: keyof typeof availableBudget) => {
      for (const waiter of budgetWaiters[key].splice(0)) Deferred.doneUnsafe(waiter, Effect.void)
    }

    const releaseBudget = (key: keyof typeof availableBudget, amount: number) => {
      availableBudget[key] += amount
      wakeBudgetWaiters(key)
    }

    const returnBudget = (ch: DynamicChannelState) => {
      if (ch.reservedBudget === 0) return
      const amount = ch.reservedBudget
      ch.reservedBudget = 0
      releaseBudget(budgetKey(ch.channelClass), amount)
    }

    const ch1 = {
      sendCredit: initial?.cs ?? INITIAL_CONTROL_CREDIT,
      recvCredit: initial?.cr ?? budgets.control,
      consumed: initial?.cc ?? 0,
      window: initial?.cw ?? budgets.control,
      outbound: [] as OutboundPiece[],
      pendingIn: [] as Uint8Array[],
      pendingInBytes: 0,
      pendingInUncounted: 0,
      inboxBytes: 0,
      sendingPartial: false,
      receivingPartial: false,
    }

    const tier0: Frame[] = []
    const dynamicChannels = new Map<number, DynamicChannelState>()
    const pendingIncoming = new Set<number>()
    const tier2Order: number[] = []
    const tier3Order: number[] = []
    const tombstones = new Set<number>()
    const tombstoneOrder: number[] = []

    const controlInbox = yield* Queue.unbounded<{ readonly message: In; readonly bytes: number }, Cause.Done>()
    const controlPendingEncode = yield* Queue.unbounded<Out>()
    const wake = yield* Queue.dropping<void>(1)

    const notifyWriter = () => {
      if (!closed) Queue.offerUnsafe(wake, undefined)
    }

    const notifyState = () => {
      options.onStateChange?.()
    }

    const recordTombstone = (channelID: number) => {
      if (tombstones.has(channelID)) return
      tombstones.add(channelID)
      tombstoneOrder.push(channelID)
      if (tombstoneOrder.length > RESET_TOMBSTONE_CAP) {
        const oldest = tombstoneOrder.shift()
        if (oldest !== undefined) tombstones.delete(oldest)
      }
    }

    const isClosedChannelID = (channelID: number) => {
      if (tombstones.has(channelID)) return true
      if (channelID < 2 || dynamicChannels.has(channelID) || pendingIncoming.has(channelID)) return false
      return (channelID % 2 === 1) === isHome ? channelID < nextChannelID : channelID <= lastRemoteChannelID
    }

    const channelListeners = new Set<(open: number) => void>()
    const notifyBusy = () => {
      options.onBusyChange?.(dynamicChannels.size)
      for (const listener of channelListeners) listener(dynamicChannels.size)
      notifyState()
    }

    const enqueueTier0 = (frame: Frame) => {
      if (closed) return
      tier0.push(frame)
      notifyWriter()
    }

    const removeOrder = (list: number[], id: number) => {
      const idx = list.indexOf(id)
      if (idx >= 0) list.splice(idx, 1)
    }

    const releaseChannel = (ch: DynamicChannelState, error?: ChannelError) => {
      if (ch.closed) return
      ch.closed = true
      recordTombstone(ch.id)
      dynamicChannels.delete(ch.id)
      removeOrder(tier2Order, ch.id)
      removeOrder(tier3Order, ch.id)
      returnBudget(ch)
      ch.outbound.length = 0
      ch.outboundBytes = 0
      const failure = error ?? new ChannelError({ code: ResetCode.Cancel, message: "Channel closed" })
      for (const waiter of ch.drainWaiters.splice(0)) Deferred.doneUnsafe(waiter, Effect.fail(failure))
      for (const waiter of ch.finWaiters.splice(0)) Deferred.doneUnsafe(waiter, Effect.fail(failure))
      if (ch.ackDeferred) Deferred.doneUnsafe(ch.ackDeferred, Effect.fail(failure))
      if (error) Queue.failCauseUnsafe(ch.inbound, Cause.fail(error))
      if (!error) Queue.endUnsafe(ch.inbound)
      notifyBusy()
    }

    const maybeFinalizeChannel = (ch: DynamicChannelState) => {
      if (ch.localFinSent && ch.remoteFin) releaseChannel(ch)
    }

    const endAll = Effect.suspend(() => {
      if (closed) return Effect.void
      closed = true
      const linkClosed = new ChannelError({ code: ResetCode.Cancel, message: "Link closed" })
      for (const ch of [...dynamicChannels.values()]) releaseChannel(ch, linkClosed)
      for (const list of Object.values(budgetWaiters)) {
        for (const waiter of list.splice(0)) Deferred.doneUnsafe(waiter, Effect.fail(linkClosed))
      }
      Queue.endUnsafe(controlInbox)
      notifyState()
      return Effect.all([Queue.shutdown(controlPendingEncode), Queue.shutdown(wake)], { discard: true })
    })

    const sendControlWindowIfReady = () => {
      if (closed || ch1.consumed === 0) return
      const inboxEmpty = Queue.sizeUnsafe(controlInbox) === 0
      if (ch1.consumed < Math.floor(ch1.window / 2) && !(inboxEmpty && ch1.recvCredit < MAX_PAYLOAD)) return
      const inc = ch1.consumed
      ch1.consumed = 0
      ch1.recvCredit += inc
      enqueueTier0({ _tag: "WindowUpdate", channelID: CONTROL_CHANNEL, increment: inc })
    }

    const sendChannelWindow = (ch: DynamicChannelState, consumedBytes: number) => {
      if (ch.closed || ch.remoteFin || consumedBytes <= 0 || ch.recvWindow === 0) return
      ch.consumedSinceUpdate += consumedBytes
      if (ch.consumedSinceUpdate < Math.floor(ch.recvWindow / 2)) return
      const inc = ch.consumedSinceUpdate
      ch.consumedSinceUpdate = 0
      ch.recvCredit += inc
      enqueueTier0({ _tag: "WindowUpdate", channelID: ch.id, increment: inc })
    }

    const makeChannelHandle = (
      ch: DynamicChannelState,
      ack: Extract<OpenAckPayload, { readonly ok: true }>,
    ): Channel => {
      const chunks = Stream.fromEffectRepeat(
        Queue.take(ch.inbound).pipe(Effect.tap((chunk) => Effect.sync(() => sendChannelWindow(ch, chunk.byteLength)))),
      ).pipe(
        Stream.catchCause((cause) => {
          const failure = Cause.squash(cause)
          if (Cause.isDone(failure)) return Stream.empty
          if (failure instanceof ChannelError) return Stream.fail(failure)
          return Stream.failCause(cause)
        }),
      )

      const send = (bytes: Uint8Array, sendOpts?: { readonly msgEnd?: boolean }) =>
        Effect.suspend(() => {
          if (ch.closed || ch.localFinQueued)
            return Effect.fail(new ChannelError({ code: ResetCode.Cancel, message: "Channel closed for writing" }))
          if (bytes.byteLength === 0 && !sendOpts?.msgEnd) return Effect.void
          ch.outbound.push({ bytes, offset: 0, msgEnd: sendOpts?.msgEnd ?? false })
          ch.outboundBytes += bytes.byteLength
          notifyWriter()
          const highWater = Math.max(ch.sendWindow, 256 * 1024)
          if (ch.outboundBytes < highWater) return Effect.void
          const waiter = Deferred.makeUnsafe<void, ChannelError>()
          ch.drainWaiters.push(waiter)
          return Deferred.await(waiter)
        })

      const finish = () =>
        Effect.suspend(() => {
          if (ch.localFinSent) return Effect.void
          if (ch.closed)
            return Effect.fail(new ChannelError({ code: ResetCode.Cancel, message: "Channel closed before finish" }))
          ch.localFinQueued = true
          notifyWriter()
          const waiter = Deferred.makeUnsafe<void, ChannelError>()
          ch.finWaiters.push(waiter)
          return Deferred.await(waiter)
        })

      const reset = (code: ResetCode, reason?: string) => {
        if (ch.closed) return
        const safeReason = truncateReason(reason)
        recordTombstone(ch.id)
        enqueueTier0({
          _tag: "Reset",
          channelID: ch.id,
          code,
          ...(safeReason === undefined ? {} : { reason: safeReason }),
        })
        releaseChannel(ch, new ChannelError({ code, message: safeReason ?? "Channel reset" }))
      }

      return { id: ch.id, ack, chunks, send, finish, reset }
    }

    const pickNextFrame = (): Frame | undefined => {
      if (tier0.length > 0) return tier0.shift()

      // Tier 1: strict-priority pre-opened control channel (`ch 1`)
      if (ch1.outbound.length > 0 && ch1.sendCredit > 0) {
        const head = ch1.outbound[0]
        const remaining = head.bytes.byteLength - head.offset
        const take = Math.min(remaining, MAX_PAYLOAD, ch1.sendCredit)
        const slice = head.bytes.subarray(head.offset, head.offset + take)
        head.offset += take
        ch1.sendCredit -= take
        const done = head.offset >= head.bytes.byteLength
        if (done) ch1.outbound.shift()
        ch1.sendingPartial = !done
        return {
          _tag: "Data",
          channelID: CONTROL_CHANNEL,
          fin: false,
          msgEnd: done && head.msgEnd,
          payload: slice,
        }
      }

      // Tier 2: interactive `pty` channels (round-robin)
      const ptyFrame = takeDynamicFrame(tier2Order, MAX_PAYLOAD)
      if (ptyFrame) return ptyFrame

      // Tier 3: weighted DRR across `mcp`, `forward`, `bulk`
      return takeDynamicFrame(tier3Order, peerMaxBulkPayload)
    }

    const takeDynamicFrame = (order: number[], maxChunkCap: number): Frame | undefined => {
      const count = order.length
      if (count === 0) return undefined
      const maxSlice = Math.min(MAX_PAYLOAD, maxChunkCap)

      for (let visited = 0; visited < count; visited++) {
        const id = order.shift()
        if (id === undefined) break
        const ch = dynamicChannels.get(id)
        if (!ch || ch.closed) continue
        order.push(id)

        if (ch.outbound.length === 0) {
          if (ch.localFinQueued && !ch.localFinSent) {
            ch.localFinSent = true
            for (const waiter of ch.finWaiters.splice(0)) Deferred.doneUnsafe(waiter, Effect.void)
            maybeFinalizeChannel(ch)
            return { _tag: "Data", channelID: id, fin: true, msgEnd: false, payload: new Uint8Array(0) }
          }
          ch.deficit = 0
          continue
        }

        if (ch.sendCredit === 0) continue

        const quantum = quantumOfClass(ch.channelClass, relayed)
        if (ch.deficit <= 0) ch.deficit += quantum
        const head = ch.outbound[0]
        const remaining = head.bytes.byteLength - head.offset
        const cap = Math.min(remaining, maxSlice, ch.sendCredit, Math.max(ch.deficit, 1))
        const slice = head.bytes.subarray(head.offset, head.offset + cap)
        head.offset += cap
        ch.outboundBytes -= cap
        ch.sendCredit -= cap
        ch.deficit = Math.max(0, ch.deficit - cap)

        const pieceDone = head.offset >= head.bytes.byteLength
        if (pieceDone) ch.outbound.shift()
        const msgEnd = pieceDone && head.msgEnd

        const sendFinNow = ch.outbound.length === 0 && ch.localFinQueued && !ch.localFinSent
        if (sendFinNow) {
          ch.localFinSent = true
          for (const waiter of ch.finWaiters.splice(0)) Deferred.doneUnsafe(waiter, Effect.void)
        }

        const lowWater = Math.max(Math.floor(ch.sendWindow / 2), 128 * 1024)
        if (ch.outboundBytes <= lowWater && ch.drainWaiters.length > 0) {
          for (const waiter of ch.drainWaiters.splice(0)) Deferred.doneUnsafe(waiter, Effect.void)
        }

        if (sendFinNow) maybeFinalizeChannel(ch)
        return { _tag: "Data", channelID: id, fin: sendFinNow, msgEnd, payload: slice }
      }
      return undefined
    }

    const currentSettings = (): Settings => ({
      version: 1,
      controlCredit: budgets.control,
      maxBulkPayload: relayed ? RELAYED_BULK_PAYLOAD : MAX_PAYLOAD,
      channels: [...supported],
    })

    if (options.sendSettings !== false) enqueueTier0({ _tag: "Settings", settings: currentSettings() })

    yield* Effect.addFinalizer(() => endAll)

    // Control encoder fiber: serializes outbound `control` JSON messages into `ch1.outbound` without blocking callers.
    yield* Effect.forkScoped(
      Effect.forever(
        Effect.flatMap(Queue.take(controlPendingEncode), (message) =>
          Effect.flatMap(codec.encode(message), (bytes) =>
            bytes.byteLength > MAX_CONTROL_MESSAGE
              ? Effect.fail("TooLong" as const)
              : Effect.sync(() => {
                  ch1.outbound.push({ bytes, offset: 0, msgEnd: true })
                  notifyWriter()
                }),
          ),
        ),
      ).pipe(Effect.ignore, Effect.ensuring(endAll)),
    )

    // Single outbound DRR writer fiber.
    yield* Effect.forkScoped(
      Effect.forever(
        Effect.gen(function* () {
          const frame = pickNextFrame()
          if (!frame) {
            yield* Queue.take(wake)
            return
          }
          const plaintext = yield* Effect.fromResult(encodeFrame(frame))
          const ciphertext = yield* Effect.fromResult(ciphers.send.encrypt(plaintext))
          yield* carrier.send(ciphertext)
          notifyState()
        }),
      ).pipe(Effect.ignore, Effect.ensuring(endAll)),
    )

    const perChannelCapFor = (channelClass: ChannelClass, requested: number) =>
      channelClass === "bulk" || channelClass === "forward"
        ? Math.min(
            requested,
            relayed
              ? RELAYED_PER_CHANNEL_BULK_CREDIT
              : Math.min(PER_CHANNEL_BULK_CREDIT, Math.max(MIN_CHANNEL_WINDOW, Math.floor(budgets.bulk / 2))),
          )
        : requested

    const reserveBudget = (key: keyof typeof availableBudget, requested: number, minRequired: number) =>
      Effect.gen(function* () {
        while (true) {
          if (closed) return yield* Effect.fail(new ChannelError({ code: ResetCode.Cancel, message: "Link closed" }))
          if (peerGoAway !== undefined || localGoAway)
            return yield* Effect.fail(new ChannelError({ code: ResetCode.Superseded, message: "Link superseded" }))
          if (requested === 0) return 0
          if (availableBudget[key] >= minRequired) {
            const take = Math.min(requested, availableBudget[key])
            availableBudget[key] -= take
            return take
          }
          const waiter = Deferred.makeUnsafe<void, ChannelError>()
          budgetWaiters[key].push(waiter)
          yield* Deferred.await(waiter).pipe(
            Effect.onInterrupt(() =>
              Effect.sync(() => {
                const idx = budgetWaiters[key].indexOf(waiter)
                if (idx >= 0) budgetWaiters[key].splice(idx, 1)
              }),
            ),
          )
        }
      })

    const reserveChannel = (channelClass: ChannelClass, credit: number) =>
      Effect.gen(function* () {
        const key = budgetKey(channelClass)
        const requested = perChannelCapFor(channelClass, credit)
        const minRequired = requested > 0 ? Math.min(requested, MIN_CHANNEL_WINDOW) : 0
        const reserved = yield* reserveBudget(key, requested, minRequired)
        return { reserved, release: () => releaseBudget(key, reserved) }
      })

    const registerChannel = (ch: DynamicChannelState) => {
      dynamicChannels.set(ch.id, ch)
      ;(ch.channelClass === "pty" ? tier2Order : tier3Order).push(ch.id)
      notifyBusy()
    }

    const rejectOpen = (channelID: number, code: ResetCode, message: string, fsError?: FsError) => {
      recordTombstone(channelID)
      enqueueTier0({
        _tag: "OpenAck",
        channelID,
        ack: { ok: false, code, message, ...(fsError === undefined ? {} : { fsError }) },
      })
    }

    const handleFrame = (frame: Frame): Effect.Effect<void, FrameError> => {
      switch (frame._tag) {
        case "Settings": {
          if (frame.settings.maxBulkPayload !== undefined) peerMaxBulkPayload = frame.settings.maxBulkPayload
          if (!peerSettingsReceived) {
            peerSettingsReceived = true
            const delta = frame.settings.controlCredit - INITIAL_CONTROL_CREDIT
            if (delta > 0) {
              if (ch1.sendCredit + delta > MAX_WINDOW) return Effect.fail("FlowControl")
              ch1.sendCredit += delta
              notifyWriter()
            }
          }
          return Effect.void
        }
        case "WindowUpdate": {
          if (frame.channelID === CONTROL_CHANNEL) {
            if (ch1.sendCredit + frame.increment > MAX_WINDOW) return Effect.fail("FlowControl")
            ch1.sendCredit += frame.increment
            notifyWriter()
            return Effect.void
          }
          if (isClosedChannelID(frame.channelID)) return Effect.void
          const ch = dynamicChannels.get(frame.channelID)
          if (!ch) return Effect.fail("BadFrame")
          if (ch.sendCredit + frame.increment > MAX_WINDOW) return Effect.fail("FlowControl")
          ch.sendCredit += frame.increment
          if (ch.sendCredit > ch.sendWindow) ch.sendWindow = ch.sendCredit
          notifyWriter()
          return Effect.void
        }
        case "Open": {
          const expectedEven = isHome
          if ((frame.channelID % 2 === 0) !== expectedEven || frame.channelID <= lastRemoteChannelID)
            return Effect.fail("BadFrame")
          lastRemoteChannelID = frame.channelID
          if (localGoAway) {
            rejectOpen(frame.channelID, ResetCode.Superseded, "Link draining")
            return Effect.void
          }
          if (dynamicChannels.size + pendingIncoming.size >= MAX_CONCURRENT_CHANNELS) {
            rejectOpen(frame.channelID, ResetCode.FlowControl, "Too many concurrent channels")
            return Effect.void
          }
          if (!options.onOpen) {
            rejectOpen(frame.channelID, ResetCode.Unsupported, `Unsupported channel kind: ${frame.open.kind}`)
            return Effect.void
          }
          const channelClass = classOfOpen(frame.open)
          pendingIncoming.add(frame.channelID)
          let settled = false
          const incoming: IncomingChannel = {
            id: frame.channelID,
            open: frame.open,
            accept: (ack) =>
              Effect.uninterruptibleMask((restore) =>
                Effect.gen(function* () {
                  if (settled || closed || localGoAway || tombstones.has(frame.channelID)) return undefined
                  settled = true
                  const { reserved, release } = yield* restore(reserveChannel(channelClass, ack.initialCredit))
                  pendingIncoming.delete(frame.channelID)
                  if (closed || localGoAway || tombstones.has(frame.channelID)) {
                    release()
                    return undefined
                  }
                  const ch: DynamicChannelState = {
                    id: frame.channelID,
                    channelClass,
                    recvWindow: reserved,
                    reservedBudget: reserved,
                    sendCredit: frame.open.initialCredit,
                    sendWindow: frame.open.initialCredit,
                    recvCredit: reserved,
                    consumedSinceUpdate: 0,
                    localFinQueued: false,
                    localFinSent: false,
                    remoteFin: frame.open.kind === "bulk-read",
                    closed: false,
                    deficit: 0,
                    outbound: [],
                    outboundBytes: 0,
                    drainWaiters: [],
                    finWaiters: [],
                    inbound: Effect.runSync(Queue.unbounded()),
                  }
                  registerChannel(ch)
                  const ackPayload: Extract<OpenAckPayload, { readonly ok: true }> = {
                    ok: true,
                    initialCredit: reserved,
                    ...(ack.info === undefined ? {} : { info: ack.info }),
                  }
                  enqueueTier0({ _tag: "OpenAck", channelID: frame.channelID, ack: ackPayload })
                  return makeChannelHandle(ch, ackPayload)
                }),
              ).pipe(Effect.orElseSucceed(() => undefined)),
            reject: (code, message, fsError) => {
              if (settled || closed || tombstones.has(frame.channelID)) return
              settled = true
              pendingIncoming.delete(frame.channelID)
              rejectOpen(frame.channelID, code, message, fsError)
            },
          }
          return options
            .onOpen(incoming)
            .pipe(
              Effect.ensuring(Effect.sync(() => void pendingIncoming.delete(frame.channelID))),
              Effect.forkIn(scope),
              Effect.asVoid,
            )
        }
        case "OpenAck": {
          if (isClosedChannelID(frame.channelID)) return Effect.void
          const ch = dynamicChannels.get(frame.channelID)
          if (!ch || !ch.ackDeferred) return Effect.fail("BadFrame")
          if (!frame.ack.ok) {
            recordTombstone(frame.channelID)
            releaseChannel(
              ch,
              new ChannelError({
                code: frame.ack.code,
                message: frame.ack.message,
                ...(frame.ack.fsError === undefined ? {} : { fsError: frame.ack.fsError }),
              }),
            )
            return Effect.void
          }
          ch.sendCredit = frame.ack.initialCredit
          ch.sendWindow = frame.ack.initialCredit
          Deferred.doneUnsafe(ch.ackDeferred, Effect.succeed(frame.ack))
          notifyWriter()
          return Effect.void
        }
        case "Data": {
          if (frame.channelID === CONTROL_CHANNEL) {
            if (frame.payload.byteLength > ch1.recvCredit) return Effect.fail("FlowControl")
            ch1.recvCredit -= frame.payload.byteLength
            ch1.pendingInBytes += frame.payload.byteLength
            if (ch1.pendingInBytes > MAX_CONTROL_MESSAGE) return Effect.fail("TooLong")
            ch1.pendingIn.push(frame.payload)
            ch1.receivingPartial = !frame.msgEnd
            if (!frame.msgEnd) {
              if (Queue.sizeUnsafe(controlInbox) === 0) {
                ch1.consumed += frame.payload.byteLength
                sendControlWindowIfReady()
                return Effect.void
              }
              ch1.pendingInUncounted += frame.payload.byteLength
              return Effect.void
            }
            const totalBytes = ch1.pendingInBytes
            const uncounted = ch1.pendingInUncounted + frame.payload.byteLength
            const assembled =
              ch1.pendingIn.length === 1
                ? ch1.pendingIn[0]
                : (() => {
                    const merged = new Uint8Array(totalBytes)
                    ch1.pendingIn.reduce((offset, piece) => {
                      merged.set(piece, offset)
                      return offset + piece.byteLength
                    }, 0)
                    return merged
                  })()
            ch1.pendingIn = []
            ch1.pendingInBytes = 0
            ch1.pendingInUncounted = 0
            return codec.decode(assembled).pipe(
              Effect.mapError(() => "BadFrame" as const),
              Effect.tap((message) =>
                Effect.sync(() => {
                  ch1.inboxBytes += uncounted
                  Queue.offerUnsafe(controlInbox, { message, bytes: uncounted })
                }),
              ),
              Effect.asVoid,
            )
          }

          if (isClosedChannelID(frame.channelID)) return Effect.void
          const ch = dynamicChannels.get(frame.channelID)
          if (!ch || ch.remoteFin) return Effect.fail("BadFrame")
          if (frame.payload.byteLength > ch.recvCredit) return Effect.fail("FlowControl")
          ch.recvCredit -= frame.payload.byteLength
          if (frame.payload.byteLength > 0) Queue.offerUnsafe(ch.inbound, frame.payload)
          if (frame.fin) {
            ch.remoteFin = true
            returnBudget(ch)
            Queue.endUnsafe(ch.inbound)
            maybeFinalizeChannel(ch)
          }
          return Effect.void
        }
        case "Reset": {
          if (isClosedChannelID(frame.channelID)) return Effect.void
          if (pendingIncoming.delete(frame.channelID)) {
            recordTombstone(frame.channelID)
            return Effect.void
          }
          const ch = dynamicChannels.get(frame.channelID)
          if (!ch) return Effect.fail("BadFrame")
          recordTombstone(frame.channelID)
          releaseChannel(
            ch,
            new ChannelError({
              code: frame.code,
              message: frame.reason ?? `Channel reset (${frame.code})`,
            }),
          )
          return Effect.void
        }
        case "GoAway": {
          peerGoAway = frame.lastChannelID
          const err = new ChannelError({
            code: frame.code,
            message: frame.reason ?? "Link going away",
          })
          for (const ch of [...dynamicChannels.values()]) {
            const localInitiated = (ch.id % 2 === 1) === isHome
            if (localInitiated && ch.id > frame.lastChannelID) {
              recordTombstone(ch.id)
              releaseChannel(ch, err)
            }
          }
          return Effect.void
        }
      }
    }

    // Single inbound demux reader fiber.
    yield* Effect.forkScoped(
      Effect.forever(
        Effect.gen(function* () {
          const ciphertext = yield* carrier.receive
          const plaintext = yield* Effect.fromResult(ciphers.receive.decrypt(ciphertext))
          const frame = yield* Effect.fromResult(decodeFrame(plaintext))
          yield* handleFrame(frame)
          notifyState()
        }),
      ).pipe(
        Effect.tapError((error) =>
          typeof error !== "string" && error._tag === "Link.Closed"
            ? Effect.void
            : Effect.logWarning("Mux link reader failed", error),
        ),
        Effect.ignore,
        Effect.ensuring(endAll),
      ),
    )

    const openDynamic = (payload: OpenPayload, channelClass = classOfOpen(payload)) =>
      Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          if (closed) return yield* Effect.fail(new ChannelError({ code: ResetCode.Cancel, message: "Link closed" }))
          if (peerGoAway !== undefined || localGoAway)
            return yield* Effect.fail(new ChannelError({ code: ResetCode.Superseded, message: "Link superseded" }))
          if (dynamicChannels.size >= MAX_CONCURRENT_CHANNELS)
            return yield* Effect.fail(
              new ChannelError({ code: ResetCode.FlowControl, message: "Too many open channels" }),
            )
          if (nextChannelID > MAX_WINDOW - 2)
            return yield* Effect.fail(
              new ChannelError({ code: ResetCode.FlowControl, message: "Channel ID space exhausted" }),
            )

          const { reserved, release: releaseReserved } = yield* restore(
            reserveChannel(channelClass, payload.initialCredit),
          )
          if (closed || peerGoAway !== undefined || localGoAway) {
            releaseReserved()
            return yield* Effect.fail(
              new ChannelError({
                code: peerGoAway !== undefined || localGoAway ? ResetCode.Superseded : ResetCode.Cancel,
                message: peerGoAway !== undefined || localGoAway ? "Link superseded" : "Link closed",
              }),
            )
          }
          if (dynamicChannels.size + pendingIncoming.size >= MAX_CONCURRENT_CHANNELS) {
            releaseReserved()
            return yield* Effect.fail(
              new ChannelError({ code: ResetCode.FlowControl, message: "Too many open channels" }),
            )
          }

          const openWithBudget: OpenPayload = { ...payload, initialCredit: reserved }
          const encodedOpen = encodeFrame({ _tag: "Open", channelID: nextChannelID, open: openWithBudget })
          if (Result.isFailure(encodedOpen)) {
            releaseReserved()
            return yield* Effect.fail(
              new ChannelError({
                code: ResetCode.ProtocolError,
                message: `Invalid OPEN frame: ${encodedOpen.failure}`,
              }),
            )
          }

          const id = nextChannelID
          nextChannelID += 2
          const ackDeferred = Deferred.makeUnsafe<Extract<OpenAckPayload, { readonly ok: true }>, ChannelError>()
          const ch: DynamicChannelState = {
            id,
            channelClass,
            recvWindow: reserved,
            reservedBudget: reserved,
            sendCredit: 0,
            sendWindow: 0,
            recvCredit: reserved,
            consumedSinceUpdate: 0,
            localFinQueued: payload.kind === "bulk-read",
            localFinSent: payload.kind === "bulk-read",
            remoteFin: false,
            closed: false,
            deficit: 0,
            outbound: [],
            outboundBytes: 0,
            drainWaiters: [],
            finWaiters: [],
            inbound: Effect.runSync(Queue.unbounded()),
            ackDeferred,
          }
          registerChannel(ch)
          enqueueTier0({ _tag: "Open", channelID: id, open: openWithBudget })
          return yield* restore(Deferred.await(ackDeferred)).pipe(
            Effect.map((ack) => makeChannelHandle(ch, ack)),
            Effect.onInterrupt(() =>
              Effect.sync(() => {
                if (!ch.closed) {
                  recordTombstone(id)
                  enqueueTier0({ _tag: "Reset", channelID: id, code: ResetCode.Cancel, reason: "Interrupted" })
                  releaseChannel(ch, new ChannelError({ code: ResetCode.Cancel, message: "Interrupted" }))
                }
              }),
            ),
          )
        }),
      )

    const messages: Stream.Stream<In> = Stream.fromEffectRepeat(
      Queue.take(controlInbox).pipe(
        Effect.tap(({ bytes }) =>
          Effect.sync(() => {
            ch1.inboxBytes = Math.max(0, ch1.inboxBytes - bytes)
            ch1.consumed += bytes
            if (Queue.sizeUnsafe(controlInbox) === 0 && ch1.pendingInUncounted > 0) {
              ch1.consumed += ch1.pendingInUncounted
              ch1.pendingInUncounted = 0
            }
            sendControlWindowIfReady()
            notifyState()
          }),
        ),
        Effect.map(({ message }) => message),
      ),
    ).pipe(
      Stream.catchCause((cause) => (Cause.isDone(Cause.squash(cause)) ? Stream.empty : Stream.failCause(cause))),
      Stream.ignore,
    )

    const session: Session<In, Out> = {
      send: (message) => {
        if (!closed) Queue.offerUnsafe(controlPendingEncode, message)
      },
      messages,
      open: openDynamic,
      goAway: (code, reason) => {
        localGoAway = true
        const safeReason = truncateReason(reason)
        enqueueTier0({
          _tag: "GoAway",
          lastChannelID: lastRemoteChannelID,
          code,
          ...(safeReason === undefined ? {} : { reason: safeReason }),
        })
        const superseded = new ChannelError({ code: ResetCode.Superseded, message: "Link draining" })
        for (const list of Object.values(budgetWaiters)) {
          for (const waiter of list.splice(0)) Deferred.doneUnsafe(waiter, Effect.fail(superseded))
        }
      },
      snapshot: () => {
        if (
          closed ||
          localGoAway ||
          peerGoAway !== undefined ||
          dynamicChannels.size > 0 ||
          pendingIncoming.size > 0 ||
          tier0.length > 0 ||
          ch1.outbound.length > 0 ||
          ch1.pendingInBytes > 0 ||
          ch1.inboxBytes > 0 ||
          Queue.sizeUnsafe(controlInbox) > 0 ||
          Queue.sizeUnsafe(controlPendingEncode) > 0 ||
          ch1.sendingPartial ||
          ch1.receivingPartial
        )
          return undefined
        return {
          cs: ch1.sendCredit,
          cr: ch1.recvCredit,
          cc: ch1.consumed,
          cw: ch1.window,
          nc: nextChannelID,
          lr: lastRemoteChannelID,
          mb: peerMaxBulkPayload,
          ps: peerSettingsReceived,
        }
      },
      openChannels: () => dynamicChannels.size,
      onChannelsChange: (listener) => {
        channelListeners.add(listener)
        return () => {
          channelListeners.delete(listener)
        }
      },
      bulkBudget: () => budgets.bulk,
    }

    return session
  })
