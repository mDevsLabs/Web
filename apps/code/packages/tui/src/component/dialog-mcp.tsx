import { createEffect, createMemo, createSignal, onMount, Show } from "solid-js"
import { useData } from "../context/data"
import { useClient } from "../context/client"
import { pipe, sortBy } from "remeda"
import { DialogSelect, type DialogSelectOption } from "../ui/dialog-select"
import { useDialog } from "../ui/dialog"
import { useTheme } from "../context/theme"
import { TextAttributes } from "@opentui/core"
import type { McpServer } from "@mdevs/mai-client"
import { useToast } from "../ui/toast"
import { DialogErrorDetails } from "./dialog-error-details"
import { DialogIntegration } from "./dialog-integration"
import { openMaiCredentialWizard } from "./dialog-mai-credentials"
import { useLocation } from "../context/location"
import {
  createMaiExtensionsClient,
  type MaiMcpTemplateItem,
  type MaiMcpTemplatesSnapshot,
} from "../util/mai-extensions"

function statusError(status: McpServer["status"]) {
  if (status.status === "failed" || status.status === "needs_auth") return status.error
  return undefined
}

function Status(props: { status: McpServer["status"]; loading: boolean }) {
  if (props.loading || props.status.status === "pending") {
    return <>Connexion…</>
  }
  if (props.status.status === "connected") {
    return <span style={{ attributes: TextAttributes.BOLD }}>Connecté ✓</span>
  }
  if (props.status.status === "failed") {
    return <>Échec !</>
  }
  if (props.status.status === "needs_auth") {
    return <>Connexion requise →</>
  }
  return <>Désactivé ○</>
}

const TEMPLATE_PREFIX = "mai-tpl:"
const CONNECT_MAI_VALUE = "__mai_connect__"
const RETRY_MAI_VALUE = "__mai_retry__"

export function DialogMcp(props: { initialServer?: string; details?: boolean } = {}) {
  const data = useData()
  const dialog = useDialog()
  const client = useClient()
  const location = useLocation()
  const toast = useToast()
  const theme = useTheme().surface("dialog")
  const maiApi = createMaiExtensionsClient(client)
  const current = () => location.ref ?? data.location.default()
  const servers = createMemo(() =>
    pipe(
      data.location.mcp.server.list(current()) ?? [],
      sortBy((server) => server.name),
    ),
  )
  const initial = props.initialServer ? servers().find((server) => server.name === props.initialServer) : undefined
  const [focused, setFocused] = createSignal<string | undefined>(props.initialServer)
  const [detail, setDetail] = createSignal<McpServer | undefined>(
    props.details && initial?.status.status === "failed" ? initial : undefined,
  )
  const [loading, setLoading] = createSignal<ReadonlySet<string>>(new Set())
  const [maiSnapshot, setMaiSnapshot] = createSignal<MaiMcpTemplatesSnapshot | undefined>()
  const [maiUnauthenticated, setMaiUnauthenticated] = createSignal(false)
  const [maiError, setMaiError] = createSignal<string | undefined>()

  const syncLocalServers = () => {
    void data.location.mcp.server.sync(current()).catch(() => undefined)
  }

  const refreshMaiCatalog = async () => {
    if (!maiApi.canQuery()) return
    const res = await maiApi.fetchMcpTemplates()
    if (res.ok) {
      setMaiSnapshot(res.data)
      setMaiUnauthenticated(false)
      setMaiError(
        res.data.fallback
          ? (res.data.fallbackReason ?? "Catalogue local affiché (synchronisation distante indisponible).")
          : undefined,
      )
      return
    }
    setMaiUnauthenticated(res.unauthenticated)
    setMaiError(res.unauthenticated ? undefined : res.message)
    const catalog = await maiApi.fetchCatalog()
    if (catalog.ok && catalog.data.ok) {
      setMaiSnapshot(catalog.data.mcpTemplates)
      return
    }
    setMaiSnapshot(undefined)
  }

  onMount(() => {
    void refreshMaiCatalog()
  })

  const setBusy = (key: string, active: boolean) => {
    setLoading((prev) => {
      const next = new Set(prev)
      if (active) next.add(key)
      else next.delete(key)
      return next
    })
  }

  const statusColor = (status: McpServer["status"]) => {
    if (status.status === "connected") return theme.text.feedback.success.base
    if (status.status === "failed") return theme.text.feedback.error.base
    if (status.status === "needs_auth") return theme.text.feedback.warning.base
    return theme.text.muted
  }

  createEffect(() => {
    if (focused()) return
    const first = servers()[0]
    if (first) setFocused(first.name)
  })

  const options = createMemo<DialogSelectOption<string>[]>(() => {
    const loadingMcp = loading()
    const hasMaiSection = Boolean(maiSnapshot()?.templates.length || maiUnauthenticated())
    const localOptions: DialogSelectOption<string>[] = servers().map((server) => {
      const pending = loadingMcp.has(server.name) || server.status.status === "pending"
      return {
        value: server.name,
        title: server.name,
        ...(hasMaiSection ? { category: "Serveurs configurés" } : {}),
        footer: <Status status={server.status} loading={pending} />,
        footerColor: pending ? theme.text.muted : statusColor(server.status),
      }
    })

    const connectOptions: DialogSelectOption<string>[] = [
      ...(maiUnauthenticated() && maiApi.canQuery()
        ? [
            {
              value: CONNECT_MAI_VALUE,
              title: "Connecter votre compte mAI Web",
              category: "Catalogue MCP mAI",
              footer: "Ouvrir la connexion",
              footerColor: theme.text.feedback.info.base,
            } satisfies DialogSelectOption<string>,
          ]
        : []),
      ...(maiError()
        ? [
            {
              value: RETRY_MAI_VALUE,
              title: "Synchronisation distante indisponible",
              category: "Catalogue MCP mAI",
              footer: maiError(),
              footerColor: theme.text.feedback.warning.base,
            } satisfies DialogSelectOption<string>,
          ]
        : []),
    ]

    const snap = maiSnapshot()
    if (!snap) return [...localOptions, ...connectOptions]

    const templateOptions: DialogSelectOption<string>[] = snap.templates.map((tpl) => {
      const key = `${TEMPLATE_PREFIX}${tpl.id}`
      const summary = snap.servers.find((s) => s.templateId === tpl.id || s.id === tpl.installedServerId)
      const busy = loadingMcp.has(key)
      let footerText = "Disponible"
      let color = theme.text.muted

      if (busy) {
        footerText = "Synchronisation…"
      } else if (!tpl.tierAllowed) {
        footerText = `Forfait ${tpl.minTier}`
      } else if (tpl.installed && (tpl.missingRequiredCredentials || summary?.missingRequiredCredentials)) {
        footerText = "Config. requise !"
        color = theme.text.feedback.warning.base
      } else if (tpl.installed) {
        footerText = tpl.enabled ? "Activé ✓" : "Désactivé ○"
        color = tpl.enabled ? theme.text.feedback.success.base : theme.text.muted
      } else if (tpl.authType === "oauth2") {
        footerText = "Catalogue · OAuth web"
        color = theme.text.feedback.info.base
      } else if (tpl.authType === "none") {
        footerText = "Catalogue · 1 clic"
        color = theme.text.feedback.info.base
      } else {
        footerText = "Catalogue · Clé requise"
        color = theme.text.feedback.info.base
      }

      return {
        value: key,
        title: `${tpl.name} (${tpl.categoryLabel})`,
        category: "Catalogue MCP mAI",
        searchText: `${tpl.name} ${tpl.description} ${tpl.categoryLabel} ${tpl.id}`,
        footer: footerText,
        footerColor: color,
      }
    })

    return [...localOptions, ...connectOptions, ...templateOptions]
  })

  const focusedServer = createMemo(() => servers().find((server) => server.name === focused()))
  const focusedTemplate = createMemo<MaiMcpTemplateItem | undefined>(() => {
    const val = focused()
    if (!val?.startsWith(TEMPLATE_PREFIX)) return undefined
    const id = val.slice(TEMPLATE_PREFIX.length)
    return maiSnapshot()?.templates.find((tpl) => tpl.id === id)
  })

  const toggleTitle = createMemo(() => {
    if (focused() === CONNECT_MAI_VALUE) return "se connecter"
    const tpl = focusedTemplate()
    if (tpl) {
      if (!tpl.installed) return "installer"
      return tpl.enabled ? "désactiver" : "activer"
    }
    const status = focusedServer()?.status.status
    if (status === "connected") return "déconnecter"
    if (status === "failed") return "réessayer"
    if (status === "needs_auth") return "se connecter"
    return "connecter"
  })

  const focusedError = createMemo(() => {
    const server = focusedServer()
    // Enter lance la connexion OAuth pour les intégrations nécessitant une authentification.
    if (server?.status.status === "needs_auth" && server.integrationID) return undefined
    return server ? statusError(server.status) : undefined
  })

  const openMaiConnect = () => {
    dialog.replace(() => <DialogIntegration onConnected={() => dialog.replace(() => <DialogMcp />)} />)
  }

  const promptTemplateCredentials = (tpl: MaiMcpTemplateItem, mode: "install" | "update") => {
    const reopen = () => dialog.replace(() => <DialogMcp />)
    openMaiCredentialWizard({
      dialog,
      title: mode === "install" ? `Installer ${tpl.name}` : `Configurer ${tpl.name}`,
      subtitle: tpl.setupInstructions[0] ?? tpl.description,
      fields: tpl.credentials.map((field) => ({
        key: field.key,
        label: field.label,
        description: field.description,
        placeholder: field.placeholder,
        required: mode === "install" ? field.required : false,
        secret: field.secret,
      })),
      onCancel: reopen,
      onComplete: async (credentials) => {
        const res =
          mode === "install"
            ? await maiApi.installMcpTemplate(tpl.id, credentials)
            : await maiApi.updateMcpTemplate(tpl.installedServerId!, { credentials })
        if (!res.ok) {
          throw new Error(res.message)
        }
        toast.show({
          variant: "success",
          message:
            mode === "install"
              ? `Serveur MCP « ${tpl.name} » installé.`
              : `Identifiants de « ${tpl.name} » mis à jour.`,
        })
        syncLocalServers()
        reopen()
      },
    })
  }

  const installOrToggleTemplate = async (tpl: MaiMcpTemplateItem) => {
    if (maiUnauthenticated()) {
      toast.show({ variant: "info", message: "Connectez votre compte mAI Web pour installer ce serveur MCP." })
      openMaiConnect()
      return
    }
    const key = `${TEMPLATE_PREFIX}${tpl.id}`
    if (loading().has(key)) return
    if (!tpl.tierAllowed) {
      toast.show({ variant: "info", message: `Ce serveur nécessite le forfait ${tpl.minTier} sur mAI Web.` })
      return
    }
    if (!tpl.installed) {
      if (tpl.credentials.length > 0 && tpl.authType !== "oauth2") {
        promptTemplateCredentials(tpl, "install")
        return
      }
      setBusy(key, true)
      try {
        const res = await maiApi.installMcpTemplate(tpl.id)
        if (!res.ok) {
          if (res.unauthenticated) openMaiConnect()
          else toast.show({ variant: "error", message: res.message })
          return
        }
        setMaiSnapshot(res.data)
        syncLocalServers()
        toast.show({
          variant: "success",
          message:
            tpl.authType === "oauth2"
              ? `« ${tpl.name} » ajouté. Finalisez l’OAuth sur https://mai-officiel.vercel.app/tools?tab=mcp.`
              : `Serveur MCP « ${tpl.name} » installé.`,
        })
      } finally {
        setBusy(key, false)
      }
      return
    }

    if (!tpl.installedServerId) return
    setBusy(key, true)
    try {
      const res = await maiApi.updateMcpTemplate(tpl.installedServerId, { isEnabled: !tpl.enabled })
      if (!res.ok) {
        toast.show({ variant: "error", message: res.message })
        return
      }
      setMaiSnapshot(res.data)
      syncLocalServers()
    } finally {
      setBusy(key, false)
    }
  }

  const removeTemplate = async (tpl: MaiMcpTemplateItem | undefined) => {
    if (!tpl?.installed || !tpl.installedServerId) return
    const key = `${TEMPLATE_PREFIX}${tpl.id}`
    if (loading().has(key)) return
    setBusy(key, true)
    try {
      const res = await maiApi.removeMcpTemplate(tpl.installedServerId)
      if (!res.ok) {
        toast.show({ variant: "error", message: res.message })
        return
      }
      setMaiSnapshot(res.data)
      syncLocalServers()
      toast.show({ variant: "info", message: `Serveur MCP « ${tpl.name} » supprimé.` })
    } finally {
      setBusy(key, false)
    }
  }

  const select = (value: string | undefined) => {
    if (!value) return
    if (value === CONNECT_MAI_VALUE) {
      openMaiConnect()
      return
    }
    if (value === RETRY_MAI_VALUE) {
      void refreshMaiCatalog()
      return
    }
    if (value.startsWith(TEMPLATE_PREFIX)) {
      const id = value.slice(TEMPLATE_PREFIX.length)
      const tpl = maiSnapshot()?.templates.find((entry) => entry.id === id)
      if (tpl) void installOrToggleTemplate(tpl)
      return
    }
    const server = servers().find((entry) => entry.name === value)
    if (!server) return
    if (server.status.status === "needs_auth" && server.integrationID) {
      dialog.replace(() => (
        <DialogIntegration
          integrationID={server.integrationID}
          autoConnect
          onConnected={() => dialog.replace(() => <DialogMcp initialServer={server.name} />)}
        />
      ))
      return
    }
    if (!statusError(server.status)) return
    setDetail(server)
  }

  // Les serveurs avec OAuth passent par le flux d’intégration ; les autres relancent la connexion locale.
  const toggle = (value: string) => {
    if (value === CONNECT_MAI_VALUE) {
      openMaiConnect()
      return
    }
    if (value === RETRY_MAI_VALUE) {
      void refreshMaiCatalog()
      return
    }
    if (value.startsWith(TEMPLATE_PREFIX)) {
      const id = value.slice(TEMPLATE_PREFIX.length)
      const tpl = maiSnapshot()?.templates.find((entry) => entry.id === id)
      if (tpl) void installOrToggleTemplate(tpl)
      return
    }
    if (loading().has(value)) return
    const server = servers().find((entry) => entry.name === value)
    if (!server || server.status.status === "pending") return
    if (server.status.status === "needs_auth" && server.integrationID) {
      select(value)
      return
    }
    setBusy(value, true)
    const target = current()
    const input = { server: value, location: { directory: target.directory } }
    const call =
      server.status.status === "connected"
        ? client.api.experimental.mcp.disconnect(input)
        : client.api.experimental.mcp.connect(input)
    void call.catch(toast.error).finally(() => setBusy(value, false))
  }

  return (
    <box>
      <Show
        when={detail()}
        fallback={
          <DialogSelect
            title="Serveurs MCP"
            searchInTitle
            titlePlaceholder="Rechercher un serveur ou catalogue MCP"
            options={options()}
            preserveSelection
            focusTarget={props.initialServer}
            onMove={(option) => setFocused(option.value as string)}
            onSelect={(option) => select(option.value as string)}
            actions={[
              {
                title: toggleTitle(),
                command: "dialog.mcp.toggle",
                onTrigger: (option) => {
                  setFocused(option.value as string)
                  toggle(option.value as string)
                },
              },
              {
                title: "configurer",
                command: "dialog.mcp.configure",
                hidden: !(focusedTemplate()?.installed && (focusedTemplate()?.credentials.length ?? 0) > 0),
                onTrigger: () => {
                  const tpl = focusedTemplate()
                  if (tpl?.installed && tpl.installedServerId && tpl.credentials.length > 0) {
                    promptTemplateCredentials(tpl, "update")
                  }
                },
              },
              {
                title: "supprimer",
                command: "dialog.mcp.remove",
                side: "right",
                hidden: !(focusedTemplate()?.installed && focusedTemplate()?.installedServerId),
                onTrigger: () => {
                  void removeTemplate(focusedTemplate())
                },
              },
            ]}
            footerHints={focusedError() ? [{ title: "voir l’erreur", label: "enter", group: "primary" }] : []}
          />
        }
      >
        {(server) => (
          <DialogErrorDetails
            title={`Serveur MCP : ${server().name}`}
            error={statusError(server().status) ?? "Erreur de connexion MCP inconnue"}
            context={`Statut : ${server().status.status}\nConfiguration : mcp.servers.${server().name}${
              server().integrationID ? `\nIntégration : ${server().integrationID}` : ""
            }`}
            onBack={() => {
              setDetail(undefined)
              dialog.setSize("medium")
            }}
          />
        )}
      </Show>
    </box>
  )
}
