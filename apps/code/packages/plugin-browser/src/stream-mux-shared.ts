import { randomBytes } from "node:crypto"
import type { Socket } from "node:net"
import { Duplex } from "node:stream"
import { EgressPolicy } from "./egress-policy.js"
import type { Browser } from "./rpc.js"
import { StreamWire } from "./stream-wire.js"
import { BrowserTunnelHost } from "./tunnel-host.js"

export interface MuxOptions {
  /** Per-stream receive window advertised to peer. Default 1.5 MiB. */
  readonly streamWindowBytes?: number
  /** Batch threshold for sending WINDOW_UPDATE credits. Default min(256 KiB, window / 4). */
  readonly creditBatchBytes?: number
  /** Maximum DATA payload bytes per frame. Default 16 KiB. */
  readonly frameChunkBytes?: number
  /** Maximum bytes allowed in WebSocket library bufferedAmount for DATA frames. Default 256 KiB. */
  readonly maxWsBufferedBytes?: number
  /** Maximum concurrent streams for this attachment. Default 128. */
  readonly maxStreams?: number
  /** Maximum concurrent in-flight TCP connects for this attachment. Default 32. */
  readonly maxPendingConnects?: number
  /** Maximum total buffered bytes across all streams of this attachment. Default 8 MiB. */
  readonly maxAttachmentBufferedBytes?: number
  /** Per-stream outbound pause high-water mark. Default 256 KiB. */
  readonly streamOutboundHighWaterBytes?: number
  /** Heartbeat interval in milliseconds (0 disables heartbeat timer). Default 25000. */
  readonly heartbeatIntervalMs?: number
  /** Disconnect if peer is silent for longer than this (ms). Default 60000. */
  readonly heartbeatTimeoutMs?: number
  /** Cross-attachment global resource limits. */
  readonly globalLimits?: BrowserTunnelHost.GlobalLimits
}

export interface ServerMuxOptions extends MuxOptions {
  readonly policy: EgressPolicy.AttachmentPolicy
  /** TCP connect timeout per stream in milliseconds. Default 10000. */
  readonly connectTimeoutMs?: number
  /** Optional custom connector (for deterministic tests). */
  readonly connect?: (
    target: Browser.TunnelTarget,
    policy: EgressPolicy.AttachmentPolicy,
    options: { readonly signal?: AbortSignal; readonly timeoutMs?: number },
  ) => Promise<Socket>
}

export interface MuxCloseInfo {
  readonly code: number
  readonly reason: string
  readonly replaced: boolean
}

export interface ServerMux {
  readonly closed: Promise<MuxCloseInfo>
  readonly activeStreams: () => number
  readonly bufferedBytes: () => number
  close(code?: number, reason?: string): void
}

export interface ClientMux {
  readonly closed: Promise<MuxCloseInfo>
  readonly activeStreams: () => number
  readonly bufferedBytes: () => number
  readonly isClosed: () => boolean
  openStream(target: Browser.TunnelTarget, signal?: AbortSignal): Promise<Duplex>
  ping(): void
  close(code?: number, reason?: string): void
}

export interface WritableStream {
  inRoundRobin: boolean
  hasWritableOutput(): boolean
  nextOutboundFrame(): Uint8Array | undefined
}

export const WS_OPEN = 1
export const MAX_INFLIGHT_WS_SENDS = 16
export const DRAIN_RETRY_MS = 4

export function resolveConfig(options: MuxOptions) {
  const streamWindowBytes = clamp(
    options.streamWindowBytes ?? StreamWire.DEFAULT_STREAM_WINDOW_BYTES,
    4096,
    StreamWire.MAX_STREAM_WINDOW_BYTES,
  )
  const creditBatchBytes = Math.max(
    1,
    Math.min(options.creditBatchBytes ?? Math.min(256 * 1024, Math.floor(streamWindowBytes / 4)), streamWindowBytes),
  )
  const frameChunkBytes = clamp(
    options.frameChunkBytes ?? StreamWire.FRAME_DATA_CHUNK_BYTES,
    1024,
    StreamWire.MAX_FRAME_PAYLOAD_BYTES,
  )
  const maxWsBufferedBytes = Math.max(frameChunkBytes, options.maxWsBufferedBytes ?? StreamWire.MAX_WS_BUFFERED_BYTES)
  const maxStreams = Math.max(1, options.maxStreams ?? StreamWire.MAX_STREAMS_PER_ATTACHMENT)
  const maxPendingConnects = Math.max(1, options.maxPendingConnects ?? StreamWire.MAX_PENDING_CONNECTS_PER_ATTACHMENT)
  const maxAttachmentBufferedBytes = Math.max(
    streamWindowBytes,
    options.maxAttachmentBufferedBytes ?? StreamWire.MAX_ATTACHMENT_BUFFERED_BYTES,
  )
  const streamOutboundHighWaterBytes = Math.max(
    frameChunkBytes,
    options.streamOutboundHighWaterBytes ?? Math.min(256 * 1024, streamWindowBytes),
  )
  const streamOutboundLowWaterBytes = Math.max(frameChunkBytes, Math.floor(streamOutboundHighWaterBytes / 2))
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 25_000
  const heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? 60_000
  const globalLimits = options.globalLimits ?? BrowserTunnelHost.defaultGlobalLimits

  return {
    streamWindowBytes,
    creditBatchBytes,
    frameChunkBytes,
    maxWsBufferedBytes,
    maxStreams,
    maxPendingConnects,
    maxAttachmentBufferedBytes,
    streamOutboundHighWaterBytes,
    streamOutboundLowWaterBytes,
    heartbeatIntervalMs,
    heartbeatTimeoutMs,
    globalLimits,
  }
}

/**
 * Single-writer frame scheduler:
 * - Always drains priority control frames first (OPEN, OPENED, WINDOW_UPDATE, RESET, PING, PONG, GOAWAY).
 * - Serves writable streams strictly round-robin, one bounded DATA frame per turn.
 * - Never pushes DATA frames once `socket.bufferedAmount >= maxWsBufferedBytes`, preventing a bulk
 *   download from burying interactive HMR/control traffic inside the WebSocket library or TCP send buffer.
 */
export function createFrameWriter(
  socket: BrowserTunnelHost.BinarySocket,
  maxWsBufferedBytes: number,
  onWriteError: (error: Error) => void,
) {
  const controlQueue: Uint8Array[] = []
  const roundRobin: WritableStream[] = []
  let closed = false
  let inFlightSends = 0
  let pumping = false
  let drainTimer: ReturnType<typeof setTimeout> | undefined

  const scheduleDrainCheck = () => {
    if (closed || drainTimer) return
    drainTimer = setTimeout(() => {
      drainTimer = undefined
      pump()
    }, DRAIN_RETRY_MS)
    drainTimer.unref?.()
  }

  const pump = () => {
    if (closed || pumping || socket.readyState !== WS_OPEN) return
    pumping = true
    try {
      while (!closed && socket.readyState === WS_OPEN && inFlightSends < MAX_INFLIGHT_WS_SENDS) {
        const buffered = socket.bufferedAmount
        // Priority control frames (WINDOW_UPDATE, RESET, PING/PONG) may still transmit up to 2x cap
        // so neither side can deadlock waiting for credits while DATA is paused.
        if (controlQueue.length > 0 && (inFlightSends === 0 || buffered < maxWsBufferedBytes * 2)) {
          const frame = controlQueue.shift()!
          sendOne(frame)
          continue
        }
        if (buffered >= maxWsBufferedBytes) {
          scheduleDrainCheck()
          break
        }
        if (roundRobin.length === 0) break
        const stream = roundRobin.shift()!
        stream.inRoundRobin = false
        const frame = stream.nextOutboundFrame()
        if (stream.hasWritableOutput() && !stream.inRoundRobin) {
          stream.inRoundRobin = true
          roundRobin.push(stream)
        }
        if (frame) sendOne(frame)
      }
    } finally {
      pumping = false
    }
  }

  const sendOne = (frame: Uint8Array) => {
    inFlightSends += 1
    try {
      socket.send(frame, (error) => {
        inFlightSends = Math.max(0, inFlightSends - 1)
        if (error && !closed) {
          onWriteError(error)
          return
        }
        pump()
      })
    } catch (error) {
      inFlightSends = Math.max(0, inFlightSends - 1)
      onWriteError(asError(error))
    }
  }

  return {
    enqueueControl(frame: StreamWire.Frame) {
      if (closed) return
      controlQueue.push(StreamWire.encodeFrame(frame))
      pump()
    },
    markWritable(stream: WritableStream) {
      if (closed || stream.inRoundRobin || !stream.hasWritableOutput()) return
      stream.inRoundRobin = true
      roundRobin.push(stream)
      pump()
    },
    kick() {
      pump()
    },
    close() {
      closed = true
      controlQueue.length = 0
      roundRobin.length = 0
      if (drainTimer) {
        clearTimeout(drainTimer)
        drainTimer = undefined
      }
    },
  }
}

export function startHeartbeat(
  socket: BrowserTunnelHost.BinarySocket,
  writer: ReturnType<typeof createFrameWriter>,
  intervalMs: number,
  timeoutMs: number,
  onTimeout: () => void,
) {
  let lastHeard = Date.now()
  const heard = () => {
    lastHeard = Date.now()
  }
  const offPong = socket.onPong?.(heard)
  let timer: ReturnType<typeof setInterval> | undefined
  if (intervalMs > 0) {
    timer = setInterval(() => {
      if (Date.now() - lastHeard > timeoutMs) {
        onTimeout()
        return
      }
      if (socket.readyState !== WS_OPEN) return
      socket.ping?.()
      writer.enqueueControl({ type: StreamWire.FrameType.PING, token: randomBytes(8) })
    }, intervalMs)
    timer.unref?.()
  }
  return {
    heard,
    stop() {
      if (timer) {
        clearInterval(timer)
        timer = undefined
      }
      offPong?.()
    },
  }
}

/**
 * Server-side multiplexed stream owner bound to one live desktop browser attachment.
 * Enforces egress policy, per-attachment and cross-attachment caps, credit-based flow control,
 * half-close, RESET cancellation, and clean teardown of every owned target TCP socket on close.
 */

export function takeChunk(chunks: Uint8Array[], offset: number, maxBytes: number) {
  const head = chunks[0]
  const available = head.byteLength - offset
  if (available <= maxBytes) {
    chunks.shift()
    return {
      bytes: offset === 0 ? head : head.subarray(offset),
      nextOffset: 0,
    }
  }
  return {
    bytes: head.subarray(offset, offset + maxBytes),
    nextOffset: offset + maxBytes,
  }
}

export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

export function asError(error: unknown) {
  return error instanceof Error ? error : new Error(String(error))
}

export function resetCodeMessage(code: StreamWire.ResetCodeValue) {
  switch (code) {
    case StreamWire.ResetCode.CANCELLED:
      return "Browser tunnel stream was cancelled."
    case StreamWire.ResetCode.CONNECT_FAILED:
      return "Browser tunnel could not connect to the target."
    case StreamWire.ResetCode.POLICY_DENIED:
      return "Target address is blocked by browser egress policy."
    case StreamWire.ResetCode.LIMIT_EXCEEDED:
      return "Browser tunnel resource limit exceeded."
    case StreamWire.ResetCode.PROTOCOL_ERROR:
      return "Browser tunnel protocol error."
    case StreamWire.ResetCode.ATTACHMENT_CLOSED:
      return "Browser attachment was closed."
    case StreamWire.ResetCode.INTERNAL_ERROR:
      return "Browser tunnel target socket error."
  }
}
