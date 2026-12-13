import type { PluginInfo } from "@mdevs/mai-client"
import { Plugin } from "@mdevs/mai-plugin/tui"
import path from "path"
import { createEffect, createMemo, createResource, createSignal, onCleanup, onMount, Show } from "solid-js"
import { DialogErrorDetails } from "../../component/dialog-error-details"
import { DialogIntegration } from "../../component/dialog-integration"
import { openMaiCredentialWizard } from "../../component/dialog-mai-credentials"
import { Spinner } from "../../component/spinner"
import { useClient } from "../../context/client"
import { usePlugin } from "../../plugin/context"
import { DialogSelect, type DialogSelectOption } from "../../ui/dialog-select"
import { useDialog } from "../../ui/dialog"
import { errorMessage } from "../../util/error"
import {
  createMaiExtensionsClient,
  type MaiPluginCatalogItem,
  type MaiPluginsSnapshot,
  type MaiUserPluginItem,
} from "../../util/mai-extensions"

const id = "mai.plugins"
const MAI_CATALOG_PREFIX = "mai-catalog:"
const MAI_CUSTOM_PREFIX = "mai-custom:"
const CONNECT_MAI_VALUE = "__mai_connect__"
const RETRY_MAI_VALUE = "__mai_retry__"

type Entry =
  | { readonly key: string; readonly runtime: "server"; readonly internal: boolean; readonly plugin: PluginInfo }
  | {
      readonly key: string
      readonly runtime: "tui"
      readonly internal: boolean
      readonly id?: string
      readonly target: string
      readonly status: "active" | "inactive" | "failed"
      readonly error?: string
    }
  | {
      readonly key: string
      readonly runtime: "mai-catalog"
      readonly internal: false
      readonly item: MaiPluginCatalogItem
    }
  | {
      readonly key: string
      readonly runtime: "mai-custom"
      readonly internal: false
      readonly item: MaiUserPluginItem
    }

export function PluginsDialog(props: { context: Plugin.Context; plugins: ReturnType<typeof usePlugin> }) {
  const dialog = useDialog()
  const client = useClient()
  const maiApi = createMaiExtensionsClient(client)
  const [locked, setLocked] = createSignal(false)
  const [checking, setChecking] = createSignal(false)
  const [focused, setFocused] = createSignal<string>()
  const [detail, setDetail] = createSignal<Entry>()
  const [showInternal, setShowInternal] = createSignal(false)
  const [pending, setPending] = createSignal<readonly string[]>([])
  const [maiSnapshot, setMaiSnapshot] = createSignal<MaiPluginsSnapshot | undefined>()
  const [maiUnauthenticated, setMaiUnauthenticated] = createSignal(false)
  const [maiError, setMaiError] = createSignal<string | undefined>()
  const [server, { refetch, mutate }] = createResource(
    () => props.context.location ?? props.context.data.location.default(),
    (location) => props.context.client.plugin.list({ location }).then((result) => result.data),
  )

  const refreshMaiPlugins = async () => {
    if (!maiApi.canQuery()) return
    const res = await maiApi.fetchPlugins()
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
      setMaiSnapshot(catalog.data.plugins)
      return
    }
    setMaiSnapshot(undefined)
  }

  onMount(() => {
    dialog.setSize("large")
    void refreshMaiPlugins()
  })
  onCleanup(props.context.data.on("plugin.updated", () => void refetch()))

  const updating = (entry: Entry) =>
    pending().includes(entry.key) ||
    (entry.runtime === "server" && entry.plugin.source.type === "package" && entry.plugin.source.updating === true)
  const updatable = (entry: Entry | undefined) => entry !== undefined && outdated(entry) && !updating(entry)

  const entries = createMemo<Entry[]>(() => {
    const builtins: Entry[] = props.plugins
      .registered()
      .filter((plugin) => plugin.id !== id && plugin.source === "builtin")
      .map((plugin) => ({
        key: `tui:${plugin.id}`,
        runtime: "tui" as const,
        internal: true,
        id: plugin.id,
        target: plugin.id,
        status: plugin.active ? ("active" as const) : ("inactive" as const),
      }))
    const external: Entry[] = props.plugins
      .list()
      .filter((plugin) => plugin.status !== "unsupported")
      .map((plugin) => ({
        key: `tui:${plugin.id ?? plugin.target}`,
        runtime: "tui" as const,
        internal: false,
        id: plugin.id,
        target: plugin.target,
        status: plugin.status,
        error: plugin.status === "failed" ? plugin.error : undefined,
      }))
    // Un paquet sans partie serveur n’a rien à afficher côté serveur : seule sa ligne TUI apparaît.
    const serverEntries: Entry[] = (server() ?? [])
      .filter((plugin) => plugin.features.server || plugin.state.status === "failed")
      .map((plugin) => ({
        key: `server:${plugin.id ?? source(plugin, props.context)}`,
        runtime: "server" as const,
        internal: plugin.source.type === "builtin",
        plugin,
      }))
    const snap = maiSnapshot()
    const maiCatalogEntries: Entry[] = (snap?.catalog ?? []).map((item) => ({
      key: `${MAI_CATALOG_PREFIX}${item.id}`,
      runtime: "mai-catalog" as const,
      internal: false as const,
      item,
    }))
    const maiCustomEntries: Entry[] = (snap?.personal ?? []).map((item) => ({
      key: `${MAI_CUSTOM_PREFIX}${item.id}`,
      runtime: "mai-custom" as const,
      internal: false as const,
      item,
    }))
    return [
      ...[...builtins, ...external].sort((a, b) => label(a, props.context).localeCompare(label(b, props.context))),
      ...serverEntries.sort((a, b) => label(a, props.context).localeCompare(label(b, props.context))),
      ...maiCatalogEntries,
      ...maiCustomEntries,
    ]
  })

  const visibleEntries = createMemo(() =>
    entries().filter((entry) => showInternal() || !entry.internal || status(entry) === "failed"),
  )

  createEffect(() => {
    if (visibleEntries().some((entry) => entry.key === focused())) return
    const first = visibleEntries().find((entry) => entry.runtime === "tui") ?? visibleEntries()[0]
    setFocused(first?.key)
  })

  const options = createMemo<DialogSelectOption<string>[]>(() => {
    const baseOptions: DialogSelectOption<string>[] = visibleEntries().map((entry) => {
      if (entry.runtime === "mai-catalog") {
        const item = entry.item
        const isPending = pending().includes(entry.key)
        const parts: string[] = [item.categoryLabel]
        if (item.tierAllowed === false && item.minTier) parts.push(`Forfait ${item.minTier}`)
        else if (item.installed) parts.push(item.enabled ? "Activé ✓" : "Désactivé ○")
        else parts.push("Disponible")
        if (item.installed && item.integration) {
          parts.push(item.integration.connected ? "Connecté" : "Config. requise")
        }
        return {
          title: item.name,
          value: entry.key,
          category: "Catalogue mAI Web",
          searchText: `${item.name} ${item.description} ${item.categoryLabel} ${item.id}`,
          footer: isPending ? "synchronisation…" : parts.join(" · "),
          footerColor:
            item.tierAllowed === false
              ? props.context.theme.text.muted
              : item.installed && item.enabled
                ? props.context.theme.text.feedback.success.base
                : item.installed && item.integration && !item.integration.connected
                  ? props.context.theme.text.feedback.warning.base
                  : props.context.theme.text.feedback.info.base,
        }
      }
      if (entry.runtime === "mai-custom") {
        const isPending = pending().includes(entry.key)
        return {
          title: entry.item.version ? `${entry.item.name} (${entry.item.version})` : entry.item.name,
          value: entry.key,
          category: "Mes plugins mAI Web",
          searchText: `${entry.item.name} ${entry.item.description} ${entry.item.slug ?? ""}`,
          footer: isPending ? "synchronisation…" : entry.item.isEnabled ? "Activé ✓" : "Désactivé ○",
          footerColor: entry.item.isEnabled
            ? props.context.theme.text.feedback.success.base
            : props.context.theme.text.muted,
        }
      }
      return {
        title: label(entry, props.context),
        value: entry.key,
        category: entry.runtime === "tui" ? "Plugins TUI" : "Plugins serveur",
        searchText: entry.runtime === "tui" ? entry.target : source(entry.plugin, props.context),
        footer: updating(entry) ? "mise à jour…" : footer(entry),
        footerColor:
          status(entry) === "failed"
            ? props.context.theme.text.feedback.error.base
            : outdated(entry)
              ? props.context.theme.text.feedback.info.base
              : props.context.theme.text.muted,
        gutter: updating(entry)
          ? (color) => <Spinner color={color} />
          : status(entry) === "failed"
            ? () => <text fg={props.context.theme.text.feedback.error.base}>x</text>
            : undefined,
      }
    })

    if (maiError()) {
      baseOptions.push({
        title: "Synchronisation distante indisponible",
        value: RETRY_MAI_VALUE,
        category: "Catalogue mAI Web",
        footer: maiError(),
        footerColor: props.context.theme.text.feedback.warning.base,
      })
    }

    if (maiUnauthenticated() && maiApi.canQuery()) {
      baseOptions.push({
        title: "Connecter votre compte mAI Web",
        value: CONNECT_MAI_VALUE,
        category: "Catalogue mAI Web",
        footer: "Ouvrir la connexion",
        footerColor: props.context.theme.text.feedback.info.base,
      })
    }

    return baseOptions
  })

  const focusedEntry = createMemo(() => entries().find((entry) => entry.key === focused()))
  const focusedTui = createMemo(() => {
    const entry = focusedEntry()
    if (entry?.runtime !== "tui" || !entry.id) return
    return entry
  })
  const focusedMaiCatalog = createMemo(() => {
    const entry = focusedEntry()
    return entry?.runtime === "mai-catalog" ? entry.item : undefined
  })
  const focusedMaiCustom = createMemo(() => {
    const entry = focusedEntry()
    return entry?.runtime === "mai-custom" ? entry.item : undefined
  })

  const toggleTitle = createMemo(() => {
    if (focused() === CONNECT_MAI_VALUE) return "se connecter"
    const cat = focusedMaiCatalog()
    if (cat) {
      if (!cat.installed) return "installer"
      return cat.enabled ? "désactiver" : "activer"
    }
    const custom = focusedMaiCustom()
    if (custom) return custom.isEnabled ? "désactiver" : "activer"
    const entry = focusedTui()
    if (!entry) return "basculer"
    return props.plugins.registered().find((plugin) => plugin.id === entry.id)?.active ? "désactiver" : "activer"
  })

  const openMaiConnect = () => {
    dialog.replace(() => (
      <DialogIntegration
        onConnected={() => dialog.replace(() => <PluginsDialog context={props.context} plugins={props.plugins} />)}
      />
    ))
  }

  const promptPluginToken = (item: MaiPluginCatalogItem) => {
    const integration = item.integration
    if (!integration) return
    const fields =
      integration.fields.length > 0
        ? integration.fields.map((field) => ({
            key: field.key,
            label: field.label,
            placeholder: field.placeholder,
            required: true,
            secret: field.secret !== false,
          }))
        : [
            {
              key: "__single_token__",
              label: integration.label,
              placeholder: integration.placeholder || "Jeton / clé API",
              required: true,
              secret: true,
            },
          ]

    const reopen = () => dialog.replace(() => <PluginsDialog context={props.context} plugins={props.plugins} />)
    openMaiCredentialWizard({
      dialog,
      title: `Configurer ${item.name}`,
      subtitle: "Chiffrement AES-256-GCM sur votre compte mAI Web.",
      fields,
      onCancel: reopen,
      onComplete: async (values) => {
        const payload =
          integration.fields.length > 0
            ? { kind: "builtin" as const, fields: values }
            : { kind: "builtin" as const, token: values.__single_token__ }
        const res = await maiApi.updatePlugin(item.id, payload)
        if (!res.ok) throw new Error(res.message)
        props.context.ui.toast.show({
          variant: "success",
          message: `Intégration « ${item.name} » enregistrée.`,
        })
        void refetch()
        reopen()
      },
    })
  }

  const runMaiPluginMutation = async (
    key: string,
    fn: () => ReturnType<typeof maiApi.fetchPlugins>,
    okMessage?: string,
  ) => {
    if (pending().includes(key)) return
    setPending((keys) => [...keys, key])
    try {
      const res = await fn()
      if (!res.ok) {
        if (res.unauthenticated) openMaiConnect()
        else props.context.ui.toast.show({ variant: "error", message: res.message })
        return
      }
      setMaiSnapshot(res.data)
      void refetch()
      if (okMessage) props.context.ui.toast.show({ variant: "success", message: okMessage })
    } finally {
      setPending((keys) => keys.filter((item) => item !== key))
    }
  }

  const toggle = (entry: Entry | undefined) => {
    if (entry?.runtime === "mai-catalog") {
      if (maiUnauthenticated()) {
        props.context.ui.toast.show({
          variant: "info",
          message: "Connectez votre compte mAI Web pour installer ou activer ce plugin.",
        })
        openMaiConnect()
        return
      }
      const item = entry.item
      if (item.tierAllowed === false && item.minTier) {
        props.context.ui.toast.show({
          variant: "info",
          message: `Ce plugin nécessite le forfait ${item.minTier} sur mAI Web.`,
        })
        return
      }
      if (!item.installed) {
        void runMaiPluginMutation(entry.key, () => maiApi.installPlugin(item.id), `Plugin « ${item.name} » installé.`)
      } else {
        void runMaiPluginMutation(entry.key, () =>
          maiApi.updatePlugin(item.id, { kind: "builtin", isEnabled: !item.enabled }),
        )
      }
      return
    }
    if (entry?.runtime === "mai-custom") {
      void runMaiPluginMutation(entry.key, () =>
        maiApi.updatePlugin(entry.item.id, { kind: "user", isEnabled: !entry.item.isEnabled }),
      )
      return
    }
    if (locked() || entry?.runtime !== "tui" || !entry.id) return
    const current = props.plugins.registered().find((plugin) => plugin.id === entry.id)
    if (!current) return
    setLocked(true)
    void (current.active ? props.plugins.deactivate(current.id) : props.plugins.activate(current.id))
      .then((ok) => {
        if (ok) return
        props.context.ui.toast.show({ variant: "error", message: `Échec de mise à jour du plugin ${current.id}` })
      })
      .catch((cause) => {
        props.context.ui.toast.show({
          variant: "error",
          message: errorMessage(cause),
        })
      })
      .finally(() => setLocked(false))
  }

  const update = (entry: Entry | undefined) => {
    if (entry?.runtime !== "server" || entry.plugin.source.type !== "package" || !updatable(entry)) return
    const location = props.context.location ?? props.context.data.location.default()
    setPending((keys) => [...keys, entry.key])
    props.context.client.plugin
      .update({
        location,
        targets: [entry.plugin.source.target],
      })
      .then(() => refetch())
      .catch((cause) => {
        props.context.ui.toast.show({
          variant: "error",
          message: errorMessage(cause),
        })
      })
      .finally(() => setPending((keys) => keys.filter((key) => key !== entry.key)))
  }

  // Le serveur ne revérifie les paquets distants qu’au démarrage pendant 24h :
  // l’action manuelle applique directement l’état renvoyé par `/plugin/check`.
  const check = () => {
    if (checking()) return
    setChecking(true)
    props.context.client.plugin
      .check({ location: props.context.location ?? props.context.data.location.default() })
      .then((result) => {
        mutate(result.data)
      })
      .catch((cause) => {
        props.context.ui.toast.show({
          variant: "error",
          message: errorMessage(cause),
        })
      })
      .finally(() => setChecking(false))
  }

  return (
    <box>
      <Show
        when={detail()}
        fallback={
          <DialogSelect
            title="Plugins"
            description={maiError()}
            options={options()}
            locked={locked()}
            preserveSelection={true}
            bindings={[
              {
                bind: "ctrl+a",
                title: "Afficher/masquer les plugins internes",
                group: "Plugins",
                run: () => {
                  setShowInternal((value) => !value)
                },
              },
            ]}
            footerHints={[
              ...(pluginError(focusedEntry()) && !focusedTui()
                ? [{ title: "voir l’erreur", label: "enter", group: "primary" as const }]
                : []),
              { title: `${showInternal() ? "masquer" : "afficher"} internes`, label: "ctrl+a" },
            ]}
            onMove={(option) => setFocused(option.value)}
            onSelect={(option) => {
              if (option.value === CONNECT_MAI_VALUE) {
                openMaiConnect()
                return
              }
              if (option.value === RETRY_MAI_VALUE) {
                void refreshMaiPlugins()
                return
              }
              const entry = entries().find((entry) => entry.key === option.value)
              if (entry?.runtime === "mai-catalog" || entry?.runtime === "mai-custom") {
                toggle(entry)
                return
              }
              if (
                entry?.runtime === "tui" &&
                entry.id &&
                props.plugins.registered().some((plugin) => plugin.id === entry.id)
              ) {
                return toggle(entry)
              }
              if (pluginError(entry)) setDetail(entry)
            }}
            actions={[
              {
                title: checking() ? "vérification en cours" : "vérifier les mises à jour",
                command: "dialog.plugins.check",
                selection: "none",
                hidden: !entries().some(
                  (entry) => entry.runtime === "server" && entry.plugin.source.type === "package",
                ),
                disabled: checking(),
                onTrigger: check,
              },
              {
                title: "voir l’erreur",
                command: "dialog.plugins.error",
                hidden: !pluginError(focusedTui()),
                onTrigger: (option) => {
                  const entry = entries().find((entry) => entry.key === option.value)
                  if (pluginError(entry)) setDetail(entry)
                },
              },
              {
                title: toggleTitle(),
                command: "plugins.toggle",
                side: "right",
                hidden: !focusedTui() && !focusedMaiCatalog() && !focusedMaiCustom() && focused() !== CONNECT_MAI_VALUE,
                onTrigger: (option) => {
                  if (option.value === CONNECT_MAI_VALUE) {
                    openMaiConnect()
                    return
                  }
                  toggle(entries().find((entry) => entry.key === option.value))
                },
              },
              {
                title: "configurer",
                command: "dialog.plugins.configure",
                hidden: !(focusedMaiCatalog()?.installed && focusedMaiCatalog()?.integration),
                onTrigger: () => {
                  const item = focusedMaiCatalog()
                  if (item?.installed && item.integration) promptPluginToken(item)
                },
              },
              {
                title: "supprimer",
                command: "dialog.plugins.remove",
                side: "right",
                hidden: !(focusedMaiCatalog()?.installed || focusedMaiCustom()),
                onTrigger: () => {
                  const entry = focusedEntry()
                  if (entry?.runtime === "mai-catalog" && entry.item.installed) {
                    void runMaiPluginMutation(
                      entry.key,
                      () => maiApi.removePlugin(entry.item.id, "builtin"),
                      `Plugin « ${entry.item.name} » supprimé.`,
                    )
                  } else if (entry?.runtime === "mai-custom") {
                    void runMaiPluginMutation(
                      entry.key,
                      () => maiApi.removePlugin(entry.item.id, "user"),
                      `Plugin « ${entry.item.name} » supprimé.`,
                    )
                  }
                },
              },
              {
                title: "mettre à jour",
                command: "dialog.plugins.update",
                side: "right",
                hidden: !updatable(focusedEntry()),
                onTrigger: (option) => update(entries().find((entry) => entry.key === option.value)),
              },
            ]}
          />
        }
      >
        {(entry) => (
          <DialogErrorDetails
            title={`Erreur plugin ${entry().runtime === "tui" ? "TUI" : "serveur"}`}
            source={pluginSource(entry(), props.context)}
            error={pluginError(entry()) ?? "Erreur de plugin inconnue"}
            diagnosticRef={pluginErrorRef(entry())}
            context={`Plugin: ${label(entry(), props.context)}\nStatus: failed\nRuntime: ${entry().runtime}\nSource: ${pluginSource(entry(), props.context)}`}
            onBack={() => {
              setDetail()
              dialog.setSize("large")
            }}
          />
        )}
      </Show>
    </box>
  )
}

function label(entry: Entry, context: Plugin.Context) {
  if (entry.runtime === "mai-catalog" || entry.runtime === "mai-custom") return entry.item.name
  if (entry.runtime === "tui") return entry.id ?? entry.target
  return entry.plugin.id ?? source(entry.plugin, context)
}

function pluginSource(entry: Entry, context: Plugin.Context) {
  if (entry.runtime === "mai-catalog") return `mai-web:${entry.item.id}`
  if (entry.runtime === "mai-custom") return `mai-web-custom:${entry.item.id}`
  if (entry.runtime === "tui") return entry.target
  return source(entry.plugin, context)
}

function source(plugin: PluginInfo, context: Plugin.Context) {
  if (plugin.source.type === "package") return plugin.source.target
  if (plugin.source.type === "local") return context.ui.format.path(plugin.source.path)
  return plugin.source.type
}

function isLocal(entry: Entry) {
  if (entry.runtime === "mai-catalog" || entry.runtime === "mai-custom") return false
  if (entry.runtime === "server") return entry.plugin.source.type === "local"
  const target = entry.target
  return target.startsWith("file://") || target.startsWith("./") || target.startsWith("../") || path.isAbsolute(target)
}

function status(entry: Entry) {
  if (entry.runtime === "mai-catalog") return entry.item.installed && entry.item.enabled ? "active" : "inactive"
  if (entry.runtime === "mai-custom") return entry.item.isEnabled ? "active" : "inactive"
  if (entry.runtime === "server") return entry.plugin.state.status
  return entry.status
}

function outdated(entry: Entry) {
  return entry.runtime === "server" && entry.plugin.source.type === "package" && entry.plugin.source.outdated === true
}

function footer(entry: Entry) {
  if (entry.runtime === "mai-catalog" || entry.runtime === "mai-custom") return undefined
  const currentStatus = status(entry)
  const translatedStatus =
    currentStatus === "active"
      ? undefined
      : currentStatus === "inactive"
        ? "inactif"
        : currentStatus === "failed"
          ? "échec"
          : currentStatus
  const details = [
    ...(translatedStatus ? [translatedStatus] : []),
    ...(isLocal(entry) ? ["local"] : []),
    ...(entry.runtime === "server" && entry.plugin.source.type === "package" && entry.plugin.source.version
      ? [displayVersion(entry.plugin.source.version)]
      : []),
    ...(outdated(entry) ? ["mise à jour disponible"] : []),
  ]
  return details.length ? details.join(", ") : undefined
}

function displayVersion(version: string) {
  return /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(version) ? version.slice(0, 7) : version
}

function pluginError(entry: Entry | undefined) {
  if (!entry || entry.runtime === "mai-catalog" || entry.runtime === "mai-custom") return undefined
  if (entry.runtime === "server") return entry.plugin.state.status === "failed" ? entry.plugin.state.error : undefined
  return entry.error
}

function pluginErrorRef(entry: Entry) {
  if (entry.runtime === "server" && entry.plugin.state.status === "failed") return entry.plugin.state.ref
}

function Commands(props: { context: Plugin.Context }) {
  const plugins = usePlugin()
  props.context.keymap.layer(() => ({
    mode: "global",
    commands: [
      {
        id: "plugins.list",
        title: "Plugins",
        group: "Système",
        slash: { name: "plugins" },
        palette: true,
        run() {
          props.context.ui.dialog.show(() => <PluginsDialog context={props.context} plugins={plugins} />)
        },
      },
    ],
  }))
  return null
}

export default Plugin.define({
  id,
  setup(context) {
    context.ui.slot({ append: "app", render: () => <Commands context={context} /> })
  },
})
