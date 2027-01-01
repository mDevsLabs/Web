import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  getLocalDevicePublicIdentity,
  matchCurrentLocalDevice,
  readStoredLocalDeviceState,
  registerLocalDeviceWithServer,
  sendLocalDeviceHeartbeat,
  writeStoredLocalDeviceState,
} from "@mdevs/mai-auth"
import { canonicalizePath, isBlockedSensitiveLocalPath } from "@mdevs/mai-util/security/path-confinement"
import { Effect } from "effect"
import { type HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import {
  type GuardedFn,
  type GuardedGetFn,
  activeTokenForClient,
  decodePathParam,
  getActiveRemoteTunnelUrl,
  parseUpstreamDeviceResponse,
  readString,
} from "./helpers"

export interface MaiDeviceRoutesDeps {
  readonly router: HttpRouter.HttpRouter
  readonly guarded: GuardedFn
  readonly guardedGet: GuardedGetFn
}

export function registerMaiDeviceRoutes({ guarded, guardedGet, router }: MaiDeviceRoutesDeps) {
  return Effect.gen(function* () {
    yield* router.add(
      "GET",
      "/mai-auth/devices",
      guardedGet((client) =>
        Effect.tryPromise(async () => {
          const token = activeTokenForClient(client)
          const identity = getLocalDevicePublicIdentity()
          if (!token) {
            return HttpServerResponse.jsonUnsafe(
              {
                ok: false,
                code: "auth_required",
                currentDeviceId: null,
                currentFingerprint: identity.fingerprint,
                hostname: os.hostname(),
                devices: [],
                limit: 5,
                message: "Connectez-vous à votre compte mAI (/login ou « mai login ») pour voir vos appareils.",
              },
              { status: 401 },
            )
          }
          const fetchList = async () => {
            const res = await client.fetcher(`${client.baseUrl}/devices`, {
              headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
              signal: AbortSignal.timeout(12_000),
            })
            const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>
            return { payload, res }
          }

          let { payload, res } = await fetchList()
          const stored = readStoredLocalDeviceState()
          const storedDeviceId = stored && stored.apiBase === client.baseUrl ? stored.deviceId : undefined
          const rawDevices = Array.isArray(payload.devices)
            ? (payload.devices as Array<{ id: string; name: string; fingerprintShort?: string; fingerprint?: string }>)
            : []
          let current = matchCurrentLocalDevice(rawDevices, identity.fingerprint, storedDeviceId)

          if (res.ok && !current) {
            const reg = await registerLocalDeviceWithServer({
              apiBase: client.baseUrl,
              fetchImpl: client.fetcher,
              token,
              tunnelUrl: getActiveRemoteTunnelUrl() ?? undefined,
            })
            if (reg.ok) {
              const refreshed = await fetchList()
              res = refreshed.res
              payload = refreshed.payload
              const refreshedDevices = Array.isArray(payload.devices)
                ? (payload.devices as Array<{
                    id: string
                    name: string
                    fingerprintShort?: string
                    fingerprint?: string
                  }>)
                : []
              current = matchCurrentLocalDevice(refreshedDevices, identity.fingerprint, reg.device.id)
            }
          } else if (res.ok && current) {
            const currentRecord = current as { status?: string; presence?: string }
            const currentStatus = currentRecord.status ?? currentRecord.presence
            if (currentStatus !== "online" && currentStatus !== "cli_open_only") {
              const hb = await sendLocalDeviceHeartbeat({
                apiBase: client.baseUrl,
                fetchImpl: client.fetcher,
                status: "cli_open_only",
                token,
                tunnelUrl: getActiveRemoteTunnelUrl() ?? undefined,
              }).catch(() => ({ ok: false }))
              if (hb.ok) {
                const refreshed = await fetchList()
                if (refreshed.res.ok) {
                  res = refreshed.res
                  payload = refreshed.payload
                  const refreshedDevices = Array.isArray(payload.devices)
                    ? (payload.devices as Array<{
                        id: string
                        name: string
                        fingerprintShort?: string
                        fingerprint?: string
                      }>)
                    : []
                  current = matchCurrentLocalDevice(refreshedDevices, identity.fingerprint, current.id) ?? current
                }
              }
            } else {
              void sendLocalDeviceHeartbeat({
                apiBase: client.baseUrl,
                fetchImpl: client.fetcher,
                status: "cli_open_only",
                token,
                tunnelUrl: getActiveRemoteTunnelUrl() ?? undefined,
              }).catch(() => undefined)
            }
          }

          return HttpServerResponse.jsonUnsafe(
            {
              ok: res.ok,
              ...payload,
              currentDeviceId: current?.id ?? null,
              currentFingerprint: identity.fingerprint,
              hostname: os.hostname(),
            },
            { status: res.ok ? 200 : res.status },
          )
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  message:
                    error instanceof Error ? error.message : "Impossible de joindre le registre d'appareils mAI.",
                },
                { status: 502 },
              ),
            ),
          ),
        ),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/devices/register",
      guarded((client) =>
        Effect.tryPromise(async () => {
          const token = activeTokenForClient(client)
          if (!token) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Connexion mAI requise pour enregistrer cet appareil." },
              { status: 401 },
            )
          }
          const result = await registerLocalDeviceWithServer({
            apiBase: client.baseUrl,
            fetchImpl: client.fetcher,
            token,
            tunnelUrl: getActiveRemoteTunnelUrl() ?? undefined,
          })
          if (!result.ok) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, code: result.code, message: result.message },
              { status: result.status },
            )
          }
          return HttpServerResponse.jsonUnsafe(
            { ok: true, device: result.device, reassociated: result.reassociated },
            { status: 201 },
          )
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  message: error instanceof Error ? error.message : "Impossible d'enregistrer cet appareil.",
                },
                { status: 502 },
              ),
            ),
          ),
        ),
      ),
    )

    const handleApprovePendingRoot = guarded((client, body) =>
      Effect.tryPromise(async () => {
        const token = activeTokenForClient(client)
        if (!token) {
          return HttpServerResponse.jsonUnsafe(
            { ok: false, message: "Connexion mAI requise pour valider ce dossier." },
            { status: 401 },
          )
        }
        const deviceId = readString(body, "deviceId").trim()
        const rootId = readString(body, "rootId").trim()
        const targetPath = readString(body, "path").trim()
        if (!deviceId || (!rootId && !targetPath)) {
          return HttpServerResponse.jsonUnsafe(
            { ok: false, message: "Identifiant d'appareil et de racine requis." },
            { status: 400 },
          )
        }
        let canonicalTarget: string | undefined
        if (targetPath) {
          canonicalTarget = canonicalizePath(path.resolve(targetPath))
          if (isBlockedSensitiveLocalPath(canonicalTarget)) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Ce dossier appartient à la liste d'interdiction de sécurité (CLI-D28)." },
              { status: 403 },
            )
          }
          if (!fs.existsSync(canonicalTarget) || !fs.statSync(canonicalTarget).isDirectory()) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: `Le dossier « ${canonicalTarget} » n'existe pas sur cet appareil.` },
              { status: 400 },
            )
          }
        }
        const endpoint = `${client.baseUrl}/devices/${encodeURIComponent(deviceId)}/roots`
        const res = rootId
          ? await client.fetcher(endpoint, {
              method: "PATCH",
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify({ rootId }),
              signal: AbortSignal.timeout(15_000),
            })
          : await client.fetcher(endpoint, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify({ path: canonicalTarget ?? targetPath, validatedLocally: true }),
              signal: AbortSignal.timeout(15_000),
            })
        const payload = await parseUpstreamDeviceResponse(res, client.baseUrl, "Impossible de valider ce dossier")
        return HttpServerResponse.jsonUnsafe({ ok: res.ok, ...payload }, { status: res.ok ? 200 : res.status })
      }).pipe(
        Effect.catch((error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe(
              { ok: false, message: error instanceof Error ? error.message : "Impossible de valider cette racine." },
              { status: 502 },
            ),
          ),
        ),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/devices/roots",
      guarded((client, body) =>
        Effect.tryPromise(async () => {
          const token = activeTokenForClient(client)
          if (!token) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Connexion mAI requise pour autoriser un dossier." },
              { status: 401 },
            )
          }
          const deviceId = readString(body, "deviceId").trim()
          const targetPath = readString(body, "path").trim()
          if (!deviceId || !targetPath) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Identifiant d'appareil et chemin requis." },
              { status: 400 },
            )
          }
          const canonical = canonicalizePath(path.resolve(targetPath))
          if (isBlockedSensitiveLocalPath(canonical)) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Ce dossier appartient à la liste d'interdiction de sécurité (CLI-D28)." },
              { status: 403 },
            )
          }
          if (!fs.existsSync(canonical) || !fs.statSync(canonical).isDirectory()) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: `Le dossier « ${canonical} » n'existe pas sur cet appareil.` },
              { status: 400 },
            )
          }
          const res = await client.fetcher(`${client.baseUrl}/devices/${encodeURIComponent(deviceId)}/roots`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({ path: canonical, validatedLocally: true }),
            signal: AbortSignal.timeout(15_000),
          })
          const payload = await parseUpstreamDeviceResponse(res, client.baseUrl, "Impossible d'autoriser ce dossier")
          return HttpServerResponse.jsonUnsafe({ ok: res.ok, ...payload }, { status: res.ok ? 200 : res.status })
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                { ok: false, message: error instanceof Error ? error.message : "Impossible d'ajouter cette racine." },
                { status: 502 },
              ),
            ),
          ),
        ),
      ),
    )

    yield* router.add("PATCH", "/mai-auth/devices/roots", handleApprovePendingRoot)
    yield* router.add("POST", "/mai-auth/devices/roots/approve", handleApprovePendingRoot)

    yield* router.add(
      "PATCH",
      "/mai-auth/devices/:id",
      guarded((client, body) =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest
          const token = activeTokenForClient(client)
          if (!token) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Connexion mAI requise pour modifier cet appareil." },
              { status: 401 },
            )
          }
          const deviceId = decodePathParam(request.url, "/mai-auth/devices/")
          const name = readString(body, "name").trim()
          const availabilityMode = readString(body, "availabilityMode").trim()
          const patchBody: Record<string, string> = {}
          if (name) patchBody.name = name.slice(0, 80)
          if (availabilityMode === "background_service" || availabilityMode === "cli_open_only") {
            patchBody.availabilityMode = availabilityMode
          }
          if (Object.keys(patchBody).length === 0) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Nouveau nom ou mode de disponibilité requis." },
              { status: 400 },
            )
          }
          return yield* Effect.tryPromise(async () => {
            const res = await client.fetcher(`${client.baseUrl}/devices/${encodeURIComponent(deviceId)}`, {
              method: "PATCH",
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify(patchBody),
              signal: AbortSignal.timeout(15_000),
            })
            const payload = await parseUpstreamDeviceResponse(
              res,
              client.baseUrl,
              "Impossible de modifier cet appareil",
            )
            if (res.ok && patchBody.name) {
              const stored = readStoredLocalDeviceState()
              if (stored && stored.deviceId === deviceId) {
                writeStoredLocalDeviceState({ ...stored, name: patchBody.name })
              }
            }
            return HttpServerResponse.jsonUnsafe({ ok: res.ok, ...payload }, { status: res.ok ? 200 : res.status })
          }).pipe(
            Effect.catch((error) =>
              Effect.succeed(
                HttpServerResponse.jsonUnsafe(
                  {
                    ok: false,
                    message: error instanceof Error ? error.message : "Impossible de modifier cet appareil.",
                  },
                  { status: 502 },
                ),
              ),
            ),
          )
        }),
      ),
    )

    yield* router.add(
      "GET",
      "/mai-auth/fs/directories",
      guardedGet(() =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest
          const url = new URL(request.url, "http://mai.local")
          const requestedBase = url.searchParams.get("base")?.trim()
          const query = (url.searchParams.get("q") ?? "").trim().toLowerCase()

          const rawBase = requestedBase ? path.resolve(requestedBase) : os.homedir()
          let baseDir: string
          try {
            baseDir = canonicalizePath(rawBase)
          } catch {
            return HttpServerResponse.jsonUnsafe({ ok: false, message: "Dossier de départ invalide." }, { status: 400 })
          }
          if (isBlockedSensitiveLocalPath(baseDir) || !fs.existsSync(baseDir) || !fs.statSync(baseDir).isDirectory()) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Ce dossier n'est pas accessible ou est protégé par sécurité." },
              { status: 403 },
            )
          }

          let rawEntries: fs.Dirent[] = []
          try {
            rawEntries = fs.readdirSync(baseDir, { withFileTypes: true })
          } catch {
            rawEntries = []
          }

          const directories: Array<{ name: string; path: string }> = []
          for (const entry of rawEntries) {
            if (!entry.isDirectory()) continue
            if (entry.name.startsWith(".")) continue
            if (query && !entry.name.toLowerCase().includes(query)) continue
            const candidate = path.join(baseDir, entry.name)
            let canonical: string
            try {
              canonical = canonicalizePath(candidate)
            } catch {
              continue
            }
            if (isBlockedSensitiveLocalPath(canonical)) continue
            directories.push({ name: entry.name, path: canonical })
          }
          directories.sort((a, b) => a.name.localeCompare(b.name, "fr"))
          const truncated = directories.length > 100
          const parentDir = path.dirname(baseDir)
          const parent =
            parentDir !== baseDir && !isBlockedSensitiveLocalPath(parentDir) ? canonicalizePath(parentDir) : null

          return HttpServerResponse.jsonUnsafe({
            ok: true,
            base: baseDir,
            home: canonicalizePath(os.homedir()),
            parent,
            truncated,
            directories: directories.slice(0, 100),
          })
        }),
      ),
    )

    yield* router.add(
      "GET",
      "/mai-auth/conversations",
      guardedGet((client) =>
        Effect.tryPromise(async () => {
          const token = activeTokenForClient(client)
          if (!token) {
            return HttpServerResponse.jsonUnsafe(
              {
                ok: false,
                code: "auth_required",
                conversations: [],
                message: "Connectez-vous à votre compte mAI pour consulter vos conversations synchronisées.",
              },
              { status: 401 },
            )
          }
          const res = await client.fetcher(`${client.baseUrl}/conversations?limit=15`, {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            signal: AbortSignal.timeout(12_000),
          })
          const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>
          return HttpServerResponse.jsonUnsafe({ ok: res.ok, ...payload }, { status: res.ok ? 200 : res.status })
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  message:
                    error instanceof Error ? error.message : "Impossible de récupérer les conversations synchronisées.",
                },
                { status: 502 },
              ),
            ),
          ),
        ),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/update",
      guarded((_client, body) =>
        Effect.tryPromise(async () => {
          const requestedAction = readString(body, "action") || "check"
          const requestedTarget = readString(body, "target").trim()
          const installCmd = "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash"

          if (process.env.MAI_CODE_EMBEDDED === "1") {
            return HttpServerResponse.jsonUnsafe({
              ok: true,
              status: "embedded",
              embedded: true,
              canAutoUpdate: false,
              command: installCmd,
              message: "mAICLI est intégré à mAI Desktop ; utilisez les mises à jour de mAI Desktop.",
            })
          }

          const findCliExecutable = (): string | undefined => {
            const explicit = process.env.MAI_CODE_CLI_BIN?.trim()
            if (explicit && fs.existsSync(explicit)) return explicit
            const binName = process.platform === "win32" ? "mai.exe" : "mai"
            const homeBin = path.join(os.homedir(), ".mai", "bin", binName)
            if (fs.existsSync(homeBin)) return homeBin
            const locator = process.platform === "win32" ? "where" : "which"
            const lookup = spawnSync(locator, ["mai"], { encoding: "utf8", timeout: 3000 })
            const found = lookup.status === 0 ? lookup.stdout.split(/\r?\n/)[0]?.trim() : undefined
            return found && fs.existsSync(found) ? found : undefined
          }

          const cliBin = findCliExecutable()
          if (requestedAction === "apply") {
            if (!cliBin) {
              return HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  status: "manual_required",
                  canAutoUpdate: false,
                  command: installCmd,
                  message: "Binaire « mai » introuvable sur cette machine. Lancez la commande d'installation.",
                },
                { status: 400 },
              )
            }
            const safeTarget =
              requestedTarget && /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/.test(requestedTarget)
                ? requestedTarget
                : undefined
            const args = ["upgrade", "--yes", ...(safeTarget ? [safeTarget] : [])]
            // BUG-43 : exécution asynchrone pour ne pas bloquer la boucle d'événements
            // du serveur local jusqu'à 120 s ; support des shims .cmd/.bat sous Windows.
            const { spawn } = await import("node:child_process")
            const useShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(cliBin)
            const execResult = await new Promise<{
              status: number | null
              stdout: string
              stderr: string
              timedOut: boolean
            }>((resolve) => {
              let stdout = ""
              let stderr = ""
              let settled = false
              const child = spawn(cliBin, args, {
                stdio: ["ignore", "pipe", "pipe"],
                shell: useShell,
              })
              const timer = setTimeout(() => {
                if (settled) return
                settled = true
                try {
                  child.kill("SIGTERM")
                } catch {
                  // Processus déjà terminé
                }
                resolve({ status: null, stdout, stderr, timedOut: true })
              }, 120_000)
              child.stdout?.on("data", (chunk: Buffer) => {
                if (stdout.length < 16_384) stdout += chunk.toString("utf8")
              })
              child.stderr?.on("data", (chunk: Buffer) => {
                if (stderr.length < 16_384) stderr += chunk.toString("utf8")
              })
              child.on("error", (err) => {
                if (settled) return
                settled = true
                clearTimeout(timer)
                resolve({
                  status: 1,
                  stdout,
                  stderr: err.message || "Erreur d'exécution.",
                  timedOut: false,
                })
              })
              child.on("close", (code) => {
                if (settled) return
                settled = true
                clearTimeout(timer)
                resolve({ status: code, stdout, stderr, timedOut: false })
              })
            })
            if (execResult.status === 0) {
              return HttpServerResponse.jsonUnsafe({
                ok: true,
                status: "installed",
                canAutoUpdate: true,
                command: installCmd,
                message: execResult.stdout?.trim() || "Mise à jour de mAICLI installée avec succès.",
              })
            }
            return HttpServerResponse.jsonUnsafe(
              {
                ok: false,
                status: execResult.timedOut ? "timeout" : "failed",
                canAutoUpdate: Boolean(cliBin),
                command: installCmd,
                message: execResult.timedOut
                  ? "La mise à jour a dépassé le délai maximal de 120 s."
                  : execResult.stderr?.trim() ||
                    execResult.stdout?.trim() ||
                    "Impossible d'appliquer la mise à jour automatiquement.",
              },
              { status: execResult.timedOut ? 504 : 500 },
            )
          }

          return HttpServerResponse.jsonUnsafe({
            ok: true,
            status: "ready",
            canAutoUpdate: Boolean(cliBin),
            command: installCmd,
          })
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  status: "failed",
                  canAutoUpdate: false,
                  command: "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash",
                  message:
                    error instanceof Error ? error.message : "Erreur interne lors de la vérification de mise à jour.",
                },
                { status: 500 },
              ),
            ),
          ),
        ),
      ),
    )
  })
}
