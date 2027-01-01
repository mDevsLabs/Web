import { randomUUID } from "node:crypto"
import type { Form as FormSchema } from "@mdevs/mai-schema/form"
import type { LocalRemoteRunCoordinator } from "../remote-runner"
import {
  appendCapped,
  asObject,
  extractInboxUserText,
  extractStructuredErrorMessage,
  extractToolContentPreview,
  extractToolTargetFilePath,
  formatInputPreview,
  isFileMutatingToolName,
  isNonNegotiablePermission,
  normalizeEffortValue,
  readString,
  syncCompletedTurnToWeb,
  syncUserMessageFromCliToWeb,
  truncateText,
} from "./helpers"
import {
  type BufferedSseEvent,
  MAX_STORED_TEXT_CHARS,
  type RemotePendingApprovalState,
  type RemotePendingFormState,
  type RemoteShellState,
  type RemoteToolState,
  type TrackedRemoteRun,
} from "./types"

export function applyBusEventToRun({
  busEvent,
  coordinator,
  pushRunEvent,
  tracked,
}: {
  busEvent: { readonly type: string; readonly data?: unknown }
  coordinator: LocalRemoteRunCoordinator
  pushRunEvent: (runId: string, event: string, data: Record<string, unknown>) => BufferedSseEvent
  tracked: TrackedRemoteRun
}): void {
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
      // Quand aucun variant n'est actif (modèle sans paliers ou automatique),
      // refléter `null` plutôt que de forcer artificiellement "none".
      tracked.reasoningLevel = normalizeEffortValue(rawVariant)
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
      const message = extractStructuredErrorMessage(data.error, "Une étape d'exécution a échoué sur l'appareil local.")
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
      if (isFileMutatingToolName(toolName)) {
        const targetFile = extractToolTargetFilePath(input, tracked.directory)
        if (targetFile) {
          coordinator.captureBeforeEdit(tracked.chatId, targetFile)
          coordinator.recordFileTouch(tracked.runId, targetFile)
        }
      }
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
    case "session.execution.succeeded": {
      tracked.status = "completed"
      tracked.pendingApprovals.clear()
      tracked.pendingForms.clear()
      coordinator.finalizeCheckpointAfterRun(tracked.chatId)
      coordinator.finishRun(tracked.runId)
      pushRunEvent(tracked.runId, "run_completed", {
        assistantText: tracked.assistantText,
        durationMs: Math.max(0, Date.now() - tracked.turnStartedAt),
        hasCheckpoint: coordinator.hasRevertibleCheckpoint(tracked.chatId),
        reasoningText: tracked.reasoningText,
        status: "completed",
        stepCount: tracked.stepCount,
        turnId: tracked.currentTurnId,
        usage: tracked.usage,
      })
      void syncCompletedTurnToWeb(tracked)
      return
    }
    case "session.idle": {
      // Ne jamais écraser un statut déjà terminal (`completed`, `failed`,
      // `stopped`) ni émettre un second `run_completed` en doublon.
      if (tracked.status === "completed" || tracked.status === "failed" || tracked.status === "stopped") {
        return
      }
      tracked.status = "completed"
      tracked.pendingApprovals.clear()
      tracked.pendingForms.clear()
      coordinator.finalizeCheckpointAfterRun(tracked.chatId)
      coordinator.finishRun(tracked.runId)
      pushRunEvent(tracked.runId, "run_completed", {
        assistantText: tracked.assistantText,
        durationMs: Math.max(0, Date.now() - tracked.turnStartedAt),
        hasCheckpoint: coordinator.hasRevertibleCheckpoint(tracked.chatId),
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
      coordinator.finalizeCheckpointAfterRun(tracked.chatId)
      coordinator.finishRun(tracked.runId)
      pushRunEvent(tracked.runId, "run_stopped", {
        hasCheckpoint: coordinator.hasRevertibleCheckpoint(tracked.chatId),
        status: "stopped",
      })
      void syncCompletedTurnToWeb(tracked)
      return
    }
    case "session.execution.failed": {
      const message = extractStructuredErrorMessage(data.error ?? data.message, "Exécution interrompue.")
      tracked.status = "failed"
      tracked.error = message
      tracked.pendingApprovals.clear()
      tracked.pendingForms.clear()
      coordinator.finalizeCheckpointAfterRun(tracked.chatId)
      coordinator.finishRun(tracked.runId)
      pushRunEvent(tracked.runId, "run_failed", {
        hasCheckpoint: coordinator.hasRevertibleCheckpoint(tracked.chatId),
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
