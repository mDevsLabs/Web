import { Effect, Stream } from "effect"
import { Failed, isValidReadRange, NotFound, WrongKind, type StreamOptions } from "../../environment/files.js"
import { Mux } from "../mux.js"
import type { FromWorker, Hello, ToWorker } from "../wire.js"
import { type Link, MAX_BUFFERED_BULK_READ, MAX_WORKERD_BUFFERED_BULK_READ, type NotSent } from "./types.js"

export function createBulkOps({ link, notSent }: { link: () => Link | undefined; notSent: () => NotSent }) {
  const isRelayedLink = (current: Link) => {
    const desc = current.describe?.()
    return desc?.type === "iroh" && desc.route?.path === "relayed"
  }

  function mapChannelError(path: string, error: Mux.ChannelError): Failed
  function mapChannelError(path: string, error: Mux.ChannelError, read: true): NotFound | WrongKind | Failed
  function mapChannelError(path: string, error: Mux.ChannelError, read = false): NotFound | WrongKind | Failed {
    const fsError = error.fsError
    if (fsError) {
      if (read && fsError.kind === "not_found") return new NotFound({ path })
      if (read && fsError.kind === "wrong_kind") return new WrongKind({ path, actual: fsError.actual })
      return new Failed({ path, cause: new Error(fsError.message) })
    }
    const transient = error.code === Mux.ResetCode.Superseded || error.code === Mux.ResetCode.Cancel
    return new Failed({ path, cause: error, ...(transient ? { transient: true } : {}) })
  }

  const openBulkRead = (
    current: Link,
    mux: Mux.Session<Exclude<FromWorker, Hello>, ToWorker>,
    path: string,
    range?: { readonly offset: number; readonly length: number },
  ) => {
    if (range !== undefined && !isValidReadRange(range))
      return Effect.fail(new Failed({ path, cause: new Error("Invalid read range") }))
    const credit = isRelayedLink(current) ? Mux.RELAYED_PER_CHANNEL_BULK_CREDIT : Mux.PER_CHANNEL_BULK_CREDIT
    return mux
      .open({ kind: "bulk-read", path, ...(range === undefined ? {} : { range }), initialCredit: credit }, "bulk")
      .pipe(
        Effect.mapError((error) => mapChannelError(path, error, true)),
        Effect.flatMap((channel) => {
          const info = channel.ack.info
          if (!info) {
            channel.reset(Mux.ResetCode.ProtocolError, "missing FileInfo on bulk-read ack")
            return Effect.fail(new Failed({ path, cause: new Error("Worker omitted FileInfo on bulk-read") }))
          }
          return Effect.succeed({ info, channel })
        }),
      )
  }

  const bulkReadAll = (
    current: Link,
    mux: Mux.Session<Exclude<FromWorker, Hello>, ToWorker>,
    path: string,
    range?: { readonly offset: number; readonly length: number },
  ) =>
    Effect.acquireUseRelease(
      openBulkRead(current, mux, path, range),
      ({ info, channel }) => {
        const cap =
          mux.bulkBudget() <= Mux.WORKERD_BUDGETS.bulk ? MAX_WORKERD_BUFFERED_BULK_READ : MAX_BUFFERED_BULK_READ
        const expectedSize =
          range === undefined ? info.size : Math.min(Math.max(0, info.size - range.offset), range.length)
        if (expectedSize > cap)
          return Effect.fail(
            new Failed({
              path,
              cause: new Error(`File read exceeds maximum buffered size (${cap} bytes); use stream`),
            }),
          )
        // Preallocate one buffer from expectedSize to avoid 3x peak memory from Buffer.concat + copy; fall back to
        // growing if the file grew concurrently on disk (still bounded by `cap`).
        let out = new Uint8Array(expectedSize)
        let offset = 0
        return Stream.runForEach(channel.chunks, (chunk) => {
          const next = offset + chunk.byteLength
          if (next > cap)
            return Effect.fail(
              new Failed({
                path,
                cause: new Error(`File read exceeds maximum buffered size (${cap} bytes); use stream`),
              }),
            )
          if (next > out.byteLength) {
            const grown = new Uint8Array(Math.min(cap, Math.max(next, out.byteLength * 2)))
            grown.set(out.subarray(0, offset))
            out = grown
          }
          out.set(chunk, offset)
          offset = next
          return Effect.void
        }).pipe(
          Effect.mapError((error) => (error instanceof Failed ? error : mapChannelError(path, error, true))),
          Effect.map(() => ({
            info,
            bytes: offset === out.byteLength ? out : out.subarray(0, offset),
          })),
        )
      },
      ({ channel }) =>
        // Reset is a no-op once the channel already closed cleanly on remote FIN; guarantees zero leaks on early exit/interrupt.
        Effect.sync(() => channel.reset(Mux.ResetCode.Cancel, "Read finished")),
    )

  const readBulkWriteOutcome = (path: string, channel: Mux.Channel) =>
    Stream.runCollect(channel.chunks).pipe(
      Effect.mapError((error) => mapChannelError(path, error)),
      Effect.flatMap((replyChunks) => {
        const replyBytes =
          replyChunks.length === 0
            ? new Uint8Array(0)
            : replyChunks.length === 1
              ? replyChunks[0]
              : new Uint8Array(Buffer.concat(replyChunks))
        const decoded = Mux.decodeBulkWriteOutcome(new TextDecoder().decode(replyBytes))
        if (decoded._tag === "None")
          return Effect.fail(new Failed({ path, cause: new Error("Worker returned unreadable bulk-write outcome") }))
        if (!decoded.value.ok) return Effect.fail(new Failed({ path, cause: new Error(decoded.value.error.message) }))
        return Effect.void
      }),
    )

  const bulkWriteStream = <E>(
    mux: Mux.Session<Exclude<FromWorker, Hello>, ToWorker>,
    path: string,
    mode: "write" | "append",
    chunks: Stream.Stream<Uint8Array, E>,
  ): Effect.Effect<void, E | Failed> =>
    Effect.acquireUseRelease(
      mux
        .open({ kind: "bulk-write", path, mode, initialCredit: 4096 }, "bulk")
        .pipe(Effect.mapError((error) => mapChannelError(path, error))),
      (channel) => {
        // Read outcome concurrently with sending so a mid-write disk error immediately interrupts blocked senders.
        const sendAll = Stream.runForEach(chunks, (chunk) =>
          channel.send(chunk).pipe(Effect.mapError((error) => mapChannelError(path, error))),
        ).pipe(Effect.andThen(channel.finish().pipe(Effect.mapError((error) => mapChannelError(path, error)))))
        return Effect.all([sendAll, readBulkWriteOutcome(path, channel)], {
          concurrency: 2,
          discard: true,
        })
      },
      (channel, exit) =>
        exit._tag === "Failure" ? Effect.sync(() => channel.reset(Mux.ResetCode.Cancel, "Write aborted")) : Effect.void,
    )

  const muxStream = (
    path: string,
    options?: StreamOptions,
  ): Stream.Stream<Uint8Array, NotFound | WrongKind | Failed> => {
    if (options?.bytesToRead !== undefined && options.bytesToRead <= 0) return Stream.empty
    return Stream.unwrap(
      Effect.suspend(() => {
        const current = link()
        if (!current) {
          const cause = notSent()
          return Effect.fail(
            new Failed({ path, cause, ...(cause.offline._tag === "Disconnected" ? { transient: true } : {}) }),
          )
        }
        if (!current.mux) return Effect.fail(new Failed({ path, cause: new Error("Link does not support mux bulk") }))
        const range =
          options?.offset !== undefined || options?.bytesToRead !== undefined
            ? { offset: Math.max(0, options?.offset ?? 0), length: options?.bytesToRead ?? Number.MAX_SAFE_INTEGER }
            : undefined
        return Effect.acquireRelease(openBulkRead(current, current.mux, path, range), ({ channel }) =>
          Effect.sync(() => channel.reset(Mux.ResetCode.Cancel, "Stream closed")),
        ).pipe(
          Effect.map(({ channel }) =>
            channel.chunks.pipe(Stream.mapError((error) => mapChannelError(path, error, true))),
          ),
        )
      }),
    )
  }

  const muxWriteStream = <E>(path: string, chunks: Stream.Stream<Uint8Array, E>): Effect.Effect<void, E | Failed> =>
    Effect.suspend(() => {
      const current = link()
      if (!current) {
        const cause = notSent()
        return Effect.fail(
          new Failed({ path, cause, ...(cause.offline._tag === "Disconnected" ? { transient: true } : {}) }),
        )
      }
      if (!current.mux) return Effect.fail(new Failed({ path, cause: new Error("Link does not support mux bulk") }))
      return bulkWriteStream(current.mux, path, "write", chunks)
    })

  return { bulkReadAll, bulkWriteStream, muxStream, muxWriteStream }
}
