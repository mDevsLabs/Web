import { randomUUID } from "node:crypto"
import {
  MaiAuthClient,
  fetchLocalDeviceApprovedRoots,
  getMaiCodeApiBase,
  readSessionTokenFromHandoff,
  readStoredLocalDeviceState,
} from "@mdevs/mai-auth"
import type { Form as FormSchema } from "@mdevs/mai-schema/form"
import type { SessionID } from "@mdevs/mai-schema/session-id"
import { Context } from "effect"

export interface RemoteRelayConfig {
  readonly getRelaySecret: () => string | null
  readonly getApprovedRoots: () => Promise<readonly string[]>
}

export function readActiveToken(): string | undefined {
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

export interface TrackedRemoteRun {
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

export interface BufferedSseEvent {
  readonly id: number
  readonly event: string
  readonly data: Record<string, unknown>
}

export const MAX_BUFFERED_EVENTS_PER_RUN = 1_000
export const MAX_PREVIEW_CHARS = 8_000
export const MAX_STORED_TEXT_CHARS = 120_000
export const REASONING_EFFORT_ORDER = ["max", "xhigh", "high", "medium", "low", "minimal", "none"] as const
export const VALID_REASONING_EFFORTS = new Set<string>(REASONING_EFFORT_ORDER)
export const SERVER_STREAM_EPOCH = randomUUID()
export const SERVER_STARTED_AT = Date.now()
