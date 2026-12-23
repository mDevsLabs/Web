import { For, Show, createMemo, createSignal, onMount } from "solid-js"
import { useClient } from "../context/client"
import { useData } from "../context/data"
import { useLocation } from "../context/location"
import { useTheme } from "../context/theme"
import { DialogHeader, DialogLayout } from "../ui/dialog"
import { DialogPrompt } from "../ui/dialog-prompt"
import { DialogSelect, type DialogSelectOption } from "../ui/dialog-select"
import { useToast } from "../ui/toast"
import { errorMessage } from "../util/error"

type AuthorizedRootItem = {
  id: string
  label?: string | null
  canonicalPath?: string
  path?: string
  status: string
}

type DeviceItem = {
  id: string
  name: string
  platform: string
  arch?: string
  cliVersion: string
  fingerprint?: string
  fingerprintShort?: string
  availabilityMode: "background_service" | "cli_open_only" | "cli_only"
  status?: "online" | "cli_open_only" | "offline"
  presence?: "online" | "cli_only" | "cli_open_only" | "offline"
  lastSeenAt: string | null
  roots?: AuthorizedRootItem[]
}

type DirectoryListing = {
  base: string
  home: string
  parent: string | null
  truncated: boolean
  directories: Array<{ name: string; path: string }>
}

function resolvePresence(device: DeviceItem): "online" | "cli_open_only" | "offline" {
  const raw = device.status ?? device.presence ?? "offline"
  if (raw === "online") return "online"
  if (raw === "cli_open_only" || raw === "cli_only") return "cli_open_only"
  return "offline"
}

function presenceLabel(presence: "online" | "cli_open_only" | "offline"): string {
  if (presence === "online") return "En ligne"
  if (presence === "cli_open_only") return "CLI ouvert seulement"
  return "Hors ligne"
}

function availabilityLabel(mode: DeviceItem["availabilityMode"]): string {
  return mode === "background_service" ? "Service d'arrière-plan" : "CLI ouvert seulement"
}

function rootDisplayPath(root: AuthorizedRootItem): string {
  return root.canonicalPath ?? root.path ?? ""
}

function matchesCurrentDevice(
  device: DeviceItem,
  currentDeviceId: string | null,
  currentFingerprint: string | null,
): boolean {
  if (currentDeviceId && device.id === currentDeviceId) return true
  if (!currentFingerprint) return false
  const fp = currentFingerprint.trim().toLowerCase()
  if (device.fingerprint && device.fingerprint.trim().toLowerCase() === fp) return true
  if (device.fingerprintShort) {
    const prefix = device.fingerprintShort
      .replace(/…|\.\.\.$/g, "")
      .trim()
      .toLowerCase()
    return prefix.length >= 8 && fp.startsWith(prefix)
  }
  return false
}

export function DialogDevices() {
  const client = useClient()
  const data = useData()
  const location = useLocation()
  const theme = useTheme().surface("dialog")
  const toast = useToast()

  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<string | null>(null)
  const [devices, setDevices] = createSignal<DeviceItem[]>([])
  const [limit, setLimit] = createSignal(5)
  const [currentFingerprint, setCurrentFingerprint] = createSignal<string | null>(null)
  const [currentDeviceId, setCurrentDeviceId] = createSignal<string | null>(null)
  const [authorizing, setAuthorizing] = createSignal(false)
  const [registering, setRegistering] = createSignal(false)
  const [approvingRootId, setApprovingRootId] = createSignal<string | null>(null)

  // Mode renommage d'un appareil via DialogPrompt
  const [renamingDevice, setRenamingDevice] = createSignal<DeviceItem | null>(null)
  const [renamingBusy, setRenamingBusy] = createSignal(false)

  // Mode recherche / navigation des dossiers locaux via DialogSelect
  const [browsingDirs, setBrowsingDirs] = createSignal(false)
  const [dirListing, setDirListing] = createSignal<DirectoryListing | null>(null)
  const [dirLoading, setDirLoading] = createSignal(false)

  const currentDir = () => location.ref?.directory ?? data.location.default().directory

  const buildHeaders = (withJson = false, closeConnection = false) => {
    const headers = new Headers(client.headers)
    headers.set("Accept", "application/json")
    if (withJson) headers.set("Content-Type", "application/json")
    if (closeConnection) headers.set("Connection", "close")
    return headers
  }

  const baseUrl = () => (client.url ?? "").replace(/\/+$/, "")

  /**
   * Appelle une route locale `/mai-auth/*` avec un essai supplémentaire sur nouvelle
   * connexion TCP (`Connection: close`) en cas de coupure keep-alive ou redémarrage
   * transitoire du service d'arrière-plan.
   */
  const requestLocal = async <T extends Record<string, unknown>>(
    pathname: string,
    init: { method?: string; body?: Record<string, unknown> } = {},
  ): Promise<{
    ok: boolean
    status: number
    emptyBody: boolean
    networkError?: string
    payload: T & { ok?: boolean; message?: string }
  }> => {
    const base = baseUrl()
    if (!base) {
      return {
        emptyBody: true,
        networkError: "Serveur local mAI indisponible.",
        ok: false,
        payload: { ok: false, message: "Serveur local mAI indisponible." } as T & { ok?: boolean; message?: string },
        status: 0,
      }
    }

    const serializedBody = init.body === undefined ? undefined : JSON.stringify(init.body)
    let lastError: unknown

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`${base}${pathname}`, {
          body: serializedBody,
          headers: buildHeaders(serializedBody !== undefined, attempt > 0),
          method: init.method ?? "GET",
          signal: AbortSignal.timeout(20_000),
        })
        const rawText = await res.text().catch(() => "")
        const trimmed = rawText.trim()
        let parsed: Record<string, unknown> = {}
        if (trimmed) {
          try {
            const json = JSON.parse(trimmed) as unknown
            if (json && typeof json === "object" && !Array.isArray(json)) {
              parsed = json as Record<string, unknown>
            }
          } catch {
            parsed = {}
          }
        }
        return {
          emptyBody: !trimmed,
          ok: res.ok && parsed.ok !== false,
          payload: parsed as T & { ok?: boolean; message?: string },
          status: res.status,
        }
      } catch (err) {
        lastError = err
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 250))
        }
      }
    }

    const detail = errorMessage(lastError)
    return {
      emptyBody: true,
      networkError: detail,
      ok: false,
      payload: { ok: false, message: detail } as T & { ok?: boolean; message?: string },
      status: 0,
    }
  }

  const loadDevices = async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await requestLocal<{
        devices?: DeviceItem[]
        limit?: number
        currentFingerprint?: string
        currentDeviceId?: string | null
      }>("/mai-auth/devices")
      const payload = result.payload
      if (payload.currentFingerprint) setCurrentFingerprint(payload.currentFingerprint)
      if (typeof payload.currentDeviceId === "string" || payload.currentDeviceId === null) {
        setCurrentDeviceId(payload.currentDeviceId)
      }
      if (result.networkError) {
        setError(`Serveur local ou registre d'appareils mAI injoignable (${result.networkError}).`)
        setDevices([])
      } else if (!result.ok) {
        setError(payload.message ?? `Impossible de charger vos appareils (HTTP ${result.status}).`)
        setDevices([])
      } else {
        setDevices(Array.isArray(payload.devices) ? payload.devices : [])
        if (typeof payload.limit === "number") setLimit(payload.limit)
      }
    } finally {
      setLoading(false)
    }
  }

  const loadDirectoryListing = async (targetBase?: string) => {
    setDirLoading(true)
    try {
      const qs = new URLSearchParams()
      if (targetBase) qs.set("base", targetBase)
      const suffix = qs.toString() ? `?${qs.toString()}` : ""
      const result = await requestLocal<Partial<DirectoryListing>>(`/mai-auth/fs/directories${suffix}`)
      const payload = result.payload
      if (result.networkError) {
        toast.show({
          variant: "error",
          message: `Impossible d'interroger les dossiers locaux : ${result.networkError}`,
        })
        return
      }
      if (!result.ok || !payload.base) {
        const staleHint =
          result.status === 404 && result.emptyBody
            ? "Le service local est obsolète : relancez « mai service restart » puis réessayez."
            : undefined
        toast.show({
          variant: "error",
          message: payload.message ?? staleHint ?? `Impossible de parcourir ce dossier (HTTP ${result.status}).`,
        })
        return
      }
      setDirListing({
        base: payload.base,
        directories: Array.isArray(payload.directories) ? payload.directories : [],
        home: payload.home ?? payload.base,
        parent: payload.parent ?? null,
        truncated: Boolean(payload.truncated),
      })
    } finally {
      setDirLoading(false)
    }
  }

  onMount(() => {
    void loadDevices()
  })

  const currentDevice = () => devices().find((d) => matchesCurrentDevice(d, currentDeviceId(), currentFingerprint()))

  const currentDirAuthorized = () => {
    const dir = currentDir()
    const dev = currentDevice()
    if (!dir || !dev?.roots) return false
    return dev.roots.some((r) => {
      const p = rootDisplayPath(r)
      return r.status === "approved" && p && (dir === p || dir.startsWith(`${p}/`))
    })
  }

  const registerThisDevice = async () => {
    if (registering()) return
    setRegistering(true)
    try {
      const result = await requestLocal("/mai-auth/devices/register", {
        body: {},
        method: "POST",
      })
      if (result.networkError) {
        toast.show({
          variant: "error",
          message: `Erreur réseau lors de l'enregistrement de cet appareil : ${result.networkError}`,
        })
      } else if (!result.ok) {
        toast.show({
          variant: "error",
          message: result.payload.message ?? `Impossible d'enregistrer cet appareil (HTTP ${result.status}).`,
        })
      } else {
        toast.show({ variant: "success", message: "Appareil enregistré sur votre compte mAI." })
        await loadDevices()
      }
    } finally {
      setRegistering(false)
    }
  }

  const authorizeDirectory = async (dirPath: string) => {
    const dev = currentDevice()
    if (!dev || !dirPath || authorizing()) return
    setAuthorizing(true)
    try {
      const result = await requestLocal("/mai-auth/devices/roots", {
        body: { deviceId: dev.id, path: dirPath },
        method: "POST",
      })
      if (result.networkError) {
        toast.show({
          variant: "error",
          message: `Erreur réseau lors de l'autorisation du dossier : ${result.networkError}`,
        })
      } else if (!result.ok) {
        toast.show({
          variant: "error",
          message: result.payload.message ?? `Impossible d'autoriser ce dossier (HTTP ${result.status}).`,
        })
      } else {
        toast.show({ variant: "success", message: `Racine autorisée : ${dirPath}` })
        setBrowsingDirs(false)
        await loadDevices()
      }
    } finally {
      setAuthorizing(false)
    }
  }

  const approvePendingRoot = async (device: DeviceItem, root: AuthorizedRootItem) => {
    if (approvingRootId()) return
    setApprovingRootId(root.id)
    const rootPath = rootDisplayPath(root)
    try {
      let result = await requestLocal("/mai-auth/devices/roots/approve", {
        body: {
          deviceId: device.id,
          path: rootPath,
          rootId: root.id,
        },
        method: "POST",
      })

      // Compatibilité avec un service local déjà démarré avant l'ajout de la route dédiée :
      // POST /mai-auth/devices/roots approuve également une demande en attente sur le même chemin.
      if (result.status === 404 && result.emptyBody && rootPath) {
        result = await requestLocal("/mai-auth/devices/roots", {
          body: {
            deviceId: device.id,
            path: rootPath,
          },
          method: "POST",
        })
      }

      if (result.networkError) {
        toast.show({
          variant: "error",
          message: `Erreur réseau lors de la validation du dossier : ${result.networkError}`,
        })
      } else if (!result.ok) {
        toast.show({
          variant: "error",
          message: result.payload.message ?? `Impossible de valider ce dossier (HTTP ${result.status}).`,
        })
      } else {
        toast.show({
          variant: "success",
          message: `Demande validée localement : ${rootPath}`,
        })
        await loadDevices()
      }
    } finally {
      setApprovingRootId(null)
    }
  }

  const submitRename = async (device: DeviceItem, rawNextName: string) => {
    const nextName = rawNextName.trim().slice(0, 80)
    if (!nextName || renamingBusy()) return
    setRenamingBusy(true)
    try {
      const result = await requestLocal(`/mai-auth/devices/${encodeURIComponent(device.id)}`, {
        body: { name: nextName },
        method: "PATCH",
      })
      if (result.networkError) {
        toast.show({
          variant: "error",
          message: `Erreur réseau lors du renommage : ${result.networkError}`,
        })
      } else if (!result.ok) {
        const staleHint =
          result.status === 404 && result.emptyBody
            ? "Le service local est obsolète : relancez « mai service restart » puis réessayez."
            : undefined
        toast.show({
          variant: "error",
          message:
            result.payload.message ?? staleHint ?? `Impossible de renommer cet appareil (HTTP ${result.status}).`,
        })
      } else {
        toast.show({ variant: "success", message: `Appareil renommé en « ${nextName} ».` })
        setRenamingDevice(null)
        await loadDevices()
      }
    } finally {
      setRenamingBusy(false)
    }
  }

  const openDirectoryBrowser = () => {
    setBrowsingDirs(true)
    void loadDirectoryListing(currentDir())
  }

  const directoryOptions = createMemo<DialogSelectOption<string>[]>(() => {
    const listing = dirListing()
    if (!listing) return []
    const items: DialogSelectOption<string>[] = [
      {
        category: "Actions",
        description: listing.base,
        title: "✓ Autoriser ce dossier",
        value: `authorize:${listing.base}`,
      },
    ]
    if (listing.parent) {
      items.push({
        category: "Navigation",
        description: listing.parent,
        title: "↑ Dossier parent (..)",
        value: `open:${listing.parent}`,
      })
    }
    if (listing.base !== listing.home) {
      items.push({
        category: "Navigation",
        description: listing.home,
        title: "⌂ Dossier personnel",
        value: `open:${listing.home}`,
      })
    }
    for (const dir of listing.directories) {
      items.push({
        category: "Sous-dossiers",
        description: dir.path,
        title: `📁 ${dir.name}/`,
        value: `open:${dir.path}`,
      })
    }
    items.push({
      category: "Actions",
      title: "← Retour à la liste des appareils",
      value: "cancel",
    })
    return items
  })

  const presenceColor = (presence: "online" | "cli_open_only" | "offline") => {
    if (presence === "online") return theme.text.feedback.success.base
    if (presence === "cli_open_only") return theme.text.feedback.warning.base
    return theme.text.muted
  }

  return (
    <Show
      when={!renamingDevice()}
      fallback={
        <DialogPrompt
          busy={renamingBusy()}
          busyText="Enregistrement du nom…"
          onCancel={() => setRenamingDevice(null)}
          onConfirm={(value) => {
            const target = renamingDevice()
            if (target) void submitRename(target, value)
          }}
          placeholder="Nouveau nom de l'appareil"
          subtitle={`Nom actuel : ${renamingDevice()?.name ?? ""}`}
          title="Renommer l'appareil"
          validate={(value) => {
            const clean = value.trim()
            if (!clean) return "Le nom ne peut pas être vide."
            if (clean.length > 80) return "Maximum 80 caractères."
            return undefined
          }}
          value={renamingDevice()?.name ?? ""}
        />
      }
    >
      <Show
        when={!browsingDirs()}
        fallback={
          <DialogSelect<string>
            description={
              dirLoading()
                ? "Chargement des dossiers…"
                : `Dossier courant : ${dirListing()?.base ?? currentDir()} (tapez pour filtrer)`
            }
            onCancel={() => setBrowsingDirs(false)}
            onSelect={(option) => {
              const val = option.value
              if (val === "cancel") {
                setBrowsingDirs(false)
                return
              }
              if (val.startsWith("authorize:")) {
                void authorizeDirectory(val.slice("authorize:".length))
                return
              }
              if (val.startsWith("open:")) {
                void loadDirectoryListing(val.slice("open:".length))
              }
            }}
            options={directoryOptions()}
            placeholder="Rechercher un dossier à autoriser…"
            title="Parcourir les dossiers locaux"
          />
        }
      >
        <DialogLayout header={<DialogHeader title="Appareils & dossiers autorisés" />}>
          <box flexDirection="column" gap={1}>
            <text fg={theme.text.muted} wrapMode="word">
              Dossier courant : <span style={{ fg: theme.text.base }}>{currentDir()}</span>
            </text>

            <Show when={!loading()} fallback={<text fg={theme.text.muted}>Chargement des appareils mAI…</text>}>
              <Show
                when={!error()}
                fallback={
                  <text fg={theme.text.feedback.warning.base} wrapMode="word">
                    {error()}
                  </text>
                }
              >
                <text fg={theme.text.base}>
                  <b>
                    {devices().length} / {limit()}
                  </b>{" "}
                  appareil{devices().length > 1 ? "s" : ""} enregistré{devices().length > 1 ? "s" : ""}
                </text>

                <Show
                  when={devices().length > 0}
                  fallback={
                    <text fg={theme.text.muted} wrapMode="word">
                      Aucun appareil enregistré pour le moment. Cliquez ci-dessous ou reconnectez-vous avec « mai login
                      » pour enregistrer cette machine.
                    </text>
                  }
                >
                  <box flexDirection="column" gap={1}>
                    <For each={devices()}>
                      {(device) => {
                        const isHere = matchesCurrentDevice(device, currentDeviceId(), currentFingerprint())
                        const presence = resolvePresence(device)
                        const approvedRoots = (device.roots ?? []).filter((r) => r.status === "approved")
                        const pendingRoots = (device.roots ?? []).filter((r) => r.status === "pending_device_approval")
                        return (
                          <box flexDirection="column">
                            <box flexDirection="row" gap={1}>
                              <text flexShrink={0} style={{ fg: presenceColor(presence) }}>
                                ●
                              </text>
                              <text fg={theme.text.base} wrapMode="word">
                                <b>{device.name}</b>
                                {isHere ? " (cet appareil)" : ""}{" "}
                                <span style={{ fg: theme.text.muted }}>
                                  — {presenceLabel(presence)} · {availabilityLabel(device.availabilityMode)} · v
                                  {device.cliVersion}
                                </span>
                              </text>
                              <box
                                onMouseUp={(event) => {
                                  event.stopPropagation()
                                  setRenamingDevice(device)
                                }}
                              >
                                <text fg={theme.text.feedback.info.base}>[Renommer]</text>
                              </box>
                            </box>
                            <Show
                              when={approvedRoots.length > 0 || pendingRoots.length > 0}
                              fallback={
                                <text fg={theme.text.muted}>
                                  {"  "}Aucune racine autorisée (accès distant bloqué par défaut)
                                </text>
                              }
                            >
                              <For each={approvedRoots}>
                                {(root) => (
                                  <text fg={theme.text.muted} wrapMode="word">
                                    {"  "}↳ {rootDisplayPath(root)}
                                  </text>
                                )}
                              </For>
                              <For each={pendingRoots}>
                                {(root) => (
                                  <box flexDirection="row" gap={1}>
                                    <text fg={theme.text.feedback.warning.base} wrapMode="word">
                                      {"  "}⏳ {rootDisplayPath(root)} (en attente)
                                    </text>
                                    <Show when={isHere}>
                                      <box
                                        onMouseUp={(event) => {
                                          event.stopPropagation()
                                          void approvePendingRoot(device, root)
                                        }}
                                      >
                                        <text fg={theme.text.feedback.success.base}>
                                          {approvingRootId() === root.id ? "[Validation…]" : "[Valider]"}
                                        </text>
                                      </box>
                                    </Show>
                                  </box>
                                )}
                              </For>
                            </Show>
                          </box>
                        )
                      }}
                    </For>
                  </box>
                </Show>

                <Show when={!currentDevice()}>
                  <box
                    onMouseUp={() => {
                      void registerThisDevice()
                    }}
                  >
                    <text fg={theme.text.feedback.success.base} wrapMode="word">
                      {registering()
                        ? "Enregistrement de cet appareil…"
                        : "[Cliquer ici pour enregistrer cet appareil maintenant]"}
                    </text>
                  </box>
                </Show>

                <Show when={currentDevice() && !currentDirAuthorized()}>
                  <box
                    onMouseUp={() => {
                      void authorizeDirectory(currentDir())
                    }}
                  >
                    <text fg={theme.text.feedback.success.base} wrapMode="word">
                      {authorizing()
                        ? "Autorisation en cours…"
                        : "[Cliquer ici pour autoriser le dossier courant sur cet appareil]"}
                    </text>
                  </box>
                </Show>

                <Show when={currentDevice()}>
                  <box onMouseUp={openDirectoryBrowser}>
                    <text fg={theme.text.feedback.info.base} wrapMode="word">
                      [Chercher et parcourir un dossier à autoriser sur cet appareil]
                    </text>
                  </box>
                </Show>

                <text fg={theme.text.muted} wrapMode="word">
                  Commandes : « mai appareils liste|renommer|révoquer » · « mai dossiers
                  chercher|ajouter|valider|retirer »
                </text>
              </Show>
            </Show>
          </box>
        </DialogLayout>
      </Show>
    </Show>
  )
}
