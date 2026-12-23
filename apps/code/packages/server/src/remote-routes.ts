export * as RemoteRoutes from "./remote-routes"

import { randomUUID } from "node:crypto"
import {
  MaiAuthClient,
  fetchLocalDeviceApprovedRoots,
  getMaiCodeApiBase,
  readSessionTokenFromHandoff,
  readStoredLocalDeviceState,
} from "@mdevs/mai-auth"
import { Bus } from "@mdevs/mai-core/bus"
import { Instance } from "@mdevs/mai-core/instance/service"
import { Permission } from "@mdevs/mai-core/permission"
import { AbsolutePath } from "@mdevs/mai-core/schema"
import { Session } from "@mdevs/mai-core/session"
import { Agent } from "@mdevs/mai-schema/agent"
import { Permission as PermissionSchema } from "@mdevs/mai-schema/permission"
import type { SessionID } from "@mdevs/mai-schema/session-id"
import { assertLocalPathConfined, canonicalizePath } from "@mdevs/mai-util/security/path-confinement"
import { Context, Effect, Option, Queue, Stream } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { RemoteAccess } from "./remote-access"
import {
  LOCAL_EXPLORER_MAX_ENTRIES,
  LOCAL_EXPLORER_MAX_FILE_BYTES,
  LocalRemoteRunCoordinator,
  listConfinedDirectory,
  listSafeLocalDirectories,
  readConfinedFile,
} from "./remote-runner"
import { LocalRelayVerifier } from "./security/remote-verify"

/**
 * Routes HTTP `/api/remote/*` appelées exclusivement par le relais serveur
 * authentifié de mAI Web via OpenTunnel (SEC-2 / SEC-4 / RUN-2 à RUN-4).
 *
 * Aucune Basic auth locale n'est utilisée ici : chaque requête est vérifiée
 * par signature HMAC-SHA256 (`LocalRelayVerifier`) à partir du `relaySecret`
 * mémorisé dans `device-state.json`, avec fenêtre temporelle ±60 s et
 * anti-rejeu de nonces.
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

interface TrackedRemoteRun {
  readonly runId: string
  readonly chatId: string
  readonly directory: string
  readonly mode: "agent" | "plan"
  readonly sessionID: SessionID
  readonly createdAt: number
}

interface BufferedSseEvent {
  readonly id: number
  readonly event: string
  readonly data: Record<string, unknown>
}

const MAX_BUFFERED_EVENTS_PER_RUN = 250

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

function extractEventSessionId(event: { readonly data?: unknown }): string | undefined {
  if (!event.data || typeof event.data !== "object") return undefined
  const sid = (event.data as Record<string, unknown>).sessionID
  return typeof sid === "string" ? sid : undefined
}

function mapBusEventToRemoteSse(event: {
  readonly type: string
  readonly data?: unknown
}): { readonly event: string; readonly data: Record<string, unknown> } | null {
  const data = asObject(event.data)
  switch (event.type) {
    case "session.execution.started":
      return { event: "run_started", data: { status: "running" } }
    case "session.text.delta": {
      const delta = readString(data, "delta") || readString(data, "text")
      if (!delta) return null
      return { event: "message_delta", data: { delta } }
    }
    case "session.reasoning.delta": {
      const delta = readString(data, "delta") || readString(data, "text")
      if (!delta) return null
      return { event: "reasoning_delta", data: { delta } }
    }
    case "session.tool.called":
      return {
        event: "tool_activity",
        data: {
          status: "running",
          toolCallId: readString(data, "callID") || readString(data, "id"),
          toolName: readString(data, "tool") || readString(data, "name") || "outil",
        },
      }
    case "session.tool.success":
      return {
        event: "tool_activity",
        data: {
          status: "completed",
          toolCallId: readString(data, "callID") || readString(data, "id"),
          toolName: readString(data, "tool") || readString(data, "name") || "outil",
        },
      }
    case "session.tool.failed":
      return {
        event: "tool_activity",
        data: {
          error: readString(data, "error") || "Échec de l'outil",
          status: "failed",
          toolCallId: readString(data, "callID") || readString(data, "id"),
          toolName: readString(data, "tool") || readString(data, "name") || "outil",
        },
      }
    case "permission.asked": {
      const resources = Array.isArray(data.resources)
        ? data.resources.filter((r): r is string => typeof r === "string")
        : []
      return {
        event: "approval_required",
        data: {
          effect: readString(data, "message") || "Action soumise à validation",
          id: readString(data, "id"),
          target: resources.join(", ") || "appareil local",
          toolName: readString(data, "action") || "outil",
        },
      }
    }
    case "permission.replied":
      return {
        event: "approval_resolved",
        data: {
          id: readString(data, "requestID"),
          reply: readString(data, "reply"),
        },
      }
    case "session.execution.succeeded":
    case "session.idle":
      return { event: "run_completed", data: { status: "completed" } }
    case "session.execution.interrupted":
      return { event: "run_stopped", data: { status: "stopped" } }
    case "session.execution.failed":
      return {
        event: "run_failed",
        data: {
          message: readString(data, "message") || readString(data, "error") || "Exécution interrompue.",
          status: "failed",
        },
      }
    default:
      return null
  }
}

export const layer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const relayConfig = yield* RelayConfig
    const maybeSession = yield* Effect.serviceOption(Session.Service)
    const maybeInstances = yield* Effect.serviceOption(Instance.Service)
    const maybeBus = yield* Effect.serviceOption(Bus.Service)
    const maybeDenied = yield* RemoteAccess.make.pipe(Effect.option)

    const coordinator = new LocalRemoteRunCoordinator()
    const runsById = new Map<string, TrackedRemoteRun>()
    const sessionByChatId = new Map<string, SessionID>()
    const runBuffers = new Map<string, BufferedSseEvent[]>()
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
      const arr = runBuffers.get(runId) ?? []
      arr.push(entry)
      if (arr.length > MAX_BUFFERED_EVENTS_PER_RUN) {
        arr.splice(0, arr.length - MAX_BUFFERED_EVENTS_PER_RUN)
      }
      runBuffers.set(runId, arr)
      return entry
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

    const decodeRunId = (requestUrl: string, suffix = ""): string => {
      const pathname = new URL(requestUrl, "http://localhost").pathname
      const prefix = "/api/remote/runs/"
      const rest = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : ""
      const trimmed = suffix && rest.endsWith(suffix) ? rest.slice(0, -suffix.length) : rest
      return decodeURIComponent(trimmed.replace(/\/+$/, ""))
    }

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
        const prompt = readString(body, "prompt").trim()
        const mode = readString(body, "mode") === "plan" ? "plan" : "agent"

        if (!chatId || !directory || !prompt) {
          return HttpServerResponse.jsonUnsafe(
            { ok: false, message: "Paramètres chatId, directory et prompt requis." },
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
        const runId = `rem_${randomUUID()}`
        const admission = coordinator.admitRun({
          chatId,
          directory: confinement.canonicalPath,
          mode,
          runId,
        })

        let sessionID = sessionByChatId.get(chatId)
        if (!sessionID) {
          const created = yield* sessionService
            .create({
              agent: Agent.ID.make(mode === "plan" ? "plan" : "build"),
              location: { directory: AbsolutePath.make(confinement.canonicalPath) },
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
        }

        const tracked: TrackedRemoteRun = {
          chatId,
          createdAt: Date.now(),
          directory: confinement.canonicalPath,
          mode,
          runId,
          sessionID,
        }
        runsById.set(runId, tracked)
        coordinator.beginCheckpoint(chatId, runId, confinement.canonicalPath)
        pushRunEvent(runId, "run_started", {
          chatId,
          directory: confinement.canonicalPath,
          mode,
          queuedPosition: admission.queuedPosition,
          runId,
          status: admission.started ? "running" : "queued",
        })

        // Lancement asynchrone du prompt sur la session locale
        const activeSessionId = sessionID
        yield* Effect.forkDetach(
          sessionService
            .prompt({
              sessionID: activeSessionId,
              text: prompt,
            })
            .pipe(
              Effect.catchCause((cause) =>
                Effect.sync(() => {
                  pushRunEvent(runId, "run_failed", {
                    message: "Impossible d'exécuter le prompt sur l'appareil local.",
                    status: "failed",
                  })
                  void cause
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
            ok: true,
            parallelSameFolderWarning: admission.parallelSameFolderWarning,
            queuedPosition: admission.queuedPosition,
            runId,
          },
          { status: 201 },
        )
      }),
    )

    // 2. POST /api/remote/runs/:runId/action — Message, approbation, arrêt, annulation checkpoint
    yield* router.add(
      "POST",
      "/api/remote/runs/:runId/action",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const runId = decodeRunId(verified.request.url, "/action")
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
          pushRunEvent(runId, "run_stopped", { status: "stopped" })
          return HttpServerResponse.jsonUnsafe({
            message: "Arrêt demandé sur l'appareil.",
            ok: true,
          })
        }

        if (actionType === "message") {
          const text = readString(action, "text").trim()
          if (!text) {
            return HttpServerResponse.jsonUnsafe({ ok: false, message: "Message vide." }, { status: 400 })
          }
          yield* Effect.forkDetach(
            sessionService.prompt({ sessionID: tracked.sessionID, text }).pipe(Effect.catchCause(() => Effect.void)),
            { startImmediately: true },
          )
          return HttpServerResponse.jsonUnsafe({
            message: "Message transmis à l'appareil.",
            ok: true,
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
          if (actionType === "approve" && readString(action, "scope") === "session_tool_type") {
            coordinator.grantSessionToolApproval(tracked.chatId, approvalId)
          }
          return HttpServerResponse.jsonUnsafe({
            message: actionType === "approve" ? "Approbation transmise." : "Refus transmis.",
            ok: true,
          })
        }

        return HttpServerResponse.jsonUnsafe({ ok: false, message: "Action distante non reconnue." }, { status: 400 })
      }),
    )

    // 3. GET /api/remote/runs/:runId/stream — Flux SSE en direct filtré sur la session du run
    yield* router.add(
      "GET",
      "/api/remote/runs/:runId/stream",
      Effect.gen(function* () {
        const verified = yield* verifySignedRequest()
        if (!verified.ok) return verified.response

        const runId = decodeRunId(verified.request.url, "/stream")
        const tracked = runsById.get(runId)
        if (!tracked) {
          return HttpServerResponse.jsonUnsafe({ ok: false, message: "Run distant introuvable." }, { status: 404 })
        }

        const rawLastId = Number.parseInt(verified.request.headers["last-event-id"] ?? "0", 10)
        const lastEventId = Number.isFinite(rawLastId) ? rawLastId : 0
        const backlog = (runBuffers.get(runId) ?? []).filter((entry) => entry.id > lastEventId)

        const queue = yield* Effect.acquireRelease(Queue.dropping<string>(512), (q) => Queue.shutdown(q))

        for (const item of backlog) {
          Queue.offerUnsafe(queue, formatSseFrame(item))
        }

        if (Option.isSome(maybeBus)) {
          const unsubscribe = yield* maybeBus.value.listen((busEvent) =>
            Effect.sync(() => {
              const sid = extractEventSessionId(busEvent)
              if (sid !== tracked.sessionID) return
              const mapped = mapBusEventToRemoteSse(busEvent)
              if (!mapped) return
              const buffered = pushRunEvent(runId, mapped.event, mapped.data)
              Queue.offerUnsafe(queue, formatSseFrame(buffered))
            }),
          )
          yield* Effect.addFinalizer(() => unsubscribe)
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

    // 4. GET /api/remote/files/list — Liste lecture seule confinée aux racines approuvées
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

    // 5. GET /api/remote/files/read — Lecture confinée d'un fichier non sensible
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

    // 6. GET /api/remote/files/env-names — Noms de variables uniquement pour .env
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

    // 7. GET /api/remote/directories/list — Parcours des noms de sous-dossiers non sensibles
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
  }),
)
