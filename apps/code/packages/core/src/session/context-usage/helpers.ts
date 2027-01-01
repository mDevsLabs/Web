import type { ContentPart, Message } from "@mdevs/mai-ai/effect"
import type { Attachment, FileAttachment } from "@mdevs/mai-schema/prompt"
import { Provider } from "@mdevs/mai-schema/provider"
import type { SessionContextUsage as SCU } from "@mdevs/mai-schema/session-context-usage"
import { isRecord } from "@mdevs/mai-util/record"
import { Schema } from "effect"
import { CodeModeCatalog } from "../../codemode/catalog.js"
import type { Database } from "../../database/database.js"
import { Mime } from "../../mime.js"
import { Model } from "../../model.js"
import { SessionHistory } from "../history.js"
import { SessionMessage } from "../message.js"
import type { SessionSchema } from "../schema.js"
import { SessionStored } from "../stored.js"

export type Db = Database.Interface["db"]
export type RawDraft = Omit<SCU.RawPart, "index" | "offsetTokens">
export type Slice = SCU.PromptPart & { wire: string; category: SCU.BucketID; ref: SCU.ItemRef }
export type ResolvedPrompt = { source: SCU.PromptSource; system: Slice[]; tools: SCU.PromptPart[] }
export type WireExtra = {
  gid?: string
  dir?: "in" | "out"
  isCm?: boolean
  media?: { bytes: number; dim?: SCU.MediaDim }
}
export type WireItem = WireExtra & { kind: "wire"; part: RawDraft }
export type StepEvent = {
  kind: "step"
  seq: number
  messageID: SessionMessage.ID
  modelKey: string
  prompt: number
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
}
export type EpochItem = WireItem | StepEvent
export type MutItem = {
  id: string
  label: string
  tokens: number
  chars: number
  ref?: SCU.ItemRef
  inTok: number
  outTok: number
}
export type MutBucket = { tokens: number; count: number; inTok: number; outTok: number; items: MutItem[] }

export interface Input {
  readonly sessionID: SessionSchema.ID
  readonly topItems?: number | undefined
  readonly includeText?: boolean | undefined
}
export interface RawInput {
  readonly sessionID: SessionSchema.ID
  readonly includePrompt?: boolean | undefined
}

export const isToolFileRef = Schema.is(SessionStored.ToolFileRef)
export const isMessageID = Schema.is(SessionMessage.ID)
export const decodeModelJson = Schema.decodeUnknownOption(Schema.fromJsonString(Model.Ref))
export const decodeNativeWindow = Schema.decodeUnknownOption(SessionHistory.NativeWindow)
export const decodeCodeMode = Schema.decodeUnknownOption(Schema.toCodecJson(CodeModeCatalog.Catalog))
export const FALLBACK_MODEL: Model.Ref = { providerID: Provider.ID.make("unknown"), id: Model.ID.make("unknown") }

export const nonNeg = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0)
export const snip = (s: string, max = 56) => s.replace(/\s+/g, " ").trim().slice(0, max)
export const safeJson = (v: unknown) => {
  try {
    return JSON.stringify(v) ?? ""
  } catch {
    return ""
  }
}
export const isFileEntry = (v: unknown): v is { path: string; content: string } =>
  isRecord(v) && typeof v.path === "string" && typeof v.content === "string"
const IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"])
// Matches `isMediaAttachment` in `./runner/to-llm-message.ts` so skipped images (e.g. image/bmp) don't shift file indices.
export const isMediaMime = (mime: string) =>
  IMAGE_MIMES.has(mime) || mime === "application/pdf" || Mime.audioVideo.has(mime)
export const isNative = (m: SessionMessage.MediaInfo) => m.type === "compaction" && SessionHistory.isNativeCompaction(m)
export const toRole = (r: Message["role"]): SCU.RawRole =>
  r === "system" || r === "assistant" || r === "tool" ? r : "user"
export const toolsLen = (tools: readonly SCU.PromptPart[]) =>
  tools.length === 0 ? 0 : tools.reduce((s, t) => s + t.chars, 0) + tools.length + 1
export const toModelRef = (v: { id: string; providerID: string; variant?: string }): Model.Ref => ({
  id: Model.ID.make(v.id),
  providerID: Provider.ID.make(v.providerID),
  ...(v.variant ? { variant: Model.VariantID.make(v.variant) } : {}),
})
const stubFile = (file: Attachment): FileAttachment => {
  if (!("uri" in file)) return file
  const { uri, bytes: _b, width: _w, height: _h, ...rest } = file
  return { ...rest, data: isMediaMime(file.mime) ? uri : "" }
}
export const stubMsg = (msg: SessionMessage.MediaInfo): SessionMessage.Info => {
  if (msg.type !== "user") return msg
  if (!msg.files) {
    const { files: _f, ...rest } = msg
    return rest
  }
  return { ...msg, files: msg.files.map(stubFile) }
}
export const partChars = (p: ContentPart): number => {
  if (p.type === "text" || p.type === "reasoning") return p.text.length
  if (p.type === "compaction") return p.text?.length ?? 0
  if (p.type === "tool-call") return p.name.length + safeJson(p.input).length
  if (p.type !== "tool-result") return 0
  if (p.result.type === "content")
    return p.result.value.reduce((s, c) => s + (c.type === "text" ? c.text.length : 0), 0)
  return typeof p.result.value === "string" ? p.result.value.length : safeJson(p.result.value).length
}
export const msgRef = (
  messageID: SessionMessage.ID,
  o?: { index?: number; name?: string; source?: string },
): SCU.ItemRef => ({
  kind: "message",
  messageID,
  ...(o?.index !== undefined ? { index: o.index } : {}),
  ...(o?.name ? { name: o.name } : {}),
  ...(o?.source ? { source: o.source } : {}),
})
export const fileRefOpts = (hit?: { file: Attachment; index: number }) =>
  hit ? { index: hit.index, ...(hit.file.name ? { name: hit.file.name } : {}) } : undefined
