import path from "node:path"
import { getMaiCodeApiBase, readStoredLocalDeviceState } from "@mdevs/mai-auth"
import type { Form as FormSchema } from "@mdevs/mai-schema/form"
import {
  type BufferedSseEvent,
  MAX_PREVIEW_CHARS,
  MAX_STORED_TEXT_CHARS,
  REASONING_EFFORT_ORDER,
  SERVER_STREAM_EPOCH,
  type TrackedRemoteRun,
  VALID_REASONING_EFFORTS,
  readActiveToken,
} from "./types"

/**
 * Recale un effort de réflexion sur la liste des variants réellement exposés
 * par le modèle CLI (ordre décroissant : demandé -> niveau inférieur le plus
 * proche -> niveau le plus faible disponible). Retourne `undefined` si le
 * modèle n'expose aucun variant d'effort afin de ne jamais déclencher
 * `VariantUnavailableError`.
 */
export function clampVariantToModel(
  requestedEffort: string | null | undefined,
  availableVariants: readonly string[],
): string | undefined {
  if (availableVariants.length === 0) return undefined
  const availableSet = new Set(availableVariants.map((v) => v.trim().toLowerCase()).filter(Boolean))
  if (availableSet.size === 0) return undefined
  const effort = (requestedEffort ?? "").trim().toLowerCase()
  if (!effort || effort === "none") {
    return availableSet.has("none") && effort === "none" ? "none" : undefined
  }
  if (availableSet.has(effort)) return effort
  const wantedIndex = REASONING_EFFORT_ORDER.indexOf(effort as (typeof REASONING_EFFORT_ORDER)[number])
  if (wantedIndex >= 0) {
    for (let i = wantedIndex + 1; i < REASONING_EFFORT_ORDER.length; i += 1) {
      const candidate = REASONING_EFFORT_ORDER[i]
      if (candidate !== "none" && availableSet.has(candidate)) {
        return candidate
      }
    }
  }
  for (let i = REASONING_EFFORT_ORDER.length - 1; i >= 0; i -= 1) {
    const candidate = REASONING_EFFORT_ORDER[i]
    if (candidate !== "none" && availableSet.has(candidate)) {
      return candidate
    }
  }
  return undefined
}

export function isFileMutatingToolName(toolName: string): boolean {
  const lower = toolName.toLowerCase()
  return (
    lower === "edit" ||
    lower === "write" ||
    lower === "patch" ||
    lower === "delete" ||
    lower === "apply_patch" ||
    lower.includes("edit_file") ||
    lower.includes("write_file") ||
    lower.includes("create_file") ||
    lower.includes("delete_file")
  )
}

export function extractToolTargetFilePath(input: Record<string, unknown>, baseDirectory: string): string | null {
  const candidate =
    readString(input, "filePath").trim() ||
    readString(input, "path").trim() ||
    readString(input, "file_path").trim() ||
    readString(input, "targetPath").trim()
  if (!candidate) return null
  return path.isAbsolute(candidate) ? candidate : path.resolve(baseDirectory, candidate)
}

export function formatSseFrame(entry: BufferedSseEvent): string {
  return `id: ${entry.id}\nevent: ${entry.event}\ndata: ${JSON.stringify(entry.data)}\n\n`
}

export function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

export function readString(obj: Record<string, unknown>, key: string): string {
  const val = obj[key]
  return typeof val === "string" ? val : ""
}

export function truncateText(value: string, maxChars = MAX_PREVIEW_CHARS): string {
  if (value.length <= maxChars) return value
  return `${value.slice(0, maxChars)}\n… [tronqué]`
}

export function appendCapped(current: string, delta: string): string {
  const next = current + delta
  if (next.length <= MAX_STORED_TEXT_CHARS) return next
  return next.slice(next.length - MAX_STORED_TEXT_CHARS)
}

export function extractStructuredErrorMessage(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim()) {
    return truncateText(value.trim(), 600)
  }
  if (value instanceof Error && value.message.trim()) {
    return truncateText(value.message.trim(), 600)
  }
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>
    if (typeof rec.message === "string" && rec.message.trim()) {
      return truncateText(rec.message.trim(), 600)
    }
    if (rec.error && typeof rec.error === "object") {
      const nested = rec.error as Record<string, unknown>
      if (typeof nested.message === "string" && nested.message.trim()) {
        return truncateText(nested.message.trim(), 600)
      }
    }
    if (typeof rec.type === "string" && rec.type.trim()) {
      return `Erreur (${rec.type.trim()}).`
    }
  }
  return fallback
}

export function extractToolContentPreview(content: unknown): string {
  if (!Array.isArray(content)) return ""
  const parts: string[] = []
  for (const item of content) {
    if (typeof item === "string") {
      parts.push(item)
      continue
    }
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>
      if (typeof rec.text === "string" && rec.text.trim()) {
        parts.push(rec.text)
      } else if (typeof rec.output === "string" && rec.output.trim()) {
        parts.push(rec.output)
      }
    }
  }
  return truncateText(parts.join("\n").trim())
}

export function formatInputPreview(input: Record<string, unknown>): string {
  if (typeof input.command === "string" && input.command.trim()) {
    return truncateText(input.command.trim(), 1_000)
  }
  if (typeof input.path === "string" && input.path.trim()) {
    return truncateText(input.path.trim(), 600)
  }
  if (typeof input.filePath === "string" && input.filePath.trim()) {
    return truncateText(input.filePath.trim(), 600)
  }
  if (typeof input.pattern === "string" && input.pattern.trim()) {
    return truncateText(input.pattern.trim(), 600)
  }
  const keys = Object.keys(input)
  if (keys.length === 0) return ""
  try {
    return truncateText(JSON.stringify(input), 1_000)
  } catch {
    return ""
  }
}

export function extractEventSessionId(event: { readonly data?: unknown }): string | undefined {
  if (!event.data || typeof event.data !== "object") return undefined
  const record = event.data as Record<string, unknown>
  if (typeof record.sessionID === "string") return record.sessionID
  if (record.form && typeof record.form === "object" && !Array.isArray(record.form)) {
    const formSid = (record.form as Record<string, unknown>).sessionID
    if (typeof formSid === "string") return formSid
  }
  return undefined
}

export function isNonNegotiablePermission(data: Record<string, unknown>): boolean {
  const metadata = asObject(data.metadata)
  if (metadata.required === true) return true
  const action = readString(data, "action").toLowerCase()
  const resources = Array.isArray(data.resources)
    ? data.resources.filter((r): r is string => typeof r === "string").join(" ")
    : ""
  const combined = `${action} ${resources}`.toLowerCase()
  return (
    action.includes("external") ||
    action.includes("delete") ||
    action.includes("permission") ||
    /\b(rm\s+-rf|git\s+push|chmod|chown|sudo|curl\s+.*-x\s*post)\b/i.test(combined)
  )
}

export function normalizeEffortValue(reasoningLevel?: string | null): string | null {
  const effort = (reasoningLevel ?? "").trim().toLowerCase()
  if (!effort || !VALID_REASONING_EFFORTS.has(effort)) return null
  return effort
}

export function extractInboxUserText(item: unknown): string {
  const obj = asObject(item)
  const direct = readString(obj, "text").trim()
  if (direct) return direct
  const parts = Array.isArray(obj.parts) ? obj.parts : Array.isArray(obj.content) ? obj.content : []
  const chunks: string[] = []
  for (const part of parts) {
    if (typeof part === "string" && part.trim()) {
      chunks.push(part.trim())
    } else if (part && typeof part === "object") {
      const rec = part as Record<string, unknown>
      if (typeof rec.text === "string" && rec.text.trim()) {
        chunks.push(rec.text.trim())
      }
    }
  }
  return chunks.join("\n").trim()
}

export function sanitizeFormAnswer(raw: unknown): FormSchema.Answer {
  const obj = asObject(raw)
  const answer: Record<string, FormSchema.Value> = {}
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      answer[key] = value
    } else if (Array.isArray(value)) {
      answer[key] = value.filter((item): item is string => typeof item === "string")
    }
  }
  return answer
}

export function parseJsonSafe(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {}
  try {
    return asObject(JSON.parse(raw))
  } catch {
    return {}
  }
}

export function decodePathSegment(requestUrl: string, prefix: string, suffix = ""): string {
  const pathname = new URL(requestUrl, "http://localhost").pathname
  const rest = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : ""
  const trimmed = suffix && rest.endsWith(suffix) ? rest.slice(0, -suffix.length) : rest
  return decodeURIComponent(trimmed.replace(/\/+$/, ""))
}

export function buildRunSnapshot(tracked: TrackedRemoteRun, hasCheckpoint = false): Record<string, unknown> {
  return {
    assistantText: tracked.assistantText,
    chatId: tracked.chatId,
    createdAt: tracked.createdAt,
    currentTurnId: tracked.currentTurnId,
    directory: tracked.directory,
    error: tracked.error,
    hasCheckpoint,
    lastEventId: tracked.lastEventId,
    mode: tracked.mode,
    modelId: tracked.modelId,
    pendingApprovals: Array.from(tracked.pendingApprovals.values()),
    pendingForms: Array.from(tracked.pendingForms.values()),
    reasoningLevel: tracked.reasoningLevel,
    reasoningText: tracked.reasoningText,
    runId: tracked.runId,
    sessionId: tracked.sessionID,
    shells: Array.from(tracked.shells.values()),
    status: tracked.status,
    stepCount: tracked.stepCount,
    streamEpoch: SERVER_STREAM_EPOCH,
    tools: Array.from(tracked.tools.values()),
    turnStartedAt: tracked.turnStartedAt,
    updatedAt: tracked.updatedAt,
    usage: tracked.usage,
  }
}

export async function syncUserMessageFromCliToWeb(
  tracked: TrackedRemoteRun,
  messageId: string,
  text: string,
): Promise<void> {
  const token = readActiveToken()
  if (!token || !text.trim()) return
  const stored = readStoredLocalDeviceState()
  const apiBase = (stored?.apiBase || getMaiCodeApiBase()).replace(/\/+$/, "")
  try {
    await fetch(`${apiBase}/conversations/${encodeURIComponent(tracked.chatId)}/sync`, {
      body: JSON.stringify({
        deviceId: stored?.deviceId ?? null,
        messages: [
          {
            createdAt: new Date().toISOString(),
            id: messageId,
            parts: [{ text: text.trim(), type: "text" }],
            role: "user" as const,
          },
        ],
      }),
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      method: "POST",
      signal: AbortSignal.timeout(8_000),
    })
  } catch {
    // Synchronisation au mieux : ne perturbe jamais l'exécution locale.
  }
}

export async function syncCompletedTurnToWeb(tracked: TrackedRemoteRun): Promise<void> {
  const token = readActiveToken()
  if (!token) return
  const stored = readStoredLocalDeviceState()
  const apiBase = (stored?.apiBase || getMaiCodeApiBase()).replace(/\/+$/, "")
  const parts: Array<Record<string, unknown>> = []
  if (tracked.reasoningText.trim()) {
    parts.push({ text: tracked.reasoningText.trim(), type: "reasoning" })
  }
  if (tracked.assistantText.trim()) {
    parts.push({ text: tracked.assistantText.trim(), type: "text" })
  }
  const artifacts: Array<Record<string, unknown>> = []
  for (const tool of tracked.tools.values()) {
    if (tool.status === "running") continue
    artifacts.push({
      clientEventId: `tool:${tracked.currentTurnId}:${tool.toolCallId}`,
      commandOutput: tool.output || tool.error || tool.inputPreview || null,
      kind: "tool_call",
      metadata: { status: tool.status, toolName: tool.toolName, turnId: tracked.currentTurnId },
      runId: tracked.runId,
      title: `${tool.toolName}${tool.inputPreview ? ` — ${tool.inputPreview.slice(0, 120)}` : ""}`,
    })
  }
  for (const shell of tracked.shells.values()) {
    artifacts.push({
      clientEventId: `shell:${tracked.currentTurnId}:${shell.id}`,
      commandOutput: shell.output ?? null,
      kind: "command_output",
      metadata: { exitCode: shell.exitCode ?? null, status: shell.status, turnId: tracked.currentTurnId },
      runId: tracked.runId,
      title: shell.command.slice(0, 200),
    })
  }
  const turnMessageId = tracked.currentTurnId
  const messages =
    parts.length > 0 && !tracked.syncedMessageIds.has(turnMessageId)
      ? [{ createdAt: new Date().toISOString(), id: turnMessageId, parts, role: "assistant" as const }]
      : []
  if (messages.length === 0 && artifacts.length === 0) return

  try {
    const res = await fetch(`${apiBase}/conversations/${encodeURIComponent(tracked.chatId)}/sync`, {
      body: JSON.stringify({
        artifacts,
        deviceId: stored?.deviceId ?? null,
        messages,
      }),
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      method: "POST",
      signal: AbortSignal.timeout(8_000),
    })
    if (res.ok && messages.length > 0) {
      tracked.syncedMessageIds.add(turnMessageId)
    }
  } catch {
    // Synchronisation au mieux : ne doit jamais perturber l'exécution locale.
  }
}
