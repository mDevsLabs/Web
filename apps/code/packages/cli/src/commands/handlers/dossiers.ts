import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { confirm, isCancel, multiselect, select, text } from "@clack/prompts"
import {
  getLocalDevicePublicIdentity,
  getMaiCodeApiBase,
  matchCurrentLocalDevice,
  readStoredLocalDeviceState,
  registerLocalDeviceWithServer,
} from "@mdevs/mai-auth"
import { canonicalizePath, isBlockedSensitiveLocalPath } from "@mdevs/mai-util/security/path-confinement"
import { Effect } from "effect"
import { MAI_CODE_VERSION } from "../../version"
import { ensureCliMaiAuthenticated } from "./auth/mai-cli-client"

/**
 * Commandes françaises `mai dossiers` (CLI-D8, CLI-D28, CLI-D44) :
 * ajouter [chemin] | chercher [base] | liste | retirer <id> | valider [id-ou-chemin]
 */

interface DeviceRootEntry {
  readonly id: string
  readonly canonicalPath: string
  readonly status: string
  readonly requestedFrom: string
}

async function readJsonSafely<T>(res: Response, apiBase: string): Promise<{ data: T | null; isHtml: boolean }> {
  const contentType = res.headers.get("content-type") ?? ""
  const rawText = await res.text().catch(() => "")
  const trimmed = rawText.trim()
  const isHtml = contentType.includes("text/html") || trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html")
  if (!trimmed) {
    return { data: null, isHtml }
  }
  try {
    return { data: JSON.parse(trimmed) as T, isHtml: false }
  } catch {
    if (isHtml) {
      throw new Error(
        `L'API mAI (${apiBase}) a renvoyé une page HTML au lieu de JSON (HTTP ${res.status}). Si vous ciblez une URL preview Vercel protégée, désactivez la protection de déploiement ou vérifiez l'URL avec « mai dev api ».`,
      )
    }
    return { data: null, isHtml }
  }
}

async function resolveCurrentDeviceId(apiBase: string, token: string): Promise<string> {
  const localIdentity = getLocalDevicePublicIdentity()
  const stored = readStoredLocalDeviceState()
  // Ne jamais réutiliser un deviceId enregistré sur une autre URL d'API (ex. prod vs preview Vercel).
  const storedDeviceId = stored && stored.apiBase === apiBase ? stored.deviceId : undefined

  const res = await fetch(`${apiBase}/devices`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  })
  const { data } = await readJsonSafely<{
    devices?: Array<{ id: string; name: string; fingerprintShort?: string }>
    message?: string
  }>(res, apiBase)

  if (res.status === 401) {
    throw new Error(
      data?.message || `Session expirée ou invalide sur ${apiBase} (HTTP 401). Reconnectez-vous avec « mai login ».`,
    )
  }

  if (res.ok && data?.devices?.length) {
    const matched = matchCurrentLocalDevice(data.devices, localIdentity.fingerprint, storedDeviceId)
    if (matched) return matched.id
  }

  const registered = await registerLocalDeviceWithServer({
    apiBase,
    cliVersion: MAI_CODE_VERSION,
    token,
  })
  if (registered.ok) {
    return registered.device.id
  }
  if (res.ok && data?.devices?.length) {
    return data.devices[0]!.id
  }
  throw new Error(
    registered.message ||
      data?.message ||
      `Aucun appareil enregistré trouvé sur ${apiBase} (HTTP ${res.status}). Connectez-vous d'abord avec « mai login ».`,
  )
}

async function fetchDeviceRoots(apiBase: string, deviceId: string, token: string): Promise<DeviceRootEntry[]> {
  const res = await fetch(`${apiBase}/devices/${encodeURIComponent(deviceId)}/roots`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  })
  const { data } = await readJsonSafely<{
    roots?: DeviceRootEntry[]
    message?: string
  }>(res, apiBase)

  if (!res.ok) {
    throw new Error(data?.message || `Impossible de lire les dossiers autorisés sur ${apiBase} (HTTP ${res.status}).`)
  }
  return Array.isArray(data?.roots) ? data.roots : []
}

function listSafeSubdirectories(baseDir: string, query = ""): Array<{ name: string; fullPath: string }> {
  const normalizedQuery = query.trim().toLowerCase()
  let entries: fs.Dirent[] = []
  try {
    entries = fs.readdirSync(baseDir, { withFileTypes: true })
  } catch {
    return []
  }

  const results: Array<{ name: string; fullPath: string }> = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (entry.name.startsWith(".")) continue
    if (normalizedQuery && !entry.name.toLowerCase().includes(normalizedQuery)) continue
    const fullPath = path.join(baseDir, entry.name)
    let canonical: string
    try {
      canonical = canonicalizePath(fullPath)
    } catch {
      continue
    }
    if (isBlockedSensitiveLocalPath(canonical)) continue
    results.push({ fullPath: canonical, name: entry.name })
  }
  results.sort((a, b) => a.name.localeCompare(b.name, "fr"))
  return results.slice(0, 80)
}

async function pickDirectoryInteractively(startDir: string): Promise<string | null> {
  let current = canonicalizePath(path.resolve(startDir))
  let filter = ""

  while (true) {
    const subdirs = listSafeSubdirectories(current, filter)
    const parentDir = path.dirname(current)
    const canGoUp = parentDir !== current && !isBlockedSensitiveLocalPath(parentDir)

    const options: Array<{ value: string; label: string; hint?: string }> = [
      {
        hint: current,
        label: "✓ Sélectionner ce dossier",
        value: "__SELECT__",
      },
      {
        hint: filter ? `filtre actif : « ${filter} »` : "filtrer les sous-dossiers",
        label: "🔍 Filtrer / rechercher dans ce dossier",
        value: "__FILTER__",
      },
    ]

    if (canGoUp) {
      options.push({
        hint: parentDir,
        label: "↑ Dossier parent (..)",
        value: "__UP__",
      })
    }

    for (const dir of subdirs) {
      options.push({
        hint: dir.fullPath,
        label: `📁 ${dir.name}/`,
        value: `dir:${dir.fullPath}`,
      })
    }

    const picked = await select({
      message: `Explorer un dossier local (${current})`,
      options,
    })

    if (isCancel(picked)) {
      return null
    }
    if (picked === "__SELECT__") {
      return current
    }
    if (picked === "__UP__") {
      current = canonicalizePath(parentDir)
      filter = ""
      continue
    }
    if (picked === "__FILTER__") {
      const entered = await text({
        initialValue: filter,
        message: "Terme de recherche (laisser vide pour tout afficher)",
        placeholder: "ex. projets, mAI…",
      })
      if (!isCancel(entered)) {
        filter = String(entered ?? "").trim()
      }
      continue
    }
    if (typeof picked === "string" && picked.startsWith("dir:")) {
      current = picked.slice("dir:".length)
      filter = ""
    }
  }
}

async function approveSingleRootOnServer(params: {
  readonly apiBase: string
  readonly deviceId: string
  readonly root: DeviceRootEntry
  readonly token: string
}): Promise<void> {
  const canonical = canonicalizePath(params.root.canonicalPath)
  if (isBlockedSensitiveLocalPath(canonical)) {
    throw new Error(`Refusé par sécurité (CLI-D28) : « ${canonical} » appartient à la liste d'interdiction locale.`)
  }
  if (!fs.existsSync(canonical) || !fs.statSync(canonical).isDirectory()) {
    throw new Error(`Le dossier « ${canonical} » n'existe pas (ou n'est pas un dossier) sur cet appareil.`)
  }
  const res = await fetch(`${params.apiBase}/devices/${encodeURIComponent(params.deviceId)}/roots`, {
    body: JSON.stringify({ rootId: params.root.id }),
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${params.token}`,
      "Content-Type": "application/json",
    },
    method: "PATCH",
    signal: AbortSignal.timeout(15_000),
  })
  const { data } = await readJsonSafely<{ message?: string }>(res, params.apiBase)
  if (!res.ok) {
    throw new Error(data?.message || `Impossible de valider « ${canonical} » (HTTP ${res.status}).`)
  }
}

export const handleDossiers = Effect.fn("cli.dossiers")(function* (input: {
  readonly action: string
  readonly target?: string
  readonly format?: "default" | "json"
  readonly oui?: boolean
  readonly chercher?: boolean
}) {
  const session = yield* ensureCliMaiAuthenticated()
  const apiBase = getMaiCodeApiBase()
  const deviceId = yield* Effect.tryPromise(() => resolveCurrentDeviceId(apiBase, session.token))
  const action = input.action.trim().toLowerCase()

  if (action === "liste" || action === "list") {
    const roots = yield* Effect.tryPromise(() => fetchDeviceRoots(apiBase, deviceId, session.token))
    if (input.format === "json") {
      process.stdout.write(`${JSON.stringify({ apiBase, deviceId, roots }, null, 2)}\n`)
      return
    }
    if (roots.length === 0) {
      process.stdout.write(
        "Aucun dossier autorisé sur cet appareil. Ajoutez-en un avec « mai dossiers ajouter <chemin> » ou « mai dossiers chercher ».\n",
      )
      return
    }
    const pending = roots.filter((r) => r.status === "pending_device_approval")
    process.stdout.write(`Dossiers de cet appareil (${apiBase}) :\n`)
    for (const r of roots) {
      const badge = r.status === "approved" ? "Autorisé" : "En attente de validation locale"
      process.stdout.write(`  • ${r.canonicalPath} (${r.id}) — ${badge}\n`)
    }
    if (pending.length > 0) {
      process.stdout.write(
        `\n${pending.length} demande(s) en attente : exécutez « mai dossiers valider » pour les approuver sur cet appareil.\n`,
      )
    }
    return
  }

  if (action === "chercher" || action === "search" || action === "parcourir" || action === "browse") {
    const baseDir = input.target ? path.resolve(input.target) : process.cwd()
    if (!fs.existsSync(baseDir) || !fs.statSync(baseDir).isDirectory()) {
      return yield* Effect.fail(new Error(`Le dossier de départ « ${baseDir} » est introuvable.`))
    }

    if (input.format === "json" || !process.stdin.isTTY || !process.stdout.isTTY) {
      const subdirs = listSafeSubdirectories(canonicalizePath(baseDir))
      if (input.format === "json") {
        process.stdout.write(`${JSON.stringify({ base: canonicalizePath(baseDir), directories: subdirs }, null, 2)}\n`)
        return
      }
      process.stdout.write(`Sous-dossiers autorisables dans ${canonicalizePath(baseDir)} :\n`)
      for (const dir of subdirs) {
        process.stdout.write(`  • ${dir.fullPath}\n`)
      }
      return
    }

    const chosen = yield* Effect.tryPromise(() => pickDirectoryInteractively(baseDir))
    if (!chosen) {
      process.stdout.write("Sélection annulée.\n")
      return
    }
    const shouldAdd = input.oui
      ? true
      : yield* Effect.tryPromise(() =>
          confirm({
            initialValue: true,
            message: `Autoriser « ${chosen} » sur cet appareil ?`,
          }),
        )
    if (isCancel(shouldAdd) || !shouldAdd) {
      process.stdout.write("Autorisation annulée.\n")
      return
    }
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/devices/${encodeURIComponent(deviceId)}/roots`, {
        body: JSON.stringify({ path: chosen }),
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${session.token}`,
          "Content-Type": "application/json",
        },
        method: "POST",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    const { data } = yield* Effect.tryPromise(() => readJsonSafely<{ message?: string }>(res, apiBase))
    if (!res.ok) {
      return yield* Effect.fail(new Error(data?.message || `Impossible d'autoriser ce dossier (HTTP ${res.status}).`))
    }
    process.stdout.write(`Dossier autorisé ajouté : ${chosen}\n`)
    return
  }

  if (action === "ajouter" || action === "add") {
    let rawPath: string
    if (input.chercher && process.stdin.isTTY && process.stdout.isTTY) {
      const start = input.target ? path.resolve(input.target) : os.homedir()
      const chosen = yield* Effect.tryPromise(() => pickDirectoryInteractively(start))
      if (!chosen) {
        process.stdout.write("Sélection annulée.\n")
        return
      }
      rawPath = chosen
    } else {
      rawPath = input.target ? path.resolve(input.target) : process.cwd()
    }

    const canonical = canonicalizePath(rawPath)
    if (isBlockedSensitiveLocalPath(canonical)) {
      return yield* Effect.fail(
        new Error(
          "Ce dossier appartient à la liste d'interdiction de sécurité (CLI-D28) et ne peut jamais être autorisé.",
        ),
      )
    }
    if (!fs.existsSync(canonical) || !fs.statSync(canonical).isDirectory()) {
      return yield* Effect.fail(new Error(`Le dossier « ${canonical} » n'existe pas sur cet appareil.`))
    }
    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/devices/${encodeURIComponent(deviceId)}/roots`, {
        body: JSON.stringify({ path: canonical }),
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${session.token}`,
          "Content-Type": "application/json",
        },
        method: "POST",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    const { data } = yield* Effect.tryPromise(() => readJsonSafely<{ message?: string }>(res, apiBase))
    if (!res.ok) {
      return yield* Effect.fail(new Error(data?.message || `Impossible d'autoriser ce dossier (HTTP ${res.status}).`))
    }
    process.stdout.write(`Dossier autorisé ajouté : ${canonical}\n`)
    return
  }

  if (action === "valider" || action === "approve") {
    const roots = yield* Effect.tryPromise(() => fetchDeviceRoots(apiBase, deviceId, session.token))
    const pending = roots.filter((r) => r.status === "pending_device_approval")

    if (input.target) {
      const trimmedTarget = input.target.trim()
      const resolvedTargetPath = (() => {
        try {
          return canonicalizePath(path.resolve(trimmedTarget))
        } catch {
          return null
        }
      })()
      const matched = pending.find(
        (r) =>
          r.id === trimmedTarget ||
          r.canonicalPath === trimmedTarget ||
          (resolvedTargetPath !== null && r.canonicalPath === resolvedTargetPath),
      )

      if (!matched) {
        const alreadyApproved = roots.find(
          (r) =>
            r.status === "approved" &&
            (r.id === trimmedTarget ||
              r.canonicalPath === trimmedTarget ||
              (resolvedTargetPath !== null && r.canonicalPath === resolvedTargetPath)),
        )
        if (alreadyApproved) {
          process.stdout.write(`Le dossier « ${alreadyApproved.canonicalPath} » est déjà autorisé.\n`)
          return
        }
        return yield* Effect.fail(
          new Error(
            `Aucune demande en attente ne correspond à « ${trimmedTarget} » sur cet appareil (API : ${apiBase}). Exécutez « mai dossiers liste » pour voir les demandes actives.`,
          ),
        )
      }

      yield* Effect.tryPromise(() =>
        approveSingleRootOnServer({ apiBase, deviceId, root: matched, token: session.token }),
      )
      process.stdout.write(`Dossier autorisé validé localement : ${matched.canonicalPath}\n`)
      return
    }

    if (pending.length === 0) {
      if (input.format === "json") {
        process.stdout.write(`${JSON.stringify({ apiBase, approved: [], deviceId, pending: [] }, null, 2)}\n`)
        return
      }
      process.stdout.write(`Aucune demande de dossier en attente de validation sur cet appareil (API : ${apiBase}).\n`)
      return
    }

    let selected: DeviceRootEntry[] = []
    if (input.oui) {
      selected = pending
    } else if (process.stdin.isTTY && process.stdout.isTTY) {
      if (pending.length === 1) {
        const only = pending[0]!
        const ok = yield* Effect.tryPromise(() =>
          confirm({
            initialValue: true,
            message: `Valider l'autorisation locale du dossier « ${only.canonicalPath} » (${only.id}) ?`,
          }),
        )
        if (isCancel(ok) || !ok) {
          process.stdout.write("Validation annulée.\n")
          return
        }
        selected = [only]
      } else {
        const chosenIds = yield* Effect.tryPromise(() =>
          multiselect({
            message: "Sélectionnez les dossiers en attente à autoriser sur cet appareil :",
            options: pending.map((r) => ({
              hint: r.id,
              label: r.canonicalPath,
              value: r.id,
            })),
            required: false,
          }),
        )
        if (isCancel(chosenIds) || !Array.isArray(chosenIds) || chosenIds.length === 0) {
          process.stdout.write("Validation annulée.\n")
          return
        }
        const chosenSet = new Set(chosenIds)
        selected = pending.filter((r) => chosenSet.has(r.id))
      }
    } else {
      if (input.format === "json") {
        process.stdout.write(`${JSON.stringify({ apiBase, deviceId, pending }, null, 2)}\n`)
        return
      }
      process.stdout.write("Demandes de dossiers en attente sur cet appareil :\n")
      for (const r of pending) {
        process.stdout.write(`  • ${r.canonicalPath} (${r.id})\n`)
      }
      process.stdout.write(
        "Exécutez « mai dossiers valider <id-ou-chemin> » ou « mai dossiers valider --oui » pour valider.\n",
      )
      return
    }

    const approvedPaths: string[] = []
    for (const root of selected) {
      yield* Effect.tryPromise(() => approveSingleRootOnServer({ apiBase, deviceId, root, token: session.token }))
      approvedPaths.push(root.canonicalPath)
    }

    if (input.format === "json") {
      process.stdout.write(`${JSON.stringify({ apiBase, approved: approvedPaths, deviceId }, null, 2)}\n`)
      return
    }
    for (const p of approvedPaths) {
      process.stdout.write(`✓ Dossier autorisé validé localement : ${p}\n`)
    }
    return
  }

  if (action === "retirer" || action === "remove") {
    if (!input.target) {
      return yield* Effect.fail(new Error("Usage : mai dossiers retirer <id-racine-ou-chemin>"))
    }
    const roots = yield* Effect.tryPromise(() => fetchDeviceRoots(apiBase, deviceId, session.token))
    const trimmedTarget = input.target.trim()
    const matched = roots.find((r) => r.id === trimmedTarget || r.canonicalPath === trimmedTarget)
    const rootId = matched?.id ?? trimmedTarget

    const res = yield* Effect.tryPromise(() =>
      fetch(`${apiBase}/devices/${encodeURIComponent(deviceId)}/roots?rootId=${encodeURIComponent(rootId)}`, {
        headers: { Accept: "application/json", Authorization: `Bearer ${session.token}` },
        method: "DELETE",
        signal: AbortSignal.timeout(15_000),
      }),
    )
    const { data } = yield* Effect.tryPromise(() => readJsonSafely<{ message?: string }>(res, apiBase))
    if (!res.ok) {
      return yield* Effect.fail(new Error(data?.message || `Impossible de retirer ce dossier (HTTP ${res.status}).`))
    }
    process.stdout.write("Dossier autorisé retiré. Les fichiers sur votre disque restent intacts.\n")
    return
  }

  return yield* Effect.fail(
    new Error(`Sous-commande inconnue « ${input.action} ». Utilisez : liste, ajouter, chercher, valider ou retirer.`),
  )
})
