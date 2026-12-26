export * as StreamMux from "./stream-mux.js"

import { randomBytes } from "node:crypto"
import { Duplex } from "node:stream"
import type { Browser } from "./rpc.js"
import { StreamWire } from "./stream-wire.js"
import { BrowserTunnelHost } from "./tunnel-host.js"

import {
  type MuxOptions,
  type MuxCloseInfo,
  type ClientMux,
  type WritableStream,
  WS_OPEN,
  resolveConfig,
  createFrameWriter,
  startHeartbeat,
  takeChunk,
  asError,
  resetCodeMessage,
} from "./stream-mux-shared.js"
export type { MuxOptions, ServerMuxOptions, MuxCloseInfo, ServerMux, ClientMux } from "./stream-mux-shared.js"
export { createServerMux } from "./stream-mux-server.js"

/**
 * Desktop-side multiplexed stream client bound to one prewarmed binary WebSocket.
 * Returns standard Node `Duplex` sockets per target TCP connection with end-to-end
 * credit backpressure, half-close, RESET cancellation, and zero automatic replay of writes.
 */
export function createClientMux(socket: BrowserTunnelHost.BinarySocket, options: MuxOptions = {}): ClientMux {
  const cfg = resolveConfig({
    streamWindowBytes: StreamWire.DEFAULT_CLIENT_STREAM_WINDOW_BYTES,
    ...options,
  })
  const closedDeferred = Promise.withResolvers<MuxCloseInfo>()
  let closed = false
  let closeReason = "Browser tunnel disconnected."
  let nextStreamID = 1
  let attachmentBytes = 0
  let pendingConnects = 0

  type ClientStream = WritableStream & {
    readonly id: number
    status: "opening" | "open" | "closed"
    readonly opened: ReturnType<typeof Promise.withResolvers<Duplex>>
    duplex?: StreamDuplex
    sendWindow: number
    recvWindow: number
    consumedSinceCredit: number
    readonly inboundChunks: Uint8Array[]
    inboundBytes: number
    inboundFinReceived: boolean
    readonly outboundChunks: Uint8Array[]
    outboundOffset: number
    outboundBytes: number
    outboundFinPending: boolean
    outboundFinSent: boolean
    writeResume?: (error?: Error | null) => void
    finalCallback?: (error?: Error | null) => void
  }

  const streams = new Map<number, ClientStream>()

  const reserveBytes = (bytes: number) => {
    if (bytes <= 0) return true
    if (attachmentBytes + bytes > cfg.maxAttachmentBufferedBytes) return false
    attachmentBytes += bytes
    return true
  }

  const releaseBytes = (bytes: number) => {
    if (bytes <= 0) return
    attachmentBytes = Math.max(0, attachmentBytes - bytes)
  }

  const writer = createFrameWriter(socket, cfg.maxWsBufferedBytes, (error) => {
    shutdown(1006, error.message, true)
  })

  const heartbeat = startHeartbeat(socket, writer, cfg.heartbeatIntervalMs, cfg.heartbeatTimeoutMs, () => {
    shutdown(1001, "Browser tunnel heartbeat timed out.", true)
  })

  const cleanupStream = (
    stream: ClientStream,
    input: {
      readonly error?: Error
      readonly normalClose?: boolean
      readonly sendReset?: StreamWire.ResetCodeValue
      readonly resetReason?: string
    } = {},
  ) => {
    if (stream.status === "closed") return
    const wasOpening = stream.status === "opening"
    stream.status = "closed"
    streams.delete(stream.id)
    if (wasOpening) pendingConnects = Math.max(0, pendingConnects - 1)
    if (stream.outboundBytes > 0) {
      releaseBytes(stream.outboundBytes)
      stream.outboundBytes = 0
    }
    if (stream.inboundBytes > 0) {
      releaseBytes(stream.inboundBytes)
      stream.inboundBytes = 0
    }
    stream.outboundChunks.length = 0
    stream.outboundOffset = 0
    stream.inboundChunks.length = 0

    const writeResume = stream.writeResume
    stream.writeResume = undefined
    const finalCallback = stream.finalCallback
    stream.finalCallback = undefined

    if (input.sendReset !== undefined && !closed) {
      writer.enqueueControl({
        type: StreamWire.FrameType.RESET,
        streamID: stream.id,
        code: input.sendReset,
        reason: input.resetReason ?? "",
      })
    }
    if (wasOpening) {
      stream.opened.reject(input.error ?? new Error("Browser tunnel stream closed while opening."))
    }
    const duplex = stream.duplex
    stream.duplex = undefined

    const streamError = input.error ?? new Error("Browser tunnel stream closed.")
    if (input.normalClose) {
      // Destroy first so Node/Bun never emit an uncaught async 'error' event on idle or unpiped sockets,
      // then settle any outstanding write/FIN callbacks with the cancellation error so discarded bytes
      // are never reported as delivered.
      if (duplex && !duplex.destroyed) duplex.destroy()
      if (writeResume) writeResume(streamError)
      if (finalCallback) finalCallback(streamError)
      return
    }

    if (duplex && !duplex.destroyed) {
      // Settle pending write/final callbacks with the genuine error before destroying, or destroy with error.
      if (writeResume) writeResume(streamError)
      if (finalCallback) finalCallback(streamError)
      if (!duplex.destroyed) {
        if (input.error && duplex.listenerCount("error") > 0) duplex.destroy(input.error)
        else duplex.destroy()
      }
      return
    }
    if (writeResume) writeResume(streamError)
    if (finalCallback) finalCallback(streamError)
  }

  const maybeFinishStream = (stream: ClientStream) => {
    if (stream.status === "open" && stream.inboundFinReceived && stream.inboundBytes === 0 && stream.outboundFinSent) {
      stream.status = "closed"
      streams.delete(stream.id)
    }
  }

  class StreamDuplex extends Duplex {
    readonly connecting = false
    private reading = false
    private idleTimer?: ReturnType<typeof setTimeout>

    constructor(private readonly stream: ClientStream) {
      super({ highWaterMark: cfg.frameChunkBytes * 4, allowHalfOpen: true })
    }

    drainInbound() {
      if (!this.reading || this.destroyed) return
      while (this.stream.inboundChunks.length > 0) {
        const chunk = this.stream.inboundChunks.shift()!
        this.stream.inboundBytes -= chunk.byteLength
        releaseBytes(chunk.byteLength)
        this.stream.consumedSinceCredit += chunk.byteLength
        if (!this.stream.inboundFinReceived && this.stream.consumedSinceCredit >= cfg.creditBatchBytes) {
          const delta = this.stream.consumedSinceCredit
          this.stream.consumedSinceCredit = 0
          this.stream.recvWindow += delta
          writer.enqueueControl({
            type: StreamWire.FrameType.WINDOW_UPDATE,
            streamID: this.stream.id,
            delta,
          })
        }
        const more = this.push(chunk)
        if (!more) {
          this.reading = false
          return
        }
      }
      if (this.stream.inboundFinReceived) {
        this.reading = false
        this.push(null)
        maybeFinishStream(this.stream)
      }
    }

    override _read() {
      this.reading = true
      this.drainInbound()
    }

    override _write(chunk: Buffer | string, encoding: BufferEncoding, callback: (error?: Error | null) => void) {
      if (closed || this.stream.status !== "open") {
        callback(new Error(closeReason))
        return
      }
      const data = typeof chunk === "string" ? Buffer.from(chunk, encoding) : chunk
      if (data.byteLength === 0) {
        callback()
        return
      }
      if (!reserveBytes(data.byteLength)) {
        const error = new Error("Browser tunnel attachment buffer limit exceeded.")
        cleanupStream(this.stream, { error, sendReset: StreamWire.ResetCode.LIMIT_EXCEEDED })
        callback(error)
        return
      }
      const copy = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
      this.stream.outboundChunks.push(copy)
      this.stream.outboundBytes += copy.byteLength
      writer.markWritable(this.stream)
      if (this.stream.outboundBytes >= cfg.streamOutboundHighWaterBytes) {
        this.stream.writeResume = callback
        return
      }
      callback()
    }

    override _final(callback: (error?: Error | null) => void) {
      if (closed || this.stream.status !== "open") {
        callback(new Error(closeReason))
        return
      }
      this.stream.outboundFinPending = true
      this.stream.finalCallback = callback
      writer.markWritable(this.stream)
    }

    override _destroy(error: Error | null, callback: (error?: Error | null) => void) {
      if (this.idleTimer) {
        clearTimeout(this.idleTimer)
        this.idleTimer = undefined
      }
      if (this.stream.status !== "closed") {
        const clean = this.stream.inboundFinReceived && this.stream.inboundBytes === 0 && this.stream.outboundFinSent
        cleanupStream(this.stream, {
          error: error ?? undefined,
          sendReset: clean ? undefined : StreamWire.ResetCode.CANCELLED,
        })
      }
      callback(error)
    }

    setKeepAlive() {
      return this
    }
    setNoDelay() {
      return this
    }
    setTimeout(timeout: number, callback?: () => void) {
      if (this.idleTimer) {
        clearTimeout(this.idleTimer)
        this.idleTimer = undefined
      }
      if (timeout === 0) {
        if (callback) this.off("timeout", callback)
        return this
      }
      if (callback) this.once("timeout", callback)
      this.idleTimer = setTimeout(() => {
        this.idleTimer = undefined
        this.emit("timeout")
      }, timeout)
      this.idleTimer.unref?.()
      return this
    }
    ref() {
      return this
    }
    unref() {
      return this
    }
  }

  const protocolFail = (reason: string) => {
    if (closed) return
    writer.enqueueControl({ type: StreamWire.FrameType.GOAWAY, code: StreamWire.ResetCode.PROTOCOL_ERROR, reason })
    shutdown(1002, reason, true)
  }

  const offMessage = socket.onMessage((raw) => {
    if (closed) return
    heartbeat.heard()
    if (typeof raw === "string") {
      protocolFail("Server sent text frame on binary browser stream tunnel.")
      return
    }
    let frame: StreamWire.Frame
    try {
      frame = StreamWire.decodeFrame(raw)
    } catch (error) {
      protocolFail(asError(error).message)
      return
    }
    switch (frame.type) {
      case StreamWire.FrameType.OPENED: {
        const stream = streams.get(frame.streamID)
        if (stream?.status !== "opening") return
        pendingConnects = Math.max(0, pendingConnects - 1)
        stream.status = "open"
        stream.sendWindow = frame.initialWindow
        const duplex = new StreamDuplex(stream)
        stream.duplex = duplex
        stream.opened.resolve(duplex)
        return
      }
      case StreamWire.FrameType.DATA: {
        const stream = streams.get(frame.streamID)
        if (stream?.status !== "open" || !stream.duplex) return
        if (stream.inboundFinReceived) {
          cleanupStream(stream, {
            error: new Error("Server sent DATA after FIN."),
            sendReset: StreamWire.ResetCode.PROTOCOL_ERROR,
          })
          return
        }
        const len = frame.data.byteLength
        if (len > stream.recvWindow) {
          cleanupStream(stream, {
            error: new Error("Server exceeded stream receive window."),
            sendReset: StreamWire.ResetCode.PROTOCOL_ERROR,
          })
          return
        }
        if (!reserveBytes(len)) {
          cleanupStream(stream, {
            error: new Error("Attachment receive buffer exceeded."),
            sendReset: StreamWire.ResetCode.LIMIT_EXCEEDED,
          })
          return
        }
        stream.recvWindow -= len
        stream.inboundChunks.push(frame.data)
        stream.inboundBytes += len
        stream.duplex.drainInbound()
        return
      }
      case StreamWire.FrameType.WINDOW_UPDATE: {
        const stream = streams.get(frame.streamID)
        if (stream?.status !== "open") return
        if (stream.sendWindow + frame.delta > StreamWire.MAX_STREAM_WINDOW_BYTES) {
          cleanupStream(stream, {
            error: new Error("Server sent overflowing WINDOW_UPDATE."),
            sendReset: StreamWire.ResetCode.PROTOCOL_ERROR,
          })
          return
        }
        stream.sendWindow += frame.delta
        writer.markWritable(stream)
        return
      }
      case StreamWire.FrameType.FIN: {
        const stream = streams.get(frame.streamID)
        if (stream?.status !== "open" || !stream.duplex) return
        stream.inboundFinReceived = true
        stream.duplex.drainInbound()
        return
      }
      case StreamWire.FrameType.RESET: {
        const stream = streams.get(frame.streamID)
        if (!stream) return
        const message = frame.reason || resetCodeMessage(frame.code)
        cleanupStream(stream, { error: new Error(message) })
        return
      }
      case StreamWire.FrameType.PING:
        writer.enqueueControl({ type: StreamWire.FrameType.PONG, token: frame.token })
        return
      case StreamWire.FrameType.PONG:
        return
      case StreamWire.FrameType.GOAWAY: {
        const code =
          frame.reason === "replaced"
            ? BrowserTunnelHost.CLOSE_ATTACHMENT_REPLACED
            : BrowserTunnelHost.CLOSE_ATTACHMENT_CLOSED
        shutdown(code, frame.reason || "Browser tunnel closed by server.", false)
        return
      }
      case StreamWire.FrameType.OPEN:
        protocolFail("Server may not send OPEN frames.")
        return
    }
  })

  const offClose = socket.onClose((code, reason) => {
    shutdown(code, reason || "Browser tunnel closed.", false)
  })

  const offError = socket.onError((error) => {
    shutdown(1006, error.message || "Browser tunnel socket error.", true)
  })

  function shutdown(code: number, reason: string, terminate: boolean, normalClose = false) {
    if (closed) return
    closed = true
    closeReason = reason || "Browser tunnel disconnected."
    heartbeat.stop()
    offMessage()
    offClose()
    offError()
    const err = new Error(closeReason)
    for (const stream of Array.from(streams.values())) {
      cleanupStream(stream, { error: err, normalClose })
    }
    writer.close()
    try {
      if (terminate) socket.terminate()
      else if (socket.readyState === WS_OPEN) socket.close(code, reason.slice(0, 120))
    } catch {
      // Socket may already be closed.
    }
    closedDeferred.resolve({
      code,
      reason: closeReason,
      replaced: code === BrowserTunnelHost.CLOSE_ATTACHMENT_REPLACED || reason === "replaced",
    })
  }

  return {
    closed: closedDeferred.promise,
    activeStreams: () => streams.size,
    bufferedBytes: () => attachmentBytes,
    isClosed: () => closed,
    ping() {
      if (closed) return
      writer.enqueueControl({ type: StreamWire.FrameType.PING, token: randomBytes(8) })
    },
    async openStream(target: Browser.TunnelTarget, signal?: AbortSignal): Promise<Duplex> {
      if (closed) throw new Error(closeReason)
      if (signal?.aborted) throw new Error("Browser tunnel open was cancelled.")
      if (streams.size >= cfg.maxStreams || pendingConnects >= cfg.maxPendingConnects) {
        throw new Error(`Browser attachment has reached its ${cfg.maxStreams}-stream limit.`)
      }
      const id = nextStreamID
      nextStreamID = nextStreamID >= 0xfffffffe ? 1 : nextStreamID + 1
      if (streams.has(id)) throw new Error("Browser stream ID space exhausted.")

      const opened = Promise.withResolvers<Duplex>()
      pendingConnects += 1

      const stream: ClientStream = {
        id,
        status: "opening",
        opened,
        sendWindow: 0,
        recvWindow: cfg.streamWindowBytes,
        consumedSinceCredit: 0,
        inboundChunks: [],
        inboundBytes: 0,
        inboundFinReceived: false,
        outboundChunks: [],
        outboundOffset: 0,
        outboundBytes: 0,
        outboundFinPending: false,
        outboundFinSent: false,
        inRoundRobin: false,
        hasWritableOutput() {
          if (stream.status !== "open") return false
          if (stream.outboundBytes > 0 && stream.sendWindow > 0) return true
          return stream.outboundBytes === 0 && stream.outboundFinPending && !stream.outboundFinSent
        },
        nextOutboundFrame() {
          if (stream.status !== "open") return undefined
          if (stream.outboundBytes > 0 && stream.sendWindow > 0) {
            const maxTake = Math.min(cfg.frameChunkBytes, stream.sendWindow)
            const slice = takeChunk(stream.outboundChunks, stream.outboundOffset, maxTake)
            stream.outboundOffset = slice.nextOffset
            stream.outboundBytes -= slice.bytes.byteLength
            stream.sendWindow -= slice.bytes.byteLength
            releaseBytes(slice.bytes.byteLength)
            if (stream.writeResume && stream.outboundBytes <= cfg.streamOutboundLowWaterBytes) {
              const resume = stream.writeResume
              stream.writeResume = undefined
              resume()
            }
            return StreamWire.encodeFrame({
              type: StreamWire.FrameType.DATA,
              streamID: stream.id,
              data: slice.bytes,
            })
          }
          if (stream.outboundBytes === 0 && stream.outboundFinPending && !stream.outboundFinSent) {
            stream.outboundFinSent = true
            const cb = stream.finalCallback
            stream.finalCallback = undefined
            const encoded = StreamWire.encodeFrame({ type: StreamWire.FrameType.FIN, streamID: stream.id })
            if (cb) cb()
            maybeFinishStream(stream)
            return encoded
          }
          return undefined
        },
      }
      streams.set(id, stream)

      const onAbort = () => {
        if (stream.status !== "opening") return
        cleanupStream(stream, {
          error: new Error("Browser tunnel open was cancelled."),
          sendReset: StreamWire.ResetCode.CANCELLED,
        })
      }
      signal?.addEventListener("abort", onAbort, { once: true })

      writer.enqueueControl({
        type: StreamWire.FrameType.OPEN,
        streamID: id,
        host: target.host,
        port: target.port,
        initialWindow: cfg.streamWindowBytes,
      })

      try {
        return await opened.promise
      } finally {
        signal?.removeEventListener("abort", onAbort)
      }
    },
    close(code = 1000, reason = "client closed") {
      if (closed) return
      if (socket.readyState === WS_OPEN) {
        try {
          socket.send(
            StreamWire.encodeFrame({
              type: StreamWire.FrameType.GOAWAY,
              code: StreamWire.ResetCode.CANCELLED,
              reason,
            }),
          )
        } catch {
          // Best-effort GOAWAY.
        }
      }
      shutdown(code, reason, false, true)
    },
  }
}
