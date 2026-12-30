import { randomUUID } from "node:crypto"
import { Form } from "@mdevs/mai-core/form"
import type { Instance } from "@mdevs/mai-core/instance/service"
import { Permission } from "@mdevs/mai-core/permission"
import type { Session } from "@mdevs/mai-core/session"
import { Agent } from "@mdevs/mai-schema/agent"
import { Form as FormSchema } from "@mdevs/mai-schema/form"
import type { Model as ModelSchema } from "@mdevs/mai-schema/model"
import { Permission as PermissionSchema } from "@mdevs/mai-schema/permission"
import { Cause, Effect, Option } from "effect"
import { type HttpRouter, type HttpServerRequest, HttpServerResponse } from "effect/http"
import type { LocalRemoteRunCoordinator } from "../remote-runner"
import {
  asObject,
  decodePathSegment,
  extractStructuredErrorMessage,
  parseJsonSafe,
  readString,
  sanitizeFormAnswer,
} from "./helpers"
import type { BufferedSseEvent, TrackedRemoteRun } from "./types"

type VerifyResult =
  | { readonly ok: false; readonly response: HttpServerResponse.HttpServerResponse }
  | { readonly ok: true; readonly rawBody: string; readonly request: HttpServerRequest.HttpServerRequest }

export interface RemoteActionRouteDeps {
  readonly router: HttpRouter.HttpRouter
  readonly verifySignedRequest: () => Effect.Effect<VerifyResult, never, HttpServerRequest.HttpServerRequest>
  readonly coordinator: LocalRemoteRunCoordinator
  readonly runsById: Map<string, TrackedRemoteRun>
  readonly maybeSession: Option.Option<Session.Interface>
  readonly maybeInstances: Option.Option<Instance.Interface>
  readonly pushRunEvent: (runId: string, event: string, data: Record<string, unknown>) => BufferedSseEvent
  readonly resolveSafeModelRef: (
    directory: string,
    modelId?: string,
    reasoningLevel?: string | null,
  ) => Effect.Effect<{ modelRef: ModelSchema.Ref | undefined; effectiveReasoning: string | null }>
}

export function registerRemoteActionRoute({
  coordinator,
  maybeInstances,
  maybeSession,
  pushRunEvent,
  resolveSafeModelRef,
  router,
  runsById,
  verifySignedRequest,
}: RemoteActionRouteDeps) {
  // 5. POST /api/remote/runs/:runId/action — Messages, commandes, modèle, approbations, formulaires, arrêt, annulation
  return router.add(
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
        const hasReasoningProp = Object.hasOwn(action, "reasoningLevel")
        const rawReasoning = hasReasoningProp
          ? action.reasoningLevel === null
            ? null
            : readString(action, "reasoningLevel").trim() || null
          : tracked.reasoningLevel
        const { effectiveReasoning, modelRef } = yield* resolveSafeModelRef(tracked.directory, modelId, rawReasoning)
        if (!modelRef) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: "Modèle invalide." }, { status: 400 })
        }
        yield* sessionService
          .switchModel({ model: modelRef, sessionID: tracked.sessionID })
          .pipe(Effect.catchCause(() => Effect.void))
        tracked.modelId = modelRef.id
        tracked.reasoningLevel = effectiveReasoning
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
        const hasReasoningProp = Object.hasOwn(action, "reasoningLevel")
        const rawReasoning = hasReasoningProp
          ? action.reasoningLevel === null
            ? null
            : readString(action, "reasoningLevel").trim() || null
          : tracked.reasoningLevel
        if (modelId) {
          const { effectiveReasoning, modelRef } = yield* resolveSafeModelRef(tracked.directory, modelId, rawReasoning)
          if (modelRef) {
            yield* sessionService
              .switchModel({ model: modelRef, sessionID: tracked.sessionID })
              .pipe(Effect.catchCause(() => Effect.void))
            tracked.modelId = modelRef.id
            tracked.reasoningLevel = effectiveReasoning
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
          coordinator.beginCheckpoint(tracked.chatId, runId, tracked.directory)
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
                  if (tracked.pendingWebPrompts > 0) tracked.pendingWebPrompts -= 1
                  const message = extractStructuredErrorMessage(
                    Cause.squash(cause),
                    "Impossible d'envoyer le message sur l'appareil local.",
                  )
                  tracked.status = "failed"
                  tracked.error = message
                  coordinator.finalizeCheckpointAfterRun(tracked.chatId)
                  pushRunEvent(runId, "run_failed", {
                    hasCheckpoint: coordinator.hasRevertibleCheckpoint(tracked.chatId),
                    message,
                    status: "failed",
                    turnId: nextTurnId,
                  })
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
        coordinator.beginCheckpoint(tracked.chatId, runId, tracked.directory)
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
                  if (tracked.pendingWebPrompts > 0) tracked.pendingWebPrompts -= 1
                  const message = extractStructuredErrorMessage(
                    Cause.squash(cause),
                    `Impossible d'exécuter la commande /${commandName} sur l'appareil.`,
                  )
                  tracked.status = "failed"
                  tracked.error = message
                  coordinator.finalizeCheckpointAfterRun(tracked.chatId)
                  pushRunEvent(runId, "run_failed", {
                    hasCheckpoint: coordinator.hasRevertibleCheckpoint(tracked.chatId),
                    message,
                    status: "failed",
                    turnId: nextTurnId,
                  })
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
}
