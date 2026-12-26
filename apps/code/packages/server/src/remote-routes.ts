export * as RemoteRoutes from "./remote-routes"

import { randomUUID } from "node:crypto"
import os from "node:os"
import {
  MaiAuthClient,
  fetchLocalDeviceApprovedRoots,
  getMaiCodeApiBase,
  readSessionTokenFromHandoff,
  readStoredLocalDeviceState,
} from "@mdevs/mai-auth"
import { Bus } from "@mdevs/mai-core/bus"
import { Command } from "@mdevs/mai-core/command"
import { Form } from "@mdevs/mai-core/form"
import { Instance } from "@mdevs/mai-core/instance/service"
import { Location } from "@mdevs/mai-core/location"
import { LocationServiceMap } from "@mdevs/mai-core/location-service-map"
import { Permission } from "@mdevs/mai-core/permission"
import { AbsolutePath } from "@mdevs/mai-core/schema"
import { Session } from "@mdevs/mai-core/session"
import { Agent } from "@mdevs/mai-schema/agent"
import { Form as FormSchema } from "@mdevs/mai-schema/form"
import { Model as ModelSchema } from "@mdevs/mai-schema/model"
import { Permission as PermissionSchema } from "@mdevs/mai-schema/permission"
import { Provider as ProviderSchema } from "@mdevs/mai-schema/provider"
import type { SessionID } from "@mdevs/mai-schema/session-id"
import { assertLocalPathConfined, canonicalizePath } from "@mdevs/mai-util/security/path-confinement"
import { Cause, Context, Effect, Option, Queue, Stream } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { RemoteAccess } from "./remote-access"
import {
  LOCAL_EXPLORER_MAX_ENTRIES,
  LOCAL_EXPLORER_MAX_FILE_BYTES,
  LOCAL_GIT_DIFF_MAX_BYTES,
  LocalRemoteRunCoordinator,
  listConfinedDirectory,
  listSafeLocalDirectories,
  readConfinedFile,
  readConfinedGitDiff,
} from "./remote-runner"
import { LocalRelayVerifier } from "./security/remote-verify"

/**
 * Routes HTTP `/api/remote/*` appelées exclusivement par le relais authentifié
 * de mAI Web via tunnel chiffré.
 *
 * Chaque requête est vérifiée par signature HMAC-SHA256 (`LocalRelayVerifier`)
 * à partir du `relaySecret` mémorisé dans `device-state.json`, avec fenêtre
 * temporelle ±60 s et anti-rejeu de nonces.
 */

export interface RemoteRelayConfig {
  readonly getRelaySecret: () => string | null
  readonly getApprovedRoots: () => Promise<readonly string[]>
}

function readActiveToken(): string | undefined {
  const handoff = readSessionTokenFromHandoff()
  if (handoff.valid && handoff.token) return handoff.token
  return new MaiAuthClient().readSession()?.token
}

export const RelayConfig = Context.Reference<RemoteRelayConfig>("@mdevs/mai-server/RemoteRelayConfig", {
  defaultValue: () => ({
    getRelaySecret: () => readStoredLocalDeviceState()?.relaySecret ?? null,
    getApprovedRoots: async () => {
      const token = readActiveToken()
      if (!token) {
        return readStoredLocalDeviceState()?.approvedRoots ?? []
      }
      return fetchLocalDeviceApprovedRoots({
        apiBase: getMaiCodeApiBase(),
        token,
      })
    },
  }),
})

export type RemoteRunStatus = "queued" | "running" | "completed" | "stopped" | "failed"

export interface RemoteToolState {
  readonly toolCallId: string
  toolName: string
  status: "running" | "completed" | "failed"
  input?: Record<string, unknown>
  inputPreview?: string
  output?: string
  error?: string
  startedAt: number
  completedAt?: number
}

export interface RemoteShellState {
  readonly id: string
  command: string
  status: "running" | "completed" | "failed"
  output?: string
  exitCode?: number | null
  startedAt: number
  completedAt?: number
}

export interface RemotePendingApprovalState {
  readonly id: string
  readonly toolName: string
  readonly target: string
  readonly effect: string
  readonly nonNegotiable: boolean
}

export interface RemotePendingFormState {
  readonly id: string
  readonly title: string
  readonly fields: readonly FormSchema.Field[]
  readonly metadata?: Record<string, unknown>
}

interface TrackedRemoteRun {
  readonly runId: string
  readonly chatId: string
  readonly directory: string
  mode: "agent" | "plan"
  readonly sessionID: SessionID
  readonly createdAt: number
  updatedAt: number
  turnStartedAt: number
  currentTurnId: string
  stepCount: number
  usage: {
    inputTokens?: number
    outputTokens?: number
    reasoningTokens?: number
    totalTokens?: number
  }
  status: RemoteRunStatus
  modelId: string | null
  reasoningLevel: string | null
  reasoningText: string
  assistantText: string
  error: string | null
  pendingWebPrompts: number
  readonly tools: Map<string, RemoteToolState>
  readonly shells: Map<string, RemoteShellState>
  readonly pendingApprovals: Map<string, RemotePendingApprovalState>
  readonly pendingForms: Map<string, RemotePendingFormState>
  readonly syncedMessageIds: Set<string>
  lastEventId: number
}

interface BufferedSseEvent {
  readonly id: number
  readonly event: string
  readonly data: Record<string, unknown>
}

const MAX_BUFFERED_EVENTS_PER_RUN = 1_000
const MAX_PREVIEW_CHARS = 8_000
const MAX_STORED_TEXT_CHARS = 120_000
const VALID_REASONING_EFFORTS = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"])
const SERVER_STREAM_EPOCH = randomUUID()
const SERVER_STARTED_AT = Date.now()

function formatSseFrame(entry: BufferedSseEvent): string {
  return `id: ${entry.id}\nevent: ${entry.event}\ndata: ${JSON.stringify(entry.data)}\n\n`
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

function readString(obj: Record<string, unknown>, key: string): string {
  const val = obj[key]
  return typeof val === "string" ? val : ""
}

function truncateText(value: string, maxChars = MAX_PREVIEW_CHARS): string {
  if (value.length <= maxChars) return value
  return `${value.slice(0, maxChars)}\n… [tronqué]`
}

function appendCapped(current: string, delta: string): string {
  const next = current + delta
  if (next.length <= MAX_STORED_TEXT_CHARS) return next
  return next.slice(next.length - MAX_STORED_TEXT_CHARS)
}

function extractStructuredErrorMessage(value: unknown, fallback: string): string {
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

function extractToolContentPreview(content: unknown): string {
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

function formatInputPreview(input: Record<string, unknown>): string {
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

function extractEventSessionId(event: { readonly data?: unknown }): string | undefined {
  if (!event.data || typeof event.data !== "object") return undefined
  const record = event.data as Record<string, unknown>
  if (typeof record.sessionID === "string") return record.sessionID
  if (record.form && typeof record.form === "object" && !Array.isArray(record.form)) {
    const formSid = (record.form as Record<string, unknown>).sessionID
    if (typeof formSid === "string") return formSid
  }
  return undefined
}

function isNonNegotiablePermission(data: Record<string, unknown>): boolean {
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

function buildModelRef(modelId?: string, reasoningLevel?: string): ModelSchema.Ref | undefined {
  const cleaned = (modelId ?? "").trim()
  if (!cleaned) return undefined
  const normalizedId = cleaned.startsWith("mai/") ? cleaned.slice(4).trim() : cleaned
  if (!normalizedId) return undefined
  const effort = (reasoningLevel ?? "").trim().toLowerCase()
  const validVariant = effort && effort !== "none" && VALID_REASONING_EFFORTS.has(effort) ? effort : undefined
  return ModelSchema.Ref.make({
    id: ModelSchema.ID.make(normalizedId),
    providerID: ProviderSchema.ID.mai,
    ...(validVariant ? { variant: ModelSchema.VariantID.make(validVariant) } : {}),
  })
}

function normalizeEffortValue(reasoningLevel?: string | null): string | null {
  const effort = (reasoningLevel ?? "").trim().toLowerCase()
  if (!effort || !VALID_REASONING_EFFORTS.has(effort)) return null
  return effort
}

function extractInboxUserText(item: unknown): string {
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

function sanitizeFormAnswer(raw: unknown): FormSchema.Answer {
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

function buildRunSnapshot(tracked: TrackedRemoteRun): Record<string, unknown> {
  return {
    assistantText: tracked.assistantText,
    chatId: tracked.chatId,
    createdAt: tracked.createdAt,
    currentTurnId: tracked.currentTurnId,
    directory: tracked.directory,
    error: tracked.error,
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

async function syncUserMessageFromCliToWeb(tracked: TrackedRemoteRun, messageId: string, text: string): Promise<void> {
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

async function syncCompletedTurnToWeb(tracked: TrackedRemoteRun): Promise<void> {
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

export const layer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const relayConfig = yield* RelayConfig
    const maybeSession = yield* Effect.serviceOption(Session.Service)
    const maybeInstances = yield* Effect.serviceOption(Instance.Service)
    const maybeLocations = yield* Effect.serviceOption(LocationServiceMap.Service)
    const maybeBus = yield* Effect.serviceOption(Bus.Service)
    const maybeDenied = yield* RemoteAccess.make.pipe(Effect.option)

    const coordinator = new LocalRemoteRunCoordinator()
    const runsById = new Map<string, TrackedRemoteRun>()
    const latestRunIdByChatId = new Map<string, string>()
    const runIdBySessionId = new Map<SessionID, string>()
    const sessionByChatId = new Map<string, SessionID>()
    const runBuffers = new Map<string, BufferedSseEvent[]>()
    const runSubscribers = new Map<string, Set<Queue.Queue<string>>>()
    let nextEventSeq = 1

    let cachedSecret: string | null = null
    let verifier: LocalRelayVerifier | null = null

    const getVerifier = (): LocalRelayVerifier | null => {
      const secret = relayConfig.getRelaySecret()?.trim() || null
      if (!secret) {
        cachedSecret = null
        verifier = null
        return null
      }
      if (secret !== cachedSecret || !verifier) {
        cachedSecret = secret
        verifier = new LocalRelayVerifier(secret)
      }
      return verifier
    }

    const pushRunEvent = (runId: string, event: string, data: Record<string, unknown>): BufferedSseEvent => {
      const entry: BufferedSseEvent = { data, event, id: nextEventSeq++ }
      const tracked = runsById.get(runId)
      if (tracked) {
        tracked.lastEventId = entry.id
        tracked.updatedAt = Date.now()
      }
      const arr = runBuffers.get(runId) ?? []
      arr.push(entry)
      if (arr.length > MAX_BUFFERED_EVENTS_PER_RUN) {
        arr.splice(0, arr.length - MAX_BUFFERED_EVENTS_PER_RUN)
      }
      runBuffers.set(runId, arr)

      const subscribers = runSubscribers.get(runId)
      if (subscribers && subscribers.size > 0) {
        const frame = formatSseFrame(entry)
        for (const queue of subscribers) {
          Queue.offerUnsafe(queue, frame)
        }
      }
      return entry
    }

    const applyBusEventToRun = (
      tracked: TrackedRemoteRun,
      busEvent: { readonly type: string; readonly data?: unknown },
    ): void => {
      const data = asObject(busEvent.data)
      switch (busEvent.type) {
        case "session.inbox.enqueued": {
          // Synchronisation bidirectionnelle TUI → Web : si l'utilisateur envoie
          // un prompt directement depuis son terminal CLI, on prépare un nouveau
          // tour propre et on relaie le message utilisateur vers mAI Web.
          if (tracked.pendingWebPrompts > 0) {
            tracked.pendingWebPrompts -= 1
            return
          }
          const userText = extractInboxUserText(data.item)
          const userMsgId = randomUUID()
          tracked.currentTurnId = randomUUID()
          tracked.turnStartedAt = Date.now()
          tracked.stepCount = 0
          tracked.usage = {}
          tracked.assistantText = ""
          tracked.reasoningText = ""
          tracked.tools.clear()
          tracked.shells.clear()
          tracked.error = null
          tracked.status = "running"
          pushRunEvent(tracked.runId, "turn_started", {
            modelId: tracked.modelId,
            origin: "cli",
            reasoningLevel: tracked.reasoningLevel,
            turnId: tracked.currentTurnId,
            userMessageId: userMsgId,
            userText: userText || undefined,
          })
          if (userText) {
            void syncUserMessageFromCliToWeb(tracked, userMsgId, userText)
          }
          return
        }
        case "session.agent.selected": {
          const agentName = readString(data, "agent").toLowerCase()
          if (agentName === "plan" || agentName === "build" || agentName === "agent") {
            tracked.mode = agentName === "plan" ? "plan" : "agent"
            pushRunEvent(tracked.runId, "mode_changed", {
              mode: tracked.mode,
            })
          }
          return
        }
        case "session.execution.started": {
          tracked.status = "running"
          tracked.error = null
          pushRunEvent(tracked.runId, "run_started", {
            mode: tracked.mode,
            modelId: tracked.modelId,
            reasoningLevel: tracked.reasoningLevel,
            status: "running",
            turnId: tracked.currentTurnId,
          })
          return
        }
        case "session.model.selected": {
          const modelObj = asObject(data.model)
          const modelId = readString(modelObj, "id") || tracked.modelId
          const rawVariant = readString(modelObj, "variant")
          tracked.modelId = modelId
          // Si le variant est retiré côté TUI/CLI, refléter explicitement "none"
          // au lieu de conserver l'ancienne valeur figée.
          tracked.reasoningLevel = normalizeEffortValue(rawVariant) ?? "none"
          pushRunEvent(tracked.runId, "model_changed", {
            modelId: tracked.modelId,
            reasoningLevel: tracked.reasoningLevel,
          })
          return
        }
        case "session.step.started": {
          const modelObj = asObject(data.model)
          const stepModelId = readString(modelObj, "id")
          const stepVariant = readString(modelObj, "variant")
          if (stepModelId) tracked.modelId = stepModelId
          if (stepVariant) {
            tracked.reasoningLevel = normalizeEffortValue(stepVariant) ?? tracked.reasoningLevel
          }
          tracked.stepCount += 1
          tracked.status = "running"
          pushRunEvent(tracked.runId, "step_update", {
            agent: readString(data, "agent") || tracked.mode,
            modelId: tracked.modelId,
            reasoningLevel: tracked.reasoningLevel,
            status: "running",
            stepCount: tracked.stepCount,
            turnId: tracked.currentTurnId,
          })
          return
        }
        case "session.step.ended": {
          const tokensObj = asObject(data.tokens)
          const inputTokens = typeof tokensObj.input === "number" ? tokensObj.input : undefined
          const outputTokens = typeof tokensObj.output === "number" ? tokensObj.output : undefined
          const reasoningTokens = typeof tokensObj.reasoning === "number" ? tokensObj.reasoning : undefined
          if (inputTokens !== undefined) {
            tracked.usage.inputTokens = (tracked.usage.inputTokens ?? 0) + inputTokens
          }
          if (outputTokens !== undefined) {
            tracked.usage.outputTokens = (tracked.usage.outputTokens ?? 0) + outputTokens
          }
          if (reasoningTokens !== undefined) {
            tracked.usage.reasoningTokens = (tracked.usage.reasoningTokens ?? 0) + reasoningTokens
          }
          const total = (tracked.usage.inputTokens ?? 0) + (tracked.usage.outputTokens ?? 0)
          if (total > 0) tracked.usage.totalTokens = total
          pushRunEvent(tracked.runId, "step_update", {
            status: "running",
            stepCount: tracked.stepCount,
            turnId: tracked.currentTurnId,
            usage: tracked.usage,
          })
          return
        }
        case "session.step.failed": {
          const message = extractStructuredErrorMessage(
            data.error,
            "Une étape d'exécution a échoué sur l'appareil local.",
          )
          tracked.error = message
          pushRunEvent(tracked.runId, "step_update", {
            error: message,
            status: "failed",
          })
          return
        }
        case "session.text.delta": {
          const delta = readString(data, "delta") || readString(data, "text")
          if (!delta) return
          tracked.status = "running"
          tracked.assistantText = appendCapped(tracked.assistantText, delta)
          pushRunEvent(tracked.runId, "message_delta", { delta })
          return
        }
        case "session.text.ended": {
          const fullText = readString(data, "text")
          if (fullText && !tracked.assistantText) {
            tracked.assistantText = truncateText(fullText, MAX_STORED_TEXT_CHARS)
            pushRunEvent(tracked.runId, "message_delta", { delta: tracked.assistantText })
          }
          return
        }
        case "session.reasoning.delta": {
          const delta = readString(data, "delta") || readString(data, "text")
          if (!delta) return
          tracked.status = "running"
          tracked.reasoningText = appendCapped(tracked.reasoningText, delta)
          pushRunEvent(tracked.runId, "reasoning_delta", { delta })
          return
        }
        case "session.reasoning.ended": {
          const fullReasoning = readString(data, "text")
          if (fullReasoning && !tracked.reasoningText) {
            tracked.reasoningText = truncateText(fullReasoning, MAX_STORED_TEXT_CHARS)
            pushRunEvent(tracked.runId, "reasoning_delta", { delta: tracked.reasoningText })
          }
          return
        }
        case "session.tool.input.started": {
          const toolCallId = readString(data, "id") || `tool_${Date.now()}`
          const toolName = readString(data, "name") || "outil"
          const existing = tracked.tools.get(toolCallId)
          const entry: RemoteToolState = existing
            ? { ...existing, status: "running", toolName }
            : { startedAt: Date.now(), status: "running", toolCallId, toolName }
          tracked.tools.set(toolCallId, entry)
          pushRunEvent(tracked.runId, "tool_activity", { ...entry })
          return
        }
        case "session.tool.called": {
          const toolCallId = readString(data, "id") || readString(data, "callID") || `tool_${Date.now()}`
          const existing = tracked.tools.get(toolCallId)
          const input = asObject(data.input)
          const toolName = existing?.toolName || readString(data, "tool") || readString(data, "name") || "outil"
          const inputPreview = formatInputPreview(input)
          const entry: RemoteToolState = {
            ...(existing ?? { startedAt: Date.now(), toolCallId }),
            input,
            inputPreview: inputPreview || existing?.inputPreview,
            status: "running",
            toolName,
          }
          tracked.tools.set(toolCallId, entry)
          pushRunEvent(tracked.runId, "tool_activity", { ...entry })
          return
        }
        case "session.tool.progress": {
          const toolCallId = readString(data, "id")
          if (!toolCallId) return
          const existing = tracked.tools.get(toolCallId)
          if (!existing) return
          const metadata = asObject(data.metadata)
          const progressOutput =
            readString(metadata, "output") || readString(metadata, "stdout") || readString(metadata, "message")
          if (progressOutput) {
            existing.output = truncateText(progressOutput)
            pushRunEvent(tracked.runId, "tool_activity", { ...existing })
          }
          return
        }
        case "session.tool.success": {
          const toolCallId = readString(data, "id") || readString(data, "callID") || `tool_${Date.now()}`
          const existing = tracked.tools.get(toolCallId)
          const output = extractToolContentPreview(data.content)
          const entry: RemoteToolState = {
            ...(existing ?? { startedAt: Date.now(), toolCallId, toolName: "outil" }),
            completedAt: Date.now(),
            output: output || existing?.output,
            status: "completed",
          }
          tracked.tools.set(toolCallId, entry)
          pushRunEvent(tracked.runId, "tool_activity", { ...entry })
          return
        }
        case "session.tool.failed": {
          const toolCallId = readString(data, "id") || readString(data, "callID") || `tool_${Date.now()}`
          const existing = tracked.tools.get(toolCallId)
          const error = extractStructuredErrorMessage(data.error, "Échec de l'outil sur l'appareil.")
          const output = extractToolContentPreview(data.content)
          const entry: RemoteToolState = {
            ...(existing ?? { startedAt: Date.now(), toolCallId, toolName: "outil" }),
            completedAt: Date.now(),
            error,
            output: output || existing?.output,
            status: "failed",
          }
          tracked.tools.set(toolCallId, entry)
          pushRunEvent(tracked.runId, "tool_activity", { ...entry })
          return
        }
        case "session.shell.started": {
          const shell = asObject(data.shell)
          const id = readString(shell, "id") || `sh_${Date.now()}`
          const command = readString(shell, "command") || "commande"
          const entry: RemoteShellState = {
            command,
            id,
            startedAt: Date.now(),
            status: "running",
          }
          tracked.shells.set(id, entry)
          pushRunEvent(tracked.runId, "shell_activity", { ...entry })
          return
        }
        case "session.shell.ended": {
          const shell = asObject(data.shell)
          const outputObj = asObject(data.output)
          const id = readString(shell, "id") || `sh_${Date.now()}`
          const existing = tracked.shells.get(id)
          const exitCode = typeof outputObj.exitCode === "number" ? outputObj.exitCode : null
          const rawOutput = readString(outputObj, "output") || readString(outputObj, "stdout")
          const entry: RemoteShellState = {
            command: existing?.command || readString(shell, "command") || "commande",
            completedAt: Date.now(),
            exitCode,
            id,
            output: rawOutput ? truncateText(rawOutput) : existing?.output,
            startedAt: existing?.startedAt ?? Date.now(),
            status: exitCode === 0 || exitCode === null ? "completed" : "failed",
          }
          tracked.shells.set(id, entry)
          pushRunEvent(tracked.runId, "shell_activity", { ...entry })
          return
        }
        case "permission.asked": {
          const id = readString(data, "id")
          if (!id) return
          const resources = Array.isArray(data.resources)
            ? data.resources.filter((r): r is string => typeof r === "string")
            : []
          const approval: RemotePendingApprovalState = {
            effect: readString(data, "message") || "Action soumise à validation",
            id,
            nonNegotiable: isNonNegotiablePermission(data),
            target: resources.join(", ") || "appareil local",
            toolName: readString(data, "action") || "outil",
          }
          tracked.pendingApprovals.set(id, approval)
          pushRunEvent(tracked.runId, "approval_required", { ...approval })
          return
        }
        case "permission.replied": {
          const id = readString(data, "requestID")
          if (id) tracked.pendingApprovals.delete(id)
          pushRunEvent(tracked.runId, "approval_resolved", {
            id,
            reply: readString(data, "reply"),
          })
          return
        }
        case "form.created": {
          const formObj = asObject(data.form)
          const id = readString(formObj, "id")
          if (!id) return
          const fields = Array.isArray(formObj.fields) ? (formObj.fields as FormSchema.Field[]) : []
          const pendingForm: RemotePendingFormState = {
            fields,
            id,
            metadata: asObject(formObj.metadata),
            title: readString(formObj, "title") || "Question de l'agent",
          }
          tracked.pendingForms.set(id, pendingForm)
          pushRunEvent(tracked.runId, "form_required", { ...pendingForm })
          return
        }
        case "form.replied":
        case "form.cancelled": {
          const id = readString(data, "id")
          if (id) tracked.pendingForms.delete(id)
          pushRunEvent(tracked.runId, "form_resolved", {
            id,
            status: busEvent.type === "form.replied" ? "answered" : "cancelled",
          })
          return
        }
        case "session.execution.succeeded":
        case "session.idle": {
          tracked.status = "completed"
          tracked.pendingApprovals.clear()
          tracked.pendingForms.clear()
          pushRunEvent(tracked.runId, "run_completed", {
            assistantText: tracked.assistantText,
            durationMs: Math.max(0, Date.now() - tracked.turnStartedAt),
            reasoningText: tracked.reasoningText,
            status: "completed",
            stepCount: tracked.stepCount,
            turnId: tracked.currentTurnId,
            usage: tracked.usage,
          })
          void syncCompletedTurnToWeb(tracked)
          return
        }
        case "session.execution.interrupted": {
          tracked.status = "stopped"
          tracked.pendingApprovals.clear()
          tracked.pendingForms.clear()
          pushRunEvent(tracked.runId, "run_stopped", { status: "stopped" })
          void syncCompletedTurnToWeb(tracked)
          return
        }
        case "session.execution.failed": {
          const message = extractStructuredErrorMessage(data.error ?? data.message, "Exécution interrompue.")
          tracked.status = "failed"
          tracked.error = message
          tracked.pendingApprovals.clear()
          tracked.pendingForms.clear()
          pushRunEvent(tracked.runId, "run_failed", {
            message,
            status: "failed",
          })
          void syncCompletedTurnToWeb(tracked)
          return
        }
        default:
          return
      }
    }

    // Abonnement global unique au Bus dès le démarrage du routeur :
    // supprime définitivement toute course critique entre le lancement d'un run
    // et l'ouverture du flux SSE côté mAI Web.
    if (Option.isSome(maybeBus)) {
      const unsubscribeBus = yield* maybeBus.value.listen((busEvent) =>
        Effect.sync(() => {
          const sid = extractEventSessionId(busEvent)
          if (!sid) return
          const runId = runIdBySessionId.get(sid as SessionID)
          if (!runId) return
          const tracked = runsById.get(runId)
          if (!tracked) return
          applyBusEventToRun(tracked, busEvent)
        }),
      )
      yield* Effect.addFinalizer(() => unsubscribeBus)
    }

    const verifySignedRequest = Effect.fnUntraced(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest
      if (Option.isSome(maybeDenied)) {
        const deniedReason = yield* maybeDenied.value
        if (deniedReason !== undefined) {
          return {
            ok: false as const,
            response: HttpServerResponse.jsonUnsafe({ ok: false, message: deniedReason }, { status: 403 }),
          }
        }
      }

      const currentVerifier = getVerifier()
      if (!currentVerifier) {
        return {
          ok: false as const,
          response: HttpServerResponse.jsonUnsafe(
            { ok: false, message: "Relais distant non initialisé sur cet appareil (secret absent)." },
            { status: 503 },
          ),
        }
      }

      const rawBody = request.method === "POST" ? yield* request.text.pipe(Effect.catch(() => Effect.succeed(""))) : ""

      const verification = currentVerifier.verify({
        body: rawBody,
        method: request.method,
        nonceHeader: request.headers["x-mai-nonce"],
        path: request.url,
        signatureHeader: request.headers["x-mai-relay-signature"],
        timestampHeader: request.headers["x-mai-timestamp"],
      })

      if (!verification.ok) {
        return {
          ok: false as const,
          response: HttpServerResponse.jsonUnsafe({ ok: false, message: verification.reason }, { status: 401 }),
        }
      }

      return { ok: true as const, rawBody, request }
    })

    const parseJsonSafe = (raw: string): Record<string, unknown> => {
      if (!raw.trim()) return {}
      try {
        return asObject(JSON.parse(raw))
      } catch {
        return {}
      }
    }

    const decodePathSegment = (requestUrl: string, prefix: string, suffix = ""): string => {
      const pathname = new URL(requestUrl, "http://localhost").pathname
      const rest = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : ""
      const trimmed = suffix && rest.endsWith(suffix) ? rest.slice(0, -suffix.length) : rest
      return decodeURIComponent(trimmed.replace(/\/+$/, ""))
    }

    const refreshLiveInteractions = (tracked: TrackedRemoteRun) =>
      Effect.gen(function* () {
        if (Option.isNone(maybeSession) || Option.isNone(maybeInstances)) return
        const info = yield* maybeSession.value
          .get(tracked.sessionID)
          .pipe(Effect.catchCause(() => Effect.succeed(null)))
        if (!info) return

        const livePermissions = yield* Permission.Service.use((permission) =>
          permission.forSession(tracked.sessionID),
        ).pipe(
          maybeInstances.value.provide(info),
          Effect.catchCause(() => Effect.succeed([] as readonly Permission.Request[])),
        )
        tracked.pendingApprovals.clear()
        for (const req of livePermissions) {
          tracked.pendingApprovals.set(req.id, {
            effect: req.message || "Action soumise à validation",
            id: req.id,
            nonNegotiable: isNonNegotiablePermission(req as unknown as Record<string, unknown>),
            target: req.resources.join(", ") || "appareil local",
            toolName: req.action || "outil",
          })
        }

        const liveForms = yield* Form.Service.use((form) => form.list({ sessionID: tracked.sessionID })).pipe(
          maybeInstances.value.provide(info),
          Effect.catchCause(() => Effect.succeed([] as readonly Form.Info[])),
        )
        tracked.pendingForms.clear()
        for (const formItem of liveForms) {
          tracked.pendingForms.set(formItem.id, {
            fields: formItem.fields,
            id: formItem.id,
            metadata: formItem.metadata,
            title: formItem.title,
          })
        }
      })

    // 1. POST /api/remote/runs — Démarre un run Agent ou Plan sur l'appareil local
    yield* router.add(
      "POST",
      "/api/remote/runs",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const body = parseJsonSafe(verified.rawBody)
        const chatId = readString(body, "chatId").trim()
        const directory = readString(body, "directory").trim()
        const commandObj = asObject(body.command)
        const commandName = readString(commandObj, "name").trim()
        const commandText = readString(commandObj, "text").trim()
        const rawPrompt = readString(body, "prompt").trim()
        const prompt = rawPrompt || (commandName ? `/${commandName}${commandText ? ` ${commandText}` : ""}` : "")
        const mode = readString(body, "mode") === "plan" ? "plan" : "agent"
        const modelId = readString(body, "modelId").trim() || undefined
        const reasoningLevel = readString(body, "reasoningLevel").trim() || undefined

        if (!chatId || !directory || !prompt) {
          return HttpServerResponse.jsonUnsafe(
            { ok: false, message: "Paramètres chatId, directory et prompt ou commande requis." },
            { status: 400 },
          )
        }

        const approvedRoots = yield* Effect.tryPromise(() => relayConfig.getApprovedRoots()).pipe(
          Effect.catch(() => Effect.succeed([] as readonly string[])),
        )
        const confinement = assertLocalPathConfined({
          approvedRoots,
          isRemote: true,
          targetPath: directory,
        })
        if (!confinement.ok) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: confinement.reason }, { status: 403 })
        }

        if (Option.isNone(maybeSession)) {
          return HttpServerResponse.jsonUnsafe(
            { ok: false, message: "Moteur de session indisponible sur cet appareil." },
            { status: 503 },
          )
        }

        const sessionService = maybeSession.value
        const runId = randomUUID()
        const initialTurnId = randomUUID()
        const admission = coordinator.admitRun({
          chatId,
          directory: confinement.canonicalPath,
          mode,
          runId,
        })
        const modelRef = buildModelRef(modelId, reasoningLevel)
        const normalizedReasoning = normalizeEffortValue(reasoningLevel)

        let sessionID = sessionByChatId.get(chatId)
        if (!sessionID) {
          const created = yield* sessionService
            .create({
              agent: Agent.ID.make(mode === "plan" ? "plan" : "build"),
              location: { directory: AbsolutePath.make(confinement.canonicalPath) },
              ...(modelRef ? { model: modelRef } : {}),
              title: prompt.slice(0, 80),
            })
            .pipe(Effect.catchCause(() => Effect.succeed(null)))
          if (!created) {
            coordinator.finishRun(runId)
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Impossible de créer la session locale sur cet appareil." },
              { status: 500 },
            )
          }
          sessionID = created.id
          sessionByChatId.set(chatId, sessionID)
        } else if (modelRef) {
          yield* sessionService.switchModel({ model: modelRef, sessionID }).pipe(Effect.catchCause(() => Effect.void))
        }

        const nowMs = Date.now()
        const tracked: TrackedRemoteRun = {
          assistantText: "",
          chatId,
          createdAt: nowMs,
          currentTurnId: initialTurnId,
          directory: confinement.canonicalPath,
          error: null,
          lastEventId: 0,
          mode,
          modelId: modelRef?.id ?? null,
          pendingApprovals: new Map(),
          pendingForms: new Map(),
          pendingWebPrompts: 1,
          reasoningLevel: modelRef?.variant ?? normalizedReasoning ?? null,
          reasoningText: "",
          runId,
          sessionID,
          shells: new Map(),
          status: admission.started ? "running" : "queued",
          stepCount: 0,
          syncedMessageIds: new Set(),
          tools: new Map(),
          turnStartedAt: nowMs,
          updatedAt: nowMs,
          usage: {},
        }
        runsById.set(runId, tracked)
        latestRunIdByChatId.set(chatId, runId)
        runIdBySessionId.set(sessionID, runId)
        coordinator.beginCheckpoint(chatId, runId, confinement.canonicalPath)
        pushRunEvent(runId, "run_started", {
          chatId,
          directory: confinement.canonicalPath,
          mode,
          modelId: tracked.modelId,
          queuedPosition: admission.queuedPosition,
          reasoningLevel: tracked.reasoningLevel,
          runId,
          status: tracked.status,
          turnId: initialTurnId,
        })

        // Lancement asynchrone du prompt ou de la commande sur la session locale
        const activeSessionId = sessionID
        const runEffect = Effect.gen(function* () {
          if (commandName) {
            yield* sessionService.command({
              command: commandName,
              sessionID: activeSessionId,
              text: commandText,
            })
          } else {
            yield* sessionService.prompt({
              sessionID: activeSessionId,
              text: prompt,
            })
          }
        })

        yield* Effect.forkDetach(
          runEffect.pipe(
            Effect.catchCause((cause) =>
              Effect.sync(() => {
                const message = extractStructuredErrorMessage(
                  Cause.squash(cause),
                  "Impossible d'exécuter la demande sur l'appareil local.",
                )
                tracked.status = "failed"
                tracked.error = message
                pushRunEvent(runId, "run_failed", {
                  message,
                  status: "failed",
                })
              }),
            ),
            Effect.ensuring(
              Effect.sync(() => {
                coordinator.finalizeCheckpointAfterRun(chatId)
                coordinator.finishRun(runId)
              }),
            ),
          ),
          { startImmediately: true },
        )

        return HttpServerResponse.jsonUnsafe(
          {
            modelId: tracked.modelId,
            ok: true,
            parallelSameFolderWarning: admission.parallelSameFolderWarning,
            queuedPosition: admission.queuedPosition,
            reasoningLevel: tracked.reasoningLevel,
            runId,
          },
          { status: 201 },
        )
      }),
    )

    // 2. GET /api/remote/runs/:runId/state — Instantané d'état complet du run
    yield* router.add(
      "GET",
      "/api/remote/runs/:runId/state",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const runId = decodePathSegment(verified.request.url, "/api/remote/runs/", "/state")
        const tracked = runsById.get(runId)
        if (!tracked) {
          return HttpServerResponse.jsonUnsafe(
            { ok: false, message: "Run distant introuvable sur cet appareil." },
            { status: 404 },
          )
        }
        yield* refreshLiveInteractions(tracked)
        return HttpServerResponse.jsonUnsafe({ ok: true, run: buildRunSnapshot(tracked) })
      }),
    )

    // 3. GET /api/remote/chats/:chatId/active — Dernier run actif ou récent d'une conversation
    yield* router.add(
      "GET",
      "/api/remote/chats/:chatId/active",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const chatId = decodePathSegment(verified.request.url, "/api/remote/chats/", "/active")
        const runId = latestRunIdByChatId.get(chatId)
        const tracked = runId ? runsById.get(runId) : undefined
        if (!tracked) {
          return HttpServerResponse.jsonUnsafe({ ok: true, run: null })
        }
        yield* refreshLiveInteractions(tracked)
        return HttpServerResponse.jsonUnsafe({ ok: true, run: buildRunSnapshot(tracked) })
      }),
    )

    // 4. GET /api/remote/commands — Liste des commandes slash disponibles pour le dossier
    yield* router.add(
      "GET",
      "/api/remote/commands",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const url = new URL(verified.request.url, "http://localhost")
        const directory = url.searchParams.get("directory")?.trim() ?? ""
        if (!directory) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: "Paramètre directory requis." }, { status: 400 })
        }

        const approvedRoots = yield* Effect.tryPromise(() => relayConfig.getApprovedRoots()).pipe(
          Effect.catch(() => Effect.succeed([] as readonly string[])),
        )
        const confinement = assertLocalPathConfined({
          approvedRoots,
          isRemote: true,
          targetPath: directory,
        })
        if (!confinement.ok) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: confinement.reason }, { status: 403 })
        }
        if (Option.isNone(maybeLocations)) {
          return HttpServerResponse.jsonUnsafe({ commands: [], ok: true })
        }

        const commands = yield* Command.Service.use((cmd) => cmd.list()).pipe(
          Effect.provide(
            maybeLocations.value.get(Location.Ref.make({ directory: AbsolutePath.make(confinement.canonicalPath) })),
          ),
          Effect.catchCause(() => Effect.succeed([] as Command.Info[])),
        )

        return HttpServerResponse.jsonUnsafe({
          commands: commands.map((cmd) => ({
            description: cmd.description ?? "",
            name: cmd.name,
          })),
          ok: true,
        })
      }),
    )

    // 5. POST /api/remote/runs/:runId/action — Messages, commandes, modèle, approbations, formulaires, arrêt, annulation
    yield* router.add(
      "POST",
      "/api/remote/runs/:runId/action",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const runId = decodePathSegment(verified.request.url, "/api/remote/runs/", "/action")
        const body = parseJsonSafe(verified.rawBody)
        const chatId = readString(body, "chatId").trim()
        const action = asObject(body.action)
        const actionType = readString(action, "type")
        const tracked = runsById.get(runId)

        if (!tracked && actionType !== "revert_last_run") {
          return HttpServerResponse.jsonUnsafe(
            { ok: false, message: "Run distant introuvable sur cet appareil." },
            { status: 404 },
          )
        }

        if (actionType === "revert_last_run") {
          const targetChatId = tracked?.chatId || chatId
          const reverted = coordinator.revertLastRun(targetChatId, {
            forceOnConflict: action.forceOnConflict === true,
          })
          if (!reverted.ok) {
            return HttpServerResponse.jsonUnsafe(
              {
                code: reverted.code,
                conflictFiles: reverted.conflictFiles,
                message: reverted.message,
                ok: false,
              },
              { status: 409 },
            )
          }
          return HttpServerResponse.jsonUnsafe({
            message:
              reverted.revertedFiles.length > 0
                ? `${reverted.revertedFiles.length} fichier(s) restauré(s) depuis le checkpoint.`
                : "Aucun fichier modifié à restaurer.",
            ok: true,
            revertedFiles: reverted.revertedFiles,
          })
        }

        if (!tracked || Option.isNone(maybeSession)) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: "Session locale indisponible." }, { status: 503 })
        }

        const sessionService = maybeSession.value

        if (actionType === "stop") {
          yield* sessionService.interrupt(tracked.sessionID).pipe(Effect.catchCause(() => Effect.void))
          coordinator.finishRun(runId)
          tracked.status = "stopped"
          tracked.pendingApprovals.clear()
          tracked.pendingForms.clear()
          pushRunEvent(runId, "run_stopped", { status: "stopped" })
          return HttpServerResponse.jsonUnsafe({
            message: "Arrêt demandé sur l'appareil.",
            ok: true,
          })
        }

        if (actionType === "switch_model") {
          const modelId = readString(action, "modelId").trim()
          const reasoningLevel = readString(action, "reasoningLevel").trim() || undefined
          const normalizedReasoning = normalizeEffortValue(reasoningLevel)
          const modelRef = buildModelRef(modelId, normalizedReasoning ?? undefined)
          if (!modelRef) {
            return HttpServerResponse.jsonUnsafe({ ok: false, message: "Modèle invalide." }, { status: 400 })
          }
          yield* sessionService
            .switchModel({ model: modelRef, sessionID: tracked.sessionID })
            .pipe(Effect.catchCause(() => Effect.void))
          tracked.modelId = modelRef.id
          if (normalizedReasoning !== null) {
            tracked.reasoningLevel = normalizedReasoning
          }
          pushRunEvent(runId, "model_changed", {
            modelId: tracked.modelId,
            reasoningLevel: tracked.reasoningLevel,
          })
          return HttpServerResponse.jsonUnsafe({
            message: "Modèle et réflexion mis à jour sur l'appareil.",
            modelId: tracked.modelId,
            ok: true,
            reasoningLevel: tracked.reasoningLevel,
          })
        }

        if (actionType === "switch_mode") {
          const requestedMode = readString(action, "mode") === "plan" ? "plan" : "agent"
          yield* sessionService
            .switchAgent({
              agent: Agent.ID.make(requestedMode === "plan" ? "plan" : "build"),
              sessionID: tracked.sessionID,
            })
            .pipe(Effect.catchCause(() => Effect.void))
          tracked.mode = requestedMode
          pushRunEvent(runId, "mode_changed", { mode: tracked.mode })
          return HttpServerResponse.jsonUnsafe({
            message:
              requestedMode === "plan"
                ? "Mode Plan (lecture seule) activé sur l'appareil."
                : "Mode Agent activé sur l'appareil.",
            mode: tracked.mode,
            ok: true,
          })
        }

        if (actionType === "message" || actionType === "command") {
          const modelId = readString(action, "modelId").trim() || undefined
          const reasoningLevel = readString(action, "reasoningLevel").trim() || undefined
          const normalizedReasoning = normalizeEffortValue(reasoningLevel)
          const modelRef = buildModelRef(modelId, normalizedReasoning ?? undefined)
          if (modelRef) {
            yield* sessionService
              .switchModel({ model: modelRef, sessionID: tracked.sessionID })
              .pipe(Effect.catchCause(() => Effect.void))
            tracked.modelId = modelRef.id
            if (normalizedReasoning !== null) {
              tracked.reasoningLevel = normalizedReasoning
            }
          }

          if (actionType === "message") {
            const text = readString(action, "text").trim()
            if (!text) {
              return HttpServerResponse.jsonUnsafe({ ok: false, message: "Message vide." }, { status: 400 })
            }
            const nextTurnId = randomUUID()
            tracked.currentTurnId = nextTurnId
            tracked.turnStartedAt = Date.now()
            tracked.stepCount = 0
            tracked.usage = {}
            tracked.status = "running"
            tracked.error = null
            tracked.assistantText = ""
            tracked.reasoningText = ""
            tracked.tools.clear()
            tracked.shells.clear()
            tracked.pendingWebPrompts += 1
            pushRunEvent(runId, "turn_started", {
              modelId: tracked.modelId,
              origin: "web",
              reasoningLevel: tracked.reasoningLevel,
              turnId: nextTurnId,
            })
            pushRunEvent(runId, "run_started", {
              mode: tracked.mode,
              modelId: tracked.modelId,
              reasoningLevel: tracked.reasoningLevel,
              status: "running",
              turnId: nextTurnId,
            })
            yield* Effect.forkDetach(
              sessionService.prompt({ sessionID: tracked.sessionID, text }).pipe(
                Effect.catchCause((cause) =>
                  Effect.sync(() => {
                    const message = extractStructuredErrorMessage(
                      Cause.squash(cause),
                      "Impossible d'envoyer le message sur l'appareil local.",
                    )
                    tracked.status = "failed"
                    tracked.error = message
                    pushRunEvent(runId, "run_failed", { message, status: "failed", turnId: nextTurnId })
                  }),
                ),
              ),
              { startImmediately: true },
            )
            return HttpServerResponse.jsonUnsafe({
              message: "Message transmis à l'appareil.",
              modelId: tracked.modelId,
              ok: true,
              reasoningLevel: tracked.reasoningLevel,
              turnId: nextTurnId,
            })
          }

          const commandName = readString(action, "name").trim()
          const commandText = readString(action, "text").trim()
          if (!commandName) {
            return HttpServerResponse.jsonUnsafe({ ok: false, message: "Nom de commande requis." }, { status: 400 })
          }
          const nextTurnId = randomUUID()
          tracked.currentTurnId = nextTurnId
          tracked.turnStartedAt = Date.now()
          tracked.stepCount = 0
          tracked.usage = {}
          tracked.status = "running"
          tracked.error = null
          tracked.assistantText = ""
          tracked.reasoningText = ""
          tracked.tools.clear()
          tracked.shells.clear()
          tracked.pendingWebPrompts += 1
          pushRunEvent(runId, "turn_started", {
            modelId: tracked.modelId,
            origin: "web",
            reasoningLevel: tracked.reasoningLevel,
            turnId: nextTurnId,
          })
          pushRunEvent(runId, "run_started", {
            mode: tracked.mode,
            modelId: tracked.modelId,
            reasoningLevel: tracked.reasoningLevel,
            status: "running",
            turnId: nextTurnId,
          })
          yield* Effect.forkDetach(
            sessionService
              .command({
                command: commandName,
                sessionID: tracked.sessionID,
                text: commandText,
              })
              .pipe(
                Effect.catchCause((cause) =>
                  Effect.sync(() => {
                    const message = extractStructuredErrorMessage(
                      Cause.squash(cause),
                      `Impossible d'exécuter la commande /${commandName} sur l'appareil.`,
                    )
                    tracked.status = "failed"
                    tracked.error = message
                    pushRunEvent(runId, "run_failed", { message, status: "failed", turnId: nextTurnId })
                  }),
                ),
              ),
            { startImmediately: true },
          )
          return HttpServerResponse.jsonUnsafe({
            message: `Commande /${commandName} transmise à l'appareil.`,
            modelId: tracked.modelId,
            ok: true,
            reasoningLevel: tracked.reasoningLevel,
            turnId: nextTurnId,
          })
        }

        if (actionType === "approve" || actionType === "deny") {
          const approvalId = readString(action, "approvalId").trim()
          if (!approvalId) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Identifiant d'approbation manquant." },
              { status: 400 },
            )
          }
          if (Option.isNone(maybeInstances)) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Gestionnaire de permissions indisponible." },
              { status: 503 },
            )
          }
          const info = yield* sessionService.get(tracked.sessionID).pipe(Effect.catchCause(() => Effect.succeed(null)))
          if (!info) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Session introuvable sur cet appareil." },
              { status: 404 },
            )
          }
          const replyDecision: PermissionSchema.Reply =
            actionType === "deny" ? "reject" : readString(action, "scope") === "session_tool_type" ? "always" : "once"
          const reason = readString(action, "reason").trim() || undefined
          const replied = yield* Permission.Service.use((permission) =>
            permission.reply({
              message: reason,
              reply: replyDecision,
              requestID: PermissionSchema.ID.make(approvalId),
            }),
          ).pipe(
            maybeInstances.value.provide(info),
            Effect.as(true),
            Effect.catchCause(() => Effect.succeed(false)),
          )
          if (!replied) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Demande d'approbation introuvable ou déjà traitée." },
              { status: 404 },
            )
          }
          tracked.pendingApprovals.delete(approvalId)
          if (actionType === "approve" && readString(action, "scope") === "session_tool_type") {
            coordinator.grantSessionToolApproval(tracked.chatId, approvalId)
          }
          return HttpServerResponse.jsonUnsafe({
            message: actionType === "approve" ? "Approbation transmise." : "Refus transmis.",
            ok: true,
          })
        }

        if (actionType === "form_reply" || actionType === "form_cancel") {
          const formId = readString(action, "formId").trim()
          if (!formId) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Identifiant de formulaire manquant." },
              { status: 400 },
            )
          }
          if (Option.isNone(maybeInstances)) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Gestionnaire de formulaires indisponible." },
              { status: 503 },
            )
          }
          const info = yield* sessionService.get(tracked.sessionID).pipe(Effect.catchCause(() => Effect.succeed(null)))
          if (!info) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Session introuvable sur cet appareil." },
              { status: 404 },
            )
          }
          const handled =
            actionType === "form_reply"
              ? yield* Form.Service.use((form) =>
                  form.reply({
                    answer: sanitizeFormAnswer(action.answer),
                    id: FormSchema.ID.make(formId),
                  }),
                ).pipe(
                  maybeInstances.value.provide(info),
                  Effect.as(true),
                  Effect.catchCause(() => Effect.succeed(false)),
                )
              : yield* Form.Service.use((form) =>
                  form.cancel(FormSchema.ID.make(formId), {
                    message: readString(action, "message").trim() || "Annulé depuis mAI Web",
                  }),
                ).pipe(
                  maybeInstances.value.provide(info),
                  Effect.as(true),
                  Effect.catchCause(() => Effect.succeed(false)),
                )

          if (!handled) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Question introuvable ou déjà traitée." },
              { status: 404 },
            )
          }
          tracked.pendingForms.delete(formId)
          return HttpServerResponse.jsonUnsafe({
            message: actionType === "form_reply" ? "Réponse transmise à l'appareil." : "Question annulée.",
            ok: true,
          })
        }

        return HttpServerResponse.jsonUnsafe({ ok: false, message: "Action distante non reconnue." }, { status: 400 })
      }),
    )

    // 6. GET /api/remote/runs/:runId/stream — Flux SSE en direct avec instantané et reprise Last-Event-ID
    yield* router.add(
      "GET",
      "/api/remote/runs/:runId/stream",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const runId = decodePathSegment(verified.request.url, "/api/remote/runs/", "/stream")
        const tracked = runsById.get(runId)
        if (!tracked) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: "Run distant introuvable." }, { status: 404 })
        }

        yield* refreshLiveInteractions(tracked)

        const reqUrl = new URL(verified.request.url, "http://localhost")
        const rawLastIdStr = verified.request.headers["last-event-id"] ?? reqUrl.searchParams.get("lastEventId") ?? "0"
        const rawLastId = Number.parseInt(rawLastIdStr, 10)
        const lastEventId = Number.isFinite(rawLastId) && rawLastId > 0 ? rawLastId : 0
        const requestedEpoch = reqUrl.searchParams.get("epoch")?.trim() || null

        const buffer = runBuffers.get(runId) ?? []
        const oldestBufferedId = buffer[0]?.id ?? 0
        const epochMismatch = requestedEpoch !== null && requestedEpoch !== SERVER_STREAM_EPOCH
        const lastIdAheadOfServer = lastEventId > tracked.lastEventId
        const needsSnapshot =
          lastEventId === 0 ||
          epochMismatch ||
          lastIdAheadOfServer ||
          (oldestBufferedId > 0 && lastEventId < oldestBufferedId - 1)
        const backlog = needsSnapshot ? [] : buffer.filter((entry) => entry.id > lastEventId)

        const queue = yield* Effect.acquireRelease(
          Queue.dropping<string>(2048).pipe(
            Effect.tap((q) =>
              Effect.sync(() => {
                const set = runSubscribers.get(runId) ?? new Set<Queue.Queue<string>>()
                set.add(q)
                runSubscribers.set(runId, set)
              }),
            ),
          ),
          (q) =>
            Effect.sync(() => {
              const set = runSubscribers.get(runId)
              set?.delete(q)
              if (set && set.size === 0) runSubscribers.delete(runId)
            }).pipe(Effect.andThen(Queue.shutdown(q))),
        )

        if (needsSnapshot) {
          Queue.offerUnsafe(
            queue,
            formatSseFrame({
              data: buildRunSnapshot(tracked),
              event: "state_snapshot",
              id: tracked.lastEventId,
            }),
          )
        } else {
          for (const item of backlog) {
            Queue.offerUnsafe(queue, formatSseFrame(item))
          }
        }

        const heartbeat = Stream.tick("15 seconds").pipe(Stream.map(() => ": heartbeat\n\n"))
        const output = Stream.fromQueue(queue).pipe(
          Stream.merge(heartbeat, { haltStrategy: "left" }),
          Stream.encodeText,
        )

        return HttpServerResponse.stream(output, {
          contentType: "text/event-stream; charset=utf-8",
          headers: {
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
          },
        })
      }),
    )

    // 7. GET /api/remote/files/list — Liste lecture seule confinée aux racines approuvées
    yield* router.add(
      "GET",
      "/api/remote/files/list",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const url = new URL(verified.request.url, "http://localhost")
        const directory = url.searchParams.get("directory")?.trim() ?? ""
        const maxEntries = Number(url.searchParams.get("maxEntries") ?? LOCAL_EXPLORER_MAX_ENTRIES)
        if (!directory) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: "Paramètre directory requis." }, { status: 400 })
        }

        const approvedRoots = yield* Effect.tryPromise(() => relayConfig.getApprovedRoots()).pipe(
          Effect.catch(() => Effect.succeed([] as readonly string[])),
        )
        const result = listConfinedDirectory({
          approvedRoots,
          directory,
          maxEntries: Number.isFinite(maxEntries) ? maxEntries : LOCAL_EXPLORER_MAX_ENTRIES,
        })
        if (!result.ok) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: result.reason }, { status: 403 })
        }
        return HttpServerResponse.jsonUnsafe(result)
      }),
    )

    // 8. GET /api/remote/files/read — Lecture confinée d'un fichier non sensible
    yield* router.add(
      "GET",
      "/api/remote/files/read",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const url = new URL(verified.request.url, "http://localhost")
        const directory = url.searchParams.get("directory")?.trim() ?? ""
        const relativeFile = url.searchParams.get("file")?.trim() ?? ""
        const maxBytes = Number(url.searchParams.get("maxBytes") ?? LOCAL_EXPLORER_MAX_FILE_BYTES)
        if (!directory || !relativeFile) {
          return HttpServerResponse.jsonUnsafe(
            { ok: false, message: "Paramètres directory et file requis." },
            { status: 400 },
          )
        }

        const approvedRoots = yield* Effect.tryPromise(() => relayConfig.getApprovedRoots()).pipe(
          Effect.catch(() => Effect.succeed([] as readonly string[])),
        )
        const result = readConfinedFile({
          approvedRoots,
          directory,
          maxBytes: Number.isFinite(maxBytes) ? maxBytes : LOCAL_EXPLORER_MAX_FILE_BYTES,
          relativeFile,
        })
        if (!result.ok) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: result.reason }, { status: 403 })
        }
        return HttpServerResponse.jsonUnsafe(result)
      }),
    )

    // 9. GET /api/remote/files/env-names — Noms de variables uniquement pour .env
    yield* router.add(
      "GET",
      "/api/remote/files/env-names",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const url = new URL(verified.request.url, "http://localhost")
        const directory = url.searchParams.get("directory")?.trim() ?? ""
        const relativeFile = url.searchParams.get("file")?.trim() ?? ""
        if (!directory || !relativeFile) {
          return HttpServerResponse.jsonUnsafe(
            { ok: false, message: "Paramètres directory et file requis." },
            { status: 400 },
          )
        }

        const approvedRoots = yield* Effect.tryPromise(() => relayConfig.getApprovedRoots()).pipe(
          Effect.catch(() => Effect.succeed([] as readonly string[])),
        )
        const result = readConfinedFile({
          approvedRoots,
          directory,
          relativeFile,
        })
        if (!result.ok) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: result.reason }, { status: 403 })
        }
        return HttpServerResponse.jsonUnsafe({
          envProtected: true,
          ok: true,
          variableNames: result.variableNames ?? [],
        })
      }),
    )

    // 10. GET /api/remote/directories/list — Parcours des noms de sous-dossiers non sensibles
    yield* router.add(
      "GET",
      "/api/remote/directories/list",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const url = new URL(verified.request.url, "http://localhost")
        const base = url.searchParams.get("base")?.trim() || undefined
        const query = url.searchParams.get("q")?.trim() || undefined
        const listed = listSafeLocalDirectories({ base, query })
        if (!listed.ok) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: listed.reason }, { status: 403 })
        }
        return HttpServerResponse.jsonUnsafe({
          ...listed,
          base: canonicalizePath(listed.base),
        })
      }),
    )

    // 11. GET /api/remote/health — Diagnostics temps réel de l'appareil et du tunnel
    yield* router.add(
      "GET",
      "/api/remote/health",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        let activeRunCount = 0
        for (const r of runsById.values()) {
          if (r.status === "running" || r.status === "queued") activeRunCount += 1
        }
        return HttpServerResponse.jsonUnsafe({
          activeRunCount,
          activeSessionCount: sessionByChatId.size,
          arch: process.arch,
          hostname: os.hostname(),
          ok: true,
          platform: process.platform,
          protocolVersion: 1,
          streamEpoch: SERVER_STREAM_EPOCH,
          uptimeSeconds: Math.max(0, Math.floor((Date.now() - SERVER_STARTED_AT) / 1000)),
        })
      }),
    )

    // 12. GET /api/remote/git/diff — Diff Git lecture seule confiné aux racines approuvées
    yield* router.add(
      "GET",
      "/api/remote/git/diff",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const url = new URL(verified.request.url, "http://localhost")
        const directory = url.searchParams.get("directory")?.trim() ?? ""
        const maxBytes = Number(url.searchParams.get("maxBytes") ?? LOCAL_GIT_DIFF_MAX_BYTES)
        if (!directory) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: "Paramètre directory requis." }, { status: 400 })
        }

        const approvedRoots = yield* Effect.tryPromise(() => relayConfig.getApprovedRoots()).pipe(
          Effect.catch(() => Effect.succeed([] as readonly string[])),
        )
        const result = readConfinedGitDiff({
          approvedRoots,
          directory,
          maxBytes: Number.isFinite(maxBytes) ? maxBytes : LOCAL_GIT_DIFF_MAX_BYTES,
        })
        if (!result.ok) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: result.reason }, { status: 403 })
        }
        return HttpServerResponse.jsonUnsafe(result)
      }),
    )
  }),
)
