import os from "node:os"
import type { SessionID } from "@mdevs/mai-schema/session-id"
import { canonicalizePath } from "@mdevs/mai-util/security/path-confinement"
import { Effect } from "effect"
import { type HttpRouter, type HttpServerRequest, HttpServerResponse } from "effect/http"
import {
  LOCAL_EXPLORER_MAX_ENTRIES,
  LOCAL_EXPLORER_MAX_FILE_BYTES,
  LOCAL_GIT_DIFF_MAX_BYTES,
  listConfinedDirectory,
  listSafeLocalDirectories,
  readConfinedFile,
  readConfinedGitDiff,
} from "../remote-runner"
import { type RemoteRelayConfig, SERVER_STARTED_AT, SERVER_STREAM_EPOCH, type TrackedRemoteRun } from "./types"

type VerifyResult =
  | { readonly ok: false; readonly response: HttpServerResponse.HttpServerResponse }
  | { readonly ok: true; readonly rawBody: string; readonly request: HttpServerRequest.HttpServerRequest }

export interface RemoteFileRoutesDeps {
  readonly router: HttpRouter.HttpRouter
  readonly verifySignedRequest: () => Effect.Effect<VerifyResult, never, HttpServerRequest.HttpServerRequest>
  readonly relayConfig: RemoteRelayConfig
  readonly runsById: Map<string, TrackedRemoteRun>
  readonly sessionByChatId: Map<string, SessionID>
}

export function registerRemoteFileRoutes({
  relayConfig,
  router,
  runsById,
  sessionByChatId,
  verifySignedRequest,
}: RemoteFileRoutesDeps) {
  return Effect.gen(function* () {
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
  })
}
