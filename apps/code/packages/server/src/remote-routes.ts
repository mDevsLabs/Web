export * as RemoteRoutes from "./remote-routes"

import { randomUUID } from "node:crypto"
import { Bus } from "@mdevs/mai-core/bus"
import { Command } from "@mdevs/mai-core/command"
import { Form } from "@mdevs/mai-core/form"
import { Instance } from "@mdevs/mai-core/instance/service"
import { Location } from "@mdevs/mai-core/location"
import { LocationServiceMap } from "@mdevs/mai-core/location-service-map"
import { Model as CoreModel } from "@mdevs/mai-core/model"
import { Permission } from "@mdevs/mai-core/permission"
import { AbsolutePath } from "@mdevs/mai-core/schema"
import { Session } from "@mdevs/mai-core/session"
import { Agent } from "@mdevs/mai-schema/agent"
import { Model as ModelSchema } from "@mdevs/mai-schema/model"
import { Provider as ProviderSchema } from "@mdevs/mai-schema/provider"
import type { SessionID } from "@mdevs/mai-schema/session-id"
import { assertLocalPathConfined } from "@mdevs/mai-util/security/path-confinement"
import { Cause, Effect, Option, Queue, Stream } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { RemoteAccess } from "./remote-access"
import { LocalRemoteRunCoordinator } from "./remote-runner"
import { registerRemoteActionRoute } from "./remote-routes/action-route"
import { applyBusEventToRun } from "./remote-routes/bus-events"
import { registerRemoteFileRoutes } from "./remote-routes/file-routes"
import {
  asObject,
  buildRunSnapshot,
  clampVariantToModel,
  decodePathSegment,
  extractEventSessionId,
  extractStructuredErrorMessage,
  formatSseFrame,
  isNonNegotiablePermission,
  normalizeEffortValue,
  parseJsonSafe,
  readString,
} from "./remote-routes/helpers"
import {
  type BufferedSseEvent,
  MAX_BUFFERED_EVENTS_PER_RUN,
  RelayConfig,
  type RemotePendingApprovalState,
  type RemotePendingFormState,
  type RemoteRelayConfig,
  type RemoteRunStatus,
  type RemoteShellState,
  type RemoteToolState,
  SERVER_STREAM_EPOCH,
  type TrackedRemoteRun,
} from "./remote-routes/types"
import { LocalRelayVerifier } from "./security/remote-verify"

/**
 * Routes HTTP `/api/remote/*` appelées exclusivement par le relais authentifié
 * de mAI Web via tunnel chiffré.
 *
 * Chaque requête est vérifiée par signature HMAC-SHA256 (`LocalRelayVerifier`)
 * à partir du `relaySecret` mémorisé dans `device-state.json`, avec fenêtre
 * temporelle ±60 s et anti-rejeu de nonces.
 */

export {
  RelayConfig,
  clampVariantToModel,
  type RemotePendingApprovalState,
  type RemotePendingFormState,
  type RemoteRelayConfig,
  type RemoteRunStatus,
  type RemoteShellState,
  type RemoteToolState,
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

    /**
     * Construit un `ModelSchema.Ref` sûr dont le `variant` est toujours vérifié
     * et recalé contre les variants réellement disponibles du modèle dans
     * `Model.Service` (évite tout `VariantUnavailableError` en contrôle distant).
     */
    const resolveSafeModelRef = (
      directory: string,
      modelId?: string,
      reasoningLevel?: string | null,
    ): Effect.Effect<{ modelRef: ModelSchema.Ref | undefined; effectiveReasoning: string | null }> =>
      Effect.gen(function* () {
        const cleaned = (modelId ?? "").trim()
        if (!cleaned) {
          return {
            effectiveReasoning: normalizeEffortValue(reasoningLevel),
            modelRef: undefined,
          }
        }
        const normalizedId = cleaned.startsWith("mai/") ? cleaned.slice(4).trim() : cleaned
        if (!normalizedId) {
          return { effectiveReasoning: null, modelRef: undefined }
        }
        const normalizedRequested = normalizeEffortValue(reasoningLevel)

        let modelInfo: CoreModel.Info | undefined
        if (Option.isSome(maybeLocations)) {
          modelInfo = yield* CoreModel.Service.use((models) =>
            models.get(ProviderSchema.ID.mai, ModelSchema.ID.make(normalizedId)),
          ).pipe(
            Effect.provide(maybeLocations.value.get(Location.Ref.make({ directory: AbsolutePath.make(directory) }))),
            Effect.catchCause(() => Effect.succeed(undefined)),
          )
        }

        // Si le modèle est connu dans le registre local, on recale strictement
        // sur ses variants effectifs (y compris `undefined` s'il n'en a aucun).
        // Si le modèle n'est pas encore résolu en local (ex. test sans catalogue),
        // on conserve la logique directe de `buildModelRef`.
        const effectiveVariant = modelInfo
          ? clampVariantToModel(
              normalizedRequested,
              (modelInfo.variants ?? []).map((v) => String(v.id)),
            )
          : normalizedRequested && normalizedRequested !== "none"
            ? normalizedRequested
            : undefined

        const modelRef = ModelSchema.Ref.make({
          id: ModelSchema.ID.make(normalizedId),
          providerID: ProviderSchema.ID.mai,
          ...(effectiveVariant ? { variant: ModelSchema.VariantID.make(effectiveVariant) } : {}),
        })

        return {
          effectiveReasoning: effectiveVariant ?? (normalizedRequested === "none" ? "none" : null),
          modelRef,
        }
      })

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
          applyBusEventToRun({ busEvent, coordinator, pushRunEvent, tracked })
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
        const { effectiveReasoning, modelRef } = yield* resolveSafeModelRef(
          confinement.canonicalPath,
          modelId,
          reasoningLevel,
        )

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
          reasoningLevel: effectiveReasoning,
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
                if (tracked.pendingWebPrompts > 0) tracked.pendingWebPrompts -= 1
                const message = extractStructuredErrorMessage(
                  Cause.squash(cause),
                  "Impossible d'exécuter la demande sur l'appareil local.",
                )
                tracked.status = "failed"
                tracked.error = message
                coordinator.finalizeCheckpointAfterRun(chatId)
                coordinator.finishRun(runId)
                pushRunEvent(runId, "run_failed", {
                  hasCheckpoint: coordinator.hasRevertibleCheckpoint(chatId),
                  message,
                  status: "failed",
                })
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
        return HttpServerResponse.jsonUnsafe({
          ok: true,
          run: buildRunSnapshot(tracked, coordinator.hasRevertibleCheckpoint(tracked.chatId)),
        })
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
        return HttpServerResponse.jsonUnsafe({
          ok: true,
          run: buildRunSnapshot(tracked, coordinator.hasRevertibleCheckpoint(tracked.chatId)),
        })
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

    yield* registerRemoteActionRoute({
      coordinator,
      maybeInstances,
      maybeSession,
      pushRunEvent,
      resolveSafeModelRef,
      router,
      runsById,
      verifySignedRequest,
    })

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
              data: buildRunSnapshot(tracked, coordinator.hasRevertibleCheckpoint(tracked.chatId)),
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

    yield* registerRemoteFileRoutes({
      relayConfig,
      router,
      runsById,
      sessionByChatId,
      verifySignedRequest,
    })
  }),
)
