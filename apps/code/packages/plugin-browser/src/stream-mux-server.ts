import type { Socket } from "node:net"
import { EgressPolicy } from "./egress-policy.js"
import { StreamWire } from "./stream-wire.js"
import { BrowserTunnelHost } from "./tunnel-host.js"

import {
  type ServerMuxOptions,
  type MuxCloseInfo,
  type ServerMux,
  type WritableStream,
  WS_OPEN,
  resolveConfig,
  createFrameWriter,
  startHeartbeat,
  takeChunk,
  asError,
} from "./stream-mux-shared.js"

export function createServerMux(socket: BrowserTunnelHost.BinarySocket, options: ServerMuxOptions): ServerMux {
  const cfg = resolveConfig(options)
  const connectTarget = options.connect ?? EgressPolicy.resolveAndConnect
  const closedDeferred = Promise.withResolvers<MuxCloseInfo>()
  let closed = false
  let attachmentBytes = 0
  let pendingConnects = 0

  type ServerStream = WritableStream & {
    readonly id: number
    status: "connecting" | "open" | "closed"
    readonly connectAbort: AbortController
    target?: Socket
    sendWindow: number
    recvWindow: number
    consumedSinceCredit: number
    inboundPendingBytes: number
    readonly outboundChunks: Uint8Array[]
    outboundOffset: number
    outboundBytes: number
    outboundFinPending: boolean
    outboundFinSent: boolean
    inboundFinReceived: boolean
    paused: boolean
  }

  const streams = new Map<number, ServerStream>()

  const reserveBytes = (bytes: number) => {
    if (bytes <= 0) return true
    if (attachmentBytes + bytes > cfg.maxAttachmentBufferedBytes) return false
    if (!cfg.globalLimits.tryReserveBytes(bytes)) return false
    attachmentBytes += bytes
    return true
  }

  const releaseBytes = (bytes: number) => {
    if (bytes <= 0) return
    attachmentBytes = Math.max(0, attachmentBytes - bytes)
    cfg.globalLimits.releaseBytes(bytes)
  }

  const writer = createFrameWriter(socket, cfg.maxWsBufferedBytes, () => {
    shutdown(1006, "write failed", false)
  })

  const heartbeat = startHeartbeat(socket, writer, cfg.heartbeatIntervalMs, cfg.heartbeatTimeoutMs, () => {
    shutdown(1001, "heartbeat timeout", true)
  })

  const cleanupStream = (
    stream: ServerStream,
    sendReset?: { readonly code: StreamWire.ResetCodeValue; readonly reason: string },
  ) => {
    if (stream.status === "closed") return
    const wasConnecting = stream.status === "connecting"
    stream.status = "closed"
    streams.delete(stream.id)
    cfg.globalLimits.releaseStream()
    if (wasConnecting) {
      pendingConnects = Math.max(0, pendingConnects - 1)
      cfg.globalLimits.releasePendingConnect()
      stream.connectAbort.abort()
    }
    if (stream.inboundPendingBytes > 0) {
      releaseBytes(stream.inboundPendingBytes)
      stream.inboundPendingBytes = 0
    }
    if (stream.outboundBytes > 0) {
      releaseBytes(stream.outboundBytes)
      stream.outboundBytes = 0
    }
    stream.outboundChunks.length = 0
    stream.outboundOffset = 0
    stream.target?.destroy()
    stream.target = undefined
    if (sendReset && !closed) {
      writer.enqueueControl({
        type: StreamWire.FrameType.RESET,
        streamID: stream.id,
        code: sendReset.code,
        reason: sendReset.reason,
      })
    }
  }

  const maybeFinishStream = (stream: ServerStream) => {
    if (stream.status === "open" && stream.inboundFinReceived && stream.outboundFinSent) {
      cleanupStream(stream)
    }
  }

  const protocolFail = (reason: string) => {
    if (closed) return
    writer.enqueueControl({ type: StreamWire.FrameType.GOAWAY, code: StreamWire.ResetCode.PROTOCOL_ERROR, reason })
    shutdown(1002, reason, false)
  }

  const handleOpen = (frame: Extract<StreamWire.Frame, { readonly type: typeof StreamWire.FrameType.OPEN }>) => {
    if (streams.has(frame.streamID)) {
      protocolFail(`Duplicate streamID ${frame.streamID}.`)
      return
    }
    if (streams.size >= cfg.maxStreams || pendingConnects >= cfg.maxPendingConnects) {
      writer.enqueueControl({
        type: StreamWire.FrameType.RESET,
        streamID: frame.streamID,
        code: StreamWire.ResetCode.LIMIT_EXCEEDED,
        reason: "Browser attachment stream limit exceeded.",
      })
      return
    }
    if (!cfg.globalLimits.tryAcquireStream()) {
      writer.enqueueControl({
        type: StreamWire.FrameType.RESET,
        streamID: frame.streamID,
        code: StreamWire.ResetCode.LIMIT_EXCEEDED,
        reason: "Server browser stream capacity reached.",
      })
      return
    }
    if (!cfg.globalLimits.tryAcquirePendingConnect()) {
      cfg.globalLimits.releaseStream()
      writer.enqueueControl({
        type: StreamWire.FrameType.RESET,
        streamID: frame.streamID,
        code: StreamWire.ResetCode.LIMIT_EXCEEDED,
        reason: "Server pending connect capacity reached.",
      })
      return
    }
    pendingConnects += 1

    const stream: ServerStream = {
      id: frame.streamID,
      status: "connecting",
      connectAbort: new AbortController(),
      sendWindow: frame.initialWindow,
      recvWindow: cfg.streamWindowBytes,
      consumedSinceCredit: 0,
      inboundPendingBytes: 0,
      outboundChunks: [],
      outboundOffset: 0,
      outboundBytes: 0,
      outboundFinPending: false,
      outboundFinSent: false,
      inboundFinReceived: false,
      paused: false,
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
          if (stream.paused && stream.outboundBytes <= cfg.streamOutboundLowWaterBytes && stream.sendWindow > 0) {
            stream.paused = false
            stream.target?.resume()
          }
          return StreamWire.encodeFrame({
            type: StreamWire.FrameType.DATA,
            streamID: stream.id,
            data: slice.bytes,
          })
        }
        if (stream.outboundBytes === 0 && stream.outboundFinPending && !stream.outboundFinSent) {
          stream.outboundFinSent = true
          const encoded = StreamWire.encodeFrame({ type: StreamWire.FrameType.FIN, streamID: stream.id })
          maybeFinishStream(stream)
          return encoded
        }
        return undefined
      },
    }
    streams.set(stream.id, stream)

    void connectTarget({ host: frame.host, port: frame.port }, options.policy, {
      signal: stream.connectAbort.signal,
      timeoutMs: options.connectTimeoutMs ?? 10_000,
    }).then(
      (targetSocket) => {
        if (closed || stream.status !== "connecting") {
          targetSocket.destroy()
          return
        }
        pendingConnects = Math.max(0, pendingConnects - 1)
        cfg.globalLimits.releasePendingConnect()
        stream.status = "open"
        stream.target = targetSocket

        writer.enqueueControl({
          type: StreamWire.FrameType.OPENED,
          streamID: stream.id,
          initialWindow: stream.recvWindow,
        })

        targetSocket.on("data", (chunk: Buffer) => {
          if (closed || stream.status !== "open") return
          const copy = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength).slice()
          if (!reserveBytes(copy.byteLength)) {
            cleanupStream(stream, {
              code: StreamWire.ResetCode.LIMIT_EXCEEDED,
              reason: "Attachment buffer limit exceeded.",
            })
            return
          }
          stream.outboundChunks.push(copy)
          stream.outboundBytes += copy.byteLength
          if (stream.outboundBytes >= cfg.streamOutboundHighWaterBytes || stream.sendWindow === 0) {
            stream.paused = true
            targetSocket.pause()
          }
          writer.markWritable(stream)
        })

        targetSocket.once("end", () => {
          if (closed || stream.status !== "open") return
          stream.outboundFinPending = true
          writer.markWritable(stream)
        })

        targetSocket.on("error", (error: Error) => {
          if (closed || stream.status !== "open") return
          cleanupStream(stream, { code: StreamWire.ResetCode.INTERNAL_ERROR, reason: error.message.slice(0, 200) })
        })

        targetSocket.once("close", (hadError: boolean) => {
          if (closed || stream.status !== "open") return
          if (hadError) {
            cleanupStream(stream, {
              code: StreamWire.ResetCode.INTERNAL_ERROR,
              reason: "Target socket closed with error.",
            })
            return
          }
          if (!stream.outboundFinPending && !stream.outboundFinSent) {
            stream.outboundFinPending = true
            writer.markWritable(stream)
          }
        })
      },
      (cause: unknown) => {
        if (closed || stream.status !== "connecting") return
        const error = asError(cause)
        const code =
          error instanceof EgressPolicy.EgressDeniedError
            ? StreamWire.ResetCode.POLICY_DENIED
            : StreamWire.ResetCode.CONNECT_FAILED
        cleanupStream(stream, { code, reason: error.message.slice(0, 200) })
      },
    )
  }

  const handleData = (frame: Extract<StreamWire.Frame, { readonly type: typeof StreamWire.FrameType.DATA }>) => {
    const stream = streams.get(frame.streamID)
    if (!stream) return
    if (stream.status !== "open" || !stream.target || stream.inboundFinReceived) {
      cleanupStream(stream, { code: StreamWire.ResetCode.PROTOCOL_ERROR, reason: "DATA on non-writable stream." })
      return
    }
    const len = frame.data.byteLength
    if (len > stream.recvWindow) {
      cleanupStream(stream, { code: StreamWire.ResetCode.PROTOCOL_ERROR, reason: "Stream receive window exceeded." })
      return
    }
    if (!reserveBytes(len)) {
      cleanupStream(stream, {
        code: StreamWire.ResetCode.LIMIT_EXCEEDED,
        reason: "Attachment inbound buffer limit exceeded.",
      })
      return
    }
    stream.recvWindow -= len
    stream.inboundPendingBytes += len
    let drained = false
    // Never block the shared WS reader: hand bytes to target TCP socket and replenish credits
    // in batches once the target socket drains them.
    stream.target.write(frame.data, (error) => {
      if (drained) return
      drained = true
      if (stream.inboundPendingBytes >= len) {
        stream.inboundPendingBytes -= len
        releaseBytes(len)
      }
      if (closed || stream.status !== "open") return
      if (error) {
        cleanupStream(stream, { code: StreamWire.ResetCode.INTERNAL_ERROR, reason: error.message.slice(0, 200) })
        return
      }
      stream.consumedSinceCredit += len
      if (!stream.inboundFinReceived && stream.consumedSinceCredit >= cfg.creditBatchBytes) {
        const delta = stream.consumedSinceCredit
        stream.consumedSinceCredit = 0
        stream.recvWindow += delta
        writer.enqueueControl({ type: StreamWire.FrameType.WINDOW_UPDATE, streamID: stream.id, delta })
      }
    })
  }

  const handleWindowUpdate = (
    frame: Extract<StreamWire.Frame, { readonly type: typeof StreamWire.FrameType.WINDOW_UPDATE }>,
  ) => {
    const stream = streams.get(frame.streamID)
    if (!stream || stream.status === "closed") return
    if (stream.sendWindow + frame.delta > StreamWire.MAX_STREAM_WINDOW_BYTES) {
      cleanupStream(stream, { code: StreamWire.ResetCode.PROTOCOL_ERROR, reason: "Send window overflow." })
      return
    }
    stream.sendWindow += frame.delta
    if (stream.status === "open") {
      writer.markWritable(stream)
      if (stream.paused && stream.outboundBytes <= cfg.streamOutboundLowWaterBytes && stream.sendWindow > 0) {
        stream.paused = false
        stream.target?.resume()
      }
    }
  }

  const handleFin = (frame: Extract<StreamWire.Frame, { readonly type: typeof StreamWire.FrameType.FIN }>) => {
    const stream = streams.get(frame.streamID)
    if (stream?.status !== "open" || !stream.target) return
    if (stream.inboundFinReceived) return
    stream.inboundFinReceived = true
    stream.target.end()
    maybeFinishStream(stream)
  }

  const handleReset = (frame: Extract<StreamWire.Frame, { readonly type: typeof StreamWire.FrameType.RESET }>) => {
    const stream = streams.get(frame.streamID)
    if (!stream) return
    cleanupStream(stream)
  }

  const offMessage = socket.onMessage((raw) => {
    if (closed) return
    heartbeat.heard()
    if (typeof raw === "string") {
      protocolFail("Text WebSocket frames are not permitted on browser stream tunnel.")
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
      case StreamWire.FrameType.OPEN:
        handleOpen(frame)
        return
      case StreamWire.FrameType.DATA:
        handleData(frame)
        return
      case StreamWire.FrameType.WINDOW_UPDATE:
        handleWindowUpdate(frame)
        return
      case StreamWire.FrameType.FIN:
        handleFin(frame)
        return
      case StreamWire.FrameType.RESET:
        handleReset(frame)
        return
      case StreamWire.FrameType.PING:
        writer.enqueueControl({ type: StreamWire.FrameType.PONG, token: frame.token })
        return
      case StreamWire.FrameType.PONG:
        return
      case StreamWire.FrameType.GOAWAY:
        shutdown(1000, frame.reason || "peer goaway", false)
        return
      case StreamWire.FrameType.OPENED:
        protocolFail("Client may not send OPENED frames.")
        return
    }
  })

  const offClose = socket.onClose((code, reason) => {
    shutdown(code, reason, false)
  })

  const offError = socket.onError((error) => {
    shutdown(1006, error.message, true)
  })

  function shutdown(code: number, reason: string, terminate: boolean) {
    if (closed) return
    closed = true
    heartbeat.stop()
    offMessage()
    offClose()
    offError()
    for (const stream of Array.from(streams.values())) {
      cleanupStream(stream)
    }
    writer.close()
    try {
      if (terminate) socket.terminate()
      else if (socket.readyState === WS_OPEN) socket.close(code, reason.slice(0, 120))
    } catch {
      // Socket may already be closing or destroyed.
    }
    closedDeferred.resolve({
      code,
      reason,
      replaced: code === BrowserTunnelHost.CLOSE_ATTACHMENT_REPLACED,
    })
  }

  return {
    closed: closedDeferred.promise,
    activeStreams: () => streams.size,
    bufferedBytes: () => attachmentBytes,
    close(code = BrowserTunnelHost.CLOSE_ATTACHMENT_CLOSED, reason = "attachment closed") {
      if (closed) return
      if (socket.readyState === WS_OPEN) {
        try {
          socket.send(
            StreamWire.encodeFrame({
              type: StreamWire.FrameType.GOAWAY,
              code: StreamWire.ResetCode.ATTACHMENT_CLOSED,
              reason,
            }),
          )
        } catch {
          // Best-effort GOAWAY before closing.
        }
      }
      shutdown(code, reason, false)
    },
  }
}
