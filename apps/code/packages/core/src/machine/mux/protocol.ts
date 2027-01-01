import { type Cause, type Deferred, type Effect, Option, type Queue, Result, Schema, type Stream } from "effect"
import { Frames } from "../frames.js"
import { FileInfo, FsError, NonNegativeInt } from "../wire.js"

// Wire-v4 (`mux-v1`) binary channel multiplexer inside Noise transport messages.
//
// Each carrier message is one Noise transport message whose plaintext begins with a 5-byte big-endian header:
//   byte 0:      (kind << 4) | flags
//   bytes 1..5:  channel_id (u32 big-endian)
//   bytes 5..:   payload (0..=65,514 bytes)
//
// `kind` is 1..7 so byte 0 is always in 0x10..0x7F and never collides with wire-v3 `0x00` (FINAL) / `0x01` (MORE).
// Channel 0 carries link-level frames (`SETTINGS`, `GOAWAY`). Channel 1 is the pre-opened `control` channel carrying
// existing JSON RPCs with `MSG_END`. Dynamic channels (`>= 2`) use odd IDs for home-initiated channels and even IDs
// for worker-initiated channels.

export const HEADER_LEN = 5
/** Largest payload inside one `mux-v1` Noise frame: `65,535 - 16 (tag) - 5 (header) = 65,514`. */
export const MAX_PAYLOAD = Frames.MAX_FRAME - Frames.MIN_FRAME - HEADER_LEN
export const CONTROL_CHANNEL = 1
/** Largest single JSON message carried on pre-opened `control` channel 1 (16 MiB; large files use `bulk`). */
export const MAX_CONTROL_MESSAGE = 16 * 1024 * 1024
/** Safe floor for `control` send credit before the peer's initial `SETTINGS` arrives (0-RTT). */
export const INITIAL_CONTROL_CREDIT = 256 * 1024
export const DEFAULT_CONTROL_CREDIT = 512 * 1024
export const DEFAULT_BULK_CREDIT = 4 * 1024 * 1024
/** Max per-channel direct bulk receive window so 4 concurrent transfers run without starving each other. */
export const PER_CHANNEL_BULK_CREDIT = 1024 * 1024
export const RELAYED_BULK_CREDIT = 256 * 1024
export const RELAYED_PER_CHANNEL_BULK_CREDIT = 128 * 1024
export const RELAYED_BULK_PAYLOAD = 16 * 1024
export const MIN_CHANNEL_WINDOW = 64 * 1024
export const MAX_CONCURRENT_CHANNELS = 256
export const RESET_TOMBSTONE_CAP = 512
export const MAX_WINDOW = 0xffff_ffff
export const MAX_REASON_BYTES = 512

export const Kind = {
  Settings: 1,
  Open: 2,
  OpenAck: 3,
  Data: 4,
  WindowUpdate: 5,
  Reset: 6,
  GoAway: 7,
} as const
export type Kind = (typeof Kind)[keyof typeof Kind]

export const Flag = {
  Fin: 0x01,
  MsgEnd: 0x02,
} as const

export const ResetCode = {
  Cancel: 0,
  ProtocolError: 1,
  FlowControl: 2,
  Unsupported: 3,
  IoError: 4,
  Denied: 5,
  Superseded: 6,
} as const
export type ResetCode = (typeof ResetCode)[keyof typeof ResetCode]

const isResetCode = (value: number): value is ResetCode =>
  Number.isInteger(value) && value >= ResetCode.Cancel && value <= ResetCode.Superseded

export const Settings = Schema.Struct({
  version: Schema.Literal(1),
  controlCredit: Schema.Int.check(Schema.isBetween({ minimum: INITIAL_CONTROL_CREDIT, maximum: MAX_WINDOW })),
  maxBulkPayload: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1024, maximum: MAX_PAYLOAD }))),
  channels: Schema.Array(Schema.String),
})
export type Settings = typeof Settings.Type

export const BulkReadOpen = Schema.Struct({
  kind: Schema.Literal("bulk-read"),
  path: Schema.String,
  range: Schema.optionalKey(Schema.Struct({ offset: NonNegativeInt, length: NonNegativeInt })),
  initialCredit: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MAX_WINDOW })),
})
export type BulkReadOpen = typeof BulkReadOpen.Type

export const BulkWriteOpen = Schema.Struct({
  kind: Schema.Literal("bulk-write"),
  path: Schema.String,
  mode: Schema.Literals(["write", "append"]),
  initialCredit: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MAX_WINDOW })),
})
export type BulkWriteOpen = typeof BulkWriteOpen.Type

export const OpenPayload = Schema.Union([BulkReadOpen, BulkWriteOpen])
export type OpenPayload = typeof OpenPayload.Type

export const OpenAckPayload = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    initialCredit: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MAX_WINDOW })),
    info: Schema.optionalKey(FileInfo),
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    code: Schema.Int.check(Schema.isBetween({ minimum: ResetCode.Cancel, maximum: ResetCode.Superseded })),
    message: Schema.String,
    fsError: Schema.optionalKey(FsError),
  }),
])
export type OpenAckPayload = typeof OpenAckPayload.Type

/** Outcome JSON sent on `bulk-write` as a single `DATA(MSG_END | FIN)` frame once the worker commits or fails. */
export const BulkWriteOutcome = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(true) }),
  Schema.Struct({ ok: Schema.Literal(false), error: FsError }),
])
export type BulkWriteOutcome = typeof BulkWriteOutcome.Type

export type Frame =
  | { readonly _tag: "Settings"; readonly settings: Settings }
  | { readonly _tag: "Open"; readonly channelID: number; readonly open: OpenPayload }
  | { readonly _tag: "OpenAck"; readonly channelID: number; readonly ack: OpenAckPayload }
  | {
      readonly _tag: "Data"
      readonly channelID: number
      readonly fin: boolean
      readonly msgEnd: boolean
      readonly payload: Uint8Array
    }
  | { readonly _tag: "WindowUpdate"; readonly channelID: number; readonly increment: number }
  | { readonly _tag: "Reset"; readonly channelID: number; readonly code: ResetCode; readonly reason?: string }
  | { readonly _tag: "GoAway"; readonly lastChannelID: number; readonly code: ResetCode; readonly reason?: string }

export type FrameError = "BadFrame" | "TooLong" | "FlowControl"

export class ChannelError extends Schema.TaggedError<ChannelError>()("Mux.ChannelError", {
  code: Schema.Int.check(Schema.isBetween({ minimum: ResetCode.Cancel, maximum: ResetCode.Superseded })),
  message: Schema.String,
  fsError: Schema.optionalKey(FsError),
}) {}

/** Compact hibernation state for protocol 4 links (fits well within Durable Object's 2,048-byte attachment limit). */
export const ResumableState = Schema.Struct({
  cs: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MAX_WINDOW })), // controlSendCredit
  cr: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MAX_WINDOW })), // controlRecvCredit
  cc: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MAX_WINDOW })), // controlConsumed
  cw: Schema.Int.check(Schema.isBetween({ minimum: INITIAL_CONTROL_CREDIT, maximum: MAX_WINDOW })), // controlWindow
  nc: Schema.Int.check(Schema.isBetween({ minimum: 2, maximum: MAX_WINDOW })), // nextChannelID
  lr: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MAX_WINDOW })), // lastRemoteChannelID
  mb: Schema.Int.check(Schema.isBetween({ minimum: 1024, maximum: MAX_PAYLOAD })), // peerMaxBulkPayload
  ps: Schema.Boolean, // peerSettingsReceived
})
export type ResumableState = typeof ResumableState.Type

export interface Budgets {
  readonly control: number
  readonly pty: number
  readonly mcp: number
  readonly bulk: number
}

export const DEFAULT_BUDGETS: Budgets = {
  control: DEFAULT_CONTROL_CREDIT,
  pty: 512 * 1024,
  mcp: 2 * 1024 * 1024,
  bulk: DEFAULT_BULK_CREDIT,
}

export const WORKERD_BUDGETS: Budgets = {
  control: INITIAL_CONTROL_CREDIT,
  pty: 256 * 1024,
  mcp: 1024 * 1024,
  bulk: 2 * 1024 * 1024,
}

export type Role = "home" | "worker"
export type ChannelClass = "pty" | "mcp" | "forward" | "bulk"

export interface Channel {
  readonly id: number
  readonly ack: Extract<OpenAckPayload, { readonly ok: true }>
  readonly chunks: Stream.Stream<Uint8Array, ChannelError>
  readonly send: (bytes: Uint8Array, options?: { readonly msgEnd?: boolean }) => Effect.Effect<void, ChannelError>
  readonly finish: () => Effect.Effect<void, ChannelError>
  readonly reset: (code: ResetCode, reason?: string) => void
}

export interface IncomingChannel {
  readonly id: number
  readonly open: OpenPayload
  readonly accept: (ack: {
    readonly initialCredit: number
    readonly info?: typeof FileInfo.Type
  }) => Effect.Effect<Channel | undefined>
  readonly reject: (code: ResetCode, message: string, fsError?: FsError) => void
}

export interface OpenOptions {
  readonly role: Role
  readonly budgets?: Budgets
  readonly relayed?: boolean
  readonly sendSettings?: boolean
  readonly supportedChannels?: ReadonlyArray<string>
  readonly initialState?: ResumableState
  readonly onOpen?: (channel: IncomingChannel) => Effect.Effect<void>
  readonly onStateChange?: () => void
  readonly onBusyChange?: (openDynamicChannels: number) => void
}

export interface Session<In, Out> {
  readonly send: (message: Out) => void
  readonly messages: Stream.Stream<In>
  readonly open: (open: OpenPayload, channelClass?: ChannelClass) => Effect.Effect<Channel, ChannelError>
  readonly goAway: (code: ResetCode, reason?: string) => void
  readonly snapshot: () => ResumableState | undefined
  readonly openChannels: () => number
  readonly onChannelsChange: (listener: (open: number) => void) => () => void
  readonly bulkBudget: () => number
}

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder("utf-8", { fatal: true })

const encodeSettingsJson = Schema.encodeSync(Schema.fromJsonString(Settings))
const decodeSettingsJson = Schema.decodeUnknownOption(Schema.fromJsonString(Settings))
const encodeOpenJson = Schema.encodeSync(Schema.fromJsonString(OpenPayload))
const decodeOpenJson = Schema.decodeUnknownOption(Schema.fromJsonString(OpenPayload))
const encodeOpenAckJson = Schema.encodeSync(Schema.fromJsonString(OpenAckPayload))
const decodeOpenAckJson = Schema.decodeUnknownOption(Schema.fromJsonString(OpenAckPayload))
export const encodeBulkWriteOutcome = Schema.encodeSync(Schema.fromJsonString(BulkWriteOutcome))
export const decodeBulkWriteOutcome = Schema.decodeUnknownOption(Schema.fromJsonString(BulkWriteOutcome))

const decodeUtf8Option = Option.liftThrowable((bytes: Uint8Array) => textDecoder.decode(bytes))

const isUint32 = (value: number) => Number.isInteger(value) && value >= 0 && value <= MAX_WINDOW

const packFrame = (
  kind: Kind,
  flags: number,
  channelID: number,
  payload: Uint8Array,
): Result.Result<Uint8Array, FrameError> => {
  if (!isUint32(channelID)) return Result.fail("BadFrame")
  if (payload.byteLength > MAX_PAYLOAD) return Result.fail("TooLong")
  const out = new Uint8Array(HEADER_LEN + payload.byteLength)
  out[0] = ((kind & 0x0f) << 4) | (flags & 0x0f)
  new DataView(out.buffer, out.byteOffset, HEADER_LEN).setUint32(1, channelID, false)
  if (payload.byteLength > 0) out.set(payload, HEADER_LEN)
  return Result.succeed(out)
}

export const truncateReason = (reason: string | undefined): string | undefined => {
  if (reason === undefined || reason.length === 0) return undefined
  const encoded = textEncoder.encode(reason)
  if (encoded.byteLength <= MAX_REASON_BYTES) return reason
  let end = MAX_REASON_BYTES
  // Walk back past UTF-8 continuation bytes (0b10xxxxxx) so we never split a code point.
  while (end > 0 && (encoded[end] & 0xc0) === 0x80) end--
  return textDecoder.decode(encoded.subarray(0, end))
}

const encodeReason = (reason: string | undefined): Result.Result<Uint8Array, FrameError> => {
  if (reason === undefined || reason.length === 0) return Result.succeed(new Uint8Array(0))
  const bytes = textEncoder.encode(reason)
  return bytes.byteLength > MAX_REASON_BYTES ? Result.fail("TooLong") : Result.succeed(bytes)
}

/** Whether a decrypted Noise frame plaintext begins with a `mux-v1` frame kind (`0x10..0x7F`). */
export const isMuxFrame = (plaintext: Uint8Array): boolean => {
  if (plaintext.byteLength < HEADER_LEN) return false
  const kind = plaintext[0] >> 4
  return kind >= Kind.Settings && kind <= Kind.GoAway
}

/**
 * Whether a decrypted or outgoing `mux-v1` plaintext frame leaves a `control` (channel 1) message half-transmitted.
 * Dynamic channels (`>= 2`) are tracked separately by `session.snapshot()` so completing a bulk transfer immediately
 * restores hibernation eligibility without waiting for another channel 1 frame.
 */
export const continues = (plaintext: Uint8Array): boolean => {
  if (plaintext.byteLength < HEADER_LEN) return true
  const kind = plaintext[0] >> 4
  const flags = plaintext[0] & 0x0f
  const channelID = new DataView(plaintext.buffer, plaintext.byteOffset, HEADER_LEN).getUint32(1, false)
  return kind === Kind.Data && channelID === CONTROL_CHANNEL && (flags & Flag.MsgEnd) === 0
}

/** Encodes a `mux-v1` frame into Noise plaintext bytes. Pure, synchronous, zero I/O. */
export const encodeFrame = (frame: Frame): Result.Result<Uint8Array, FrameError> => {
  switch (frame._tag) {
    case "Settings":
      return packFrame(Kind.Settings, 0, 0, textEncoder.encode(encodeSettingsJson(frame.settings)))
    case "Open":
      if (frame.channelID < 2) return Result.fail("BadFrame")
      return packFrame(Kind.Open, 0, frame.channelID, textEncoder.encode(encodeOpenJson(frame.open)))
    case "OpenAck":
      if (frame.channelID < 2) return Result.fail("BadFrame")
      return packFrame(Kind.OpenAck, 0, frame.channelID, textEncoder.encode(encodeOpenAckJson(frame.ack)))
    case "Data": {
      if (frame.channelID < 1) return Result.fail("BadFrame")
      if (frame.channelID === CONTROL_CHANNEL && frame.fin) return Result.fail("BadFrame")
      const flags = (frame.fin ? Flag.Fin : 0) | (frame.msgEnd ? Flag.MsgEnd : 0)
      return packFrame(Kind.Data, flags, frame.channelID, frame.payload)
    }
    case "WindowUpdate": {
      if (frame.channelID < 1 || !isUint32(frame.increment) || frame.increment === 0) return Result.fail("BadFrame")
      const payload = new Uint8Array(4)
      new DataView(payload.buffer).setUint32(0, frame.increment, false)
      return packFrame(Kind.WindowUpdate, 0, frame.channelID, payload)
    }
    case "Reset": {
      if (frame.channelID < 2 || !isResetCode(frame.code)) return Result.fail("BadFrame")
      const reason = encodeReason(frame.reason)
      if (Result.isFailure(reason)) return reason
      const payload = new Uint8Array(1 + reason.success.byteLength)
      payload[0] = frame.code
      if (reason.success.byteLength > 0) payload.set(reason.success, 1)
      return packFrame(Kind.Reset, 0, frame.channelID, payload)
    }
    case "GoAway": {
      if (!isUint32(frame.lastChannelID) || !isResetCode(frame.code)) return Result.fail("BadFrame")
      const reason = encodeReason(frame.reason)
      if (Result.isFailure(reason)) return reason
      const payload = new Uint8Array(5 + reason.success.byteLength)
      new DataView(payload.buffer).setUint32(0, frame.lastChannelID, false)
      payload[4] = frame.code
      if (reason.success.byteLength > 0) payload.set(reason.success, 5)
      return packFrame(Kind.GoAway, 0, 0, payload)
    }
  }
}

/** Decodes a decrypted Noise plaintext buffer into a validated `mux-v1` frame. Pure, synchronous, zero I/O. */
export const decodeFrame = (plaintext: Uint8Array): Result.Result<Frame, FrameError> => {
  if (plaintext.byteLength < HEADER_LEN || plaintext.byteLength > HEADER_LEN + MAX_PAYLOAD)
    return Result.fail("BadFrame")
  const kind = plaintext[0] >> 4
  const flags = plaintext[0] & 0x0f
  const channelID = new DataView(plaintext.buffer, plaintext.byteOffset, HEADER_LEN).getUint32(1, false)
  const payload = plaintext.subarray(HEADER_LEN)

  switch (kind) {
    case Kind.Settings: {
      if (flags !== 0 || channelID !== 0) return Result.fail("BadFrame")
      const parsed = Option.flatMap(decodeUtf8Option(payload), decodeSettingsJson)
      return Option.isSome(parsed)
        ? Result.succeed({ _tag: "Settings", settings: parsed.value })
        : Result.fail("BadFrame")
    }
    case Kind.Open: {
      if (flags !== 0 || channelID < 2) return Result.fail("BadFrame")
      const parsed = Option.flatMap(decodeUtf8Option(payload), decodeOpenJson)
      return Option.isSome(parsed)
        ? Result.succeed({ _tag: "Open", channelID, open: parsed.value })
        : Result.fail("BadFrame")
    }
    case Kind.OpenAck: {
      if (flags !== 0 || channelID < 2) return Result.fail("BadFrame")
      const parsed = Option.flatMap(decodeUtf8Option(payload), decodeOpenAckJson)
      return Option.isSome(parsed)
        ? Result.succeed({ _tag: "OpenAck", channelID, ack: parsed.value })
        : Result.fail("BadFrame")
    }
    case Kind.Data: {
      if (channelID < 1 || (flags & ~(Flag.Fin | Flag.MsgEnd)) !== 0) return Result.fail("BadFrame")
      const fin = (flags & Flag.Fin) !== 0
      const msgEnd = (flags & Flag.MsgEnd) !== 0
      if (channelID === CONTROL_CHANNEL && fin) return Result.fail("BadFrame")
      return Result.succeed({ _tag: "Data", channelID, fin, msgEnd, payload })
    }
    case Kind.WindowUpdate: {
      if (flags !== 0 || channelID < 1 || payload.byteLength !== 4) return Result.fail("BadFrame")
      const increment = new DataView(payload.buffer, payload.byteOffset, 4).getUint32(0, false)
      if (increment === 0) return Result.fail("BadFrame")
      return Result.succeed({ _tag: "WindowUpdate", channelID, increment })
    }
    case Kind.Reset: {
      if (flags !== 0 || channelID < 2 || payload.byteLength < 1 || payload.byteLength - 1 > MAX_REASON_BYTES)
        return Result.fail("BadFrame")
      const code = payload[0]
      if (!isResetCode(code)) return Result.fail("BadFrame")
      const reasonBytes = payload.subarray(1)
      if (reasonBytes.byteLength === 0) return Result.succeed({ _tag: "Reset", channelID, code })
      const reason = decodeUtf8Option(reasonBytes)
      return Option.isSome(reason)
        ? Result.succeed({ _tag: "Reset", channelID, code, reason: reason.value })
        : Result.fail("BadFrame")
    }
    case Kind.GoAway: {
      if (flags !== 0 || channelID !== 0 || payload.byteLength < 5 || payload.byteLength - 5 > MAX_REASON_BYTES)
        return Result.fail("BadFrame")
      const lastChannelID = new DataView(payload.buffer, payload.byteOffset, 4).getUint32(0, false)
      const code = payload[4]
      if (!isResetCode(code)) return Result.fail("BadFrame")
      const reasonBytes = payload.subarray(5)
      if (reasonBytes.byteLength === 0) return Result.succeed({ _tag: "GoAway", lastChannelID, code })
      const reason = decodeUtf8Option(reasonBytes)
      return Option.isSome(reason)
        ? Result.succeed({ _tag: "GoAway", lastChannelID, code, reason: reason.value })
        : Result.fail("BadFrame")
    }
    default:
      return Result.fail("BadFrame")
  }
}

export const classOfOpen = (open: OpenPayload): ChannelClass => {
  switch (open.kind) {
    case "bulk-read":
    case "bulk-write":
      return "bulk"
  }
}

export const quantumOfClass = (channelClass: ChannelClass, relayed: boolean) => {
  if (channelClass === "mcp") return 32 * 1024
  if (channelClass === "bulk") return relayed ? RELAYED_BULK_PAYLOAD : MAX_PAYLOAD
  return 16 * 1024
}

export interface OutboundPiece {
  readonly bytes: Uint8Array
  offset: number
  readonly msgEnd: boolean
}

export interface DynamicChannelState {
  readonly id: number
  readonly channelClass: ChannelClass
  readonly recvWindow: number
  reservedBudget: number
  sendCredit: number
  sendWindow: number
  recvCredit: number
  consumedSinceUpdate: number
  localFinQueued: boolean
  localFinSent: boolean
  remoteFin: boolean
  closed: boolean
  deficit: number
  readonly outbound: OutboundPiece[]
  outboundBytes: number
  readonly drainWaiters: Deferred.Deferred<void, ChannelError>[]
  readonly finWaiters: Deferred.Deferred<void, ChannelError>[]
  readonly inbound: Queue.Queue<Uint8Array, Cause.Done | ChannelError>
  readonly ackDeferred?: Deferred.Deferred<Extract<OpenAckPayload, { readonly ok: true }>, ChannelError>
}

export const defaultSupportedChannels: ReadonlyArray<string> = ["bulk-read", "bulk-write"]
