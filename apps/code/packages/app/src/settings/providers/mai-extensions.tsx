import { Badge } from "@mdevs/mai-ui/badge"
import { Button } from "@mdevs/mai-ui/button"
import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from "@mdevs/mai-ui/dialog"
import { Icon } from "@mdevs/mai-ui/icon"
import { Switch } from "@mdevs/mai-ui/switch"
import { TextInput } from "@mdevs/mai-ui/text-input"
import { For, Show, createEffect, createMemo, createSignal, type Component } from "solid-js"
import { DialogConnectProvider } from "@/providers/connect/dialog"
import {
  type MaiMcpServerSummary,
  type MaiMcpTemplatesSnapshot,
  type MaiPersonalSkillItem,
  type MaiSkillTemplateItem,
  type MaiSkillsSnapshot,
  useMaiAccountApi,
} from "@/providers/connect/mai-auth-client"
import { ExternalLink } from "@/runtime/platform/external-link"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { SettingsList } from "@/settings/list"
import { showToast } from "@/shell/notifications/toast"
import "@/settings/settings.css"
import "@/shell/commands/dialog.css"

import {
  WEB_TOOLS_URL,
  useFocusResync,
  resolveErrorState,
  MaiAuthRequiredNotice,
  McpTemplateCredentialsDialog,
  type ExtensionLoadState,
} from "./mai-extensions-plugins"

export { MaiPluginsCatalog } from "./mai-extensions-plugins"

/**
 * Catalogue des modèles MCP `lib/mcp-templates` installables en un clic depuis Paramètres › Extensions › MCP.
 */
export const MaiMcpTemplatesCatalog: Component<{
  readonly onSynced?: () => void
}> = (props) => {
  const api = useMaiAccountApi()
  const dialog = useDialog()
  const sdk = useServerSDK()
  const data = useData()

  const [state, setState] = createSignal<ExtensionLoadState<MaiMcpTemplatesSnapshot>>({ status: "loading" })
  const [query, setQuery] = createSignal("")
  const [category, setCategory] = createSignal<string>("all")
  const [busyId, setBusyId] = createSignal<string>()

  const load = async () => {
    setState({ status: "loading" })
    const res = await api.mcpTemplates.list()
    if (!res.ok) {
      const cat = await api.catalog()
      const fallbackData = cat.ok ? cat.mcpTemplates : undefined
      setState(
        resolveErrorState<MaiMcpTemplatesSnapshot>(res, fallbackData) ?? {
          status: "error",
          message: "Impossible de joindre mAI Web.",
          ...(fallbackData ? { fallbackData } : {}),
        },
      )
      return
    }
    setState({
      status: "ready",
      data: {
        categories: res.categories,
        servers: res.servers,
        templates: res.templates,
        vaultConfigured: res.vaultConfigured,
        fallback: res.fallback,
        fallbackReason: res.fallbackReason,
      },
    })
  }

  const markSynced = useFocusResync(async () => {
    await load()
    await api.syncRuntimeCatalog()
  })

  const resyncNow = async () => {
    markSynced()
    await load()
    await api.syncRuntimeCatalog()
  }

  createEffect(() => {
    void sdk.scope
    markSynced()
    void load()
  })

  const applySnapshot = (res: Awaited<ReturnType<typeof api.mcpTemplates.install>>) => {
    if (!res.ok) {
      showToast({
        variant: "error",
        title: "Erreur MCP mAI",
        description: res.message ?? "Opération impossible.",
      })
      return false
    }
    if (res.templates) {
      setState({
        status: "ready",
        data: {
          categories: res.categories,
          servers: res.servers,
          templates: res.templates,
          vaultConfigured: res.vaultConfigured,
        },
      })
      void data.location.mcp.server.sync().catch(() => undefined)
      props.onSynced?.()
      return true
    }
    showToast({
      variant: "error",
      title: "Erreur MCP mAI",
      description: "Opération impossible.",
    })
    return false
  }

  const currentSnapshot = createMemo(() => {
    const current = state()
    if (current.status === "ready") return current.data
    if (current.status === "unauthenticated" || current.status === "error") return current.fallbackData
    return undefined
  })

  const filteredTemplates = createMemo(() => {
    const dataSnapshot = currentSnapshot()
    if (!dataSnapshot) return []
    const needle = query().trim().toLowerCase()
    const cat = category()
    return dataSnapshot.templates.filter((tpl) => {
      if (cat !== "all" && tpl.category !== cat) return false
      if (!needle) return true
      return (
        tpl.name.toLowerCase().includes(needle) ||
        tpl.description.toLowerCase().includes(needle) ||
        tpl.tags.some((t) => t.toLowerCase().includes(needle))
      )
    })
  })

  const findServer = (servers: readonly MaiMcpServerSummary[], serverId: string | null) =>
    serverId ? servers.find((s) => s.id === serverId) : undefined

  return (
    <div class="settings-section">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-col gap-0.5">
          <span class="settings-extension-heading text-13-medium">Catalogue de modèles MCP (mAI Web)</span>
          <span class="text-12-regular text-v2-text-text-muted">
            Ajoutez et configurez les serveurs MCP vérifiés de votre compte mAI sans quitter mAICLI.
          </span>
        </div>
        <Button type="button" size="small" variant="ghost-muted" onClick={() => void resyncNow()}>
          Actualiser
        </Button>
      </div>

      {(() => {
        const current = state()
        if (current.status === "loading") {
          return <p class="project-settings-extension-empty-description">Chargement des modèles MCP mAI…</p>
        }
        const notice =
          current.status === "unauthenticated" ? (
            <MaiAuthRequiredNotice message={current.message} onConnected={() => void load()} />
          ) : current.status === "error" ? (
            <div class="flex items-center justify-between gap-2 rounded-lg border border-v2-border-border-danger px-3 py-2 text-12-regular text-v2-state-fg-danger">
              <span>{current.message}</span>
              <Button type="button" size="small" variant="ghost" onClick={() => void load()}>
                Réessayer
              </Button>
            </div>
          ) : null
        const snap = current.status === "ready" ? current.data : current.fallbackData
        if (!snap) return notice
        return (
          <div class="flex flex-col gap-3">
            {notice}
            <Show when={snap.fallback}>
              <div class="rounded-lg border border-v2-border-border-warning bg-v2-background-bg-raised px-3 py-2 text-12-regular text-v2-text-fg-base">
                Synchronisation distante indisponible ({snap.fallbackReason ?? "réseau"}) — catalogue local affiché.
              </div>
            </Show>
            <div class="flex flex-wrap items-center gap-2">
              <div class="min-w-[200px] flex-1">
                <TextInput
                  class="w-full"
                  type="text"
                  appearance="large"
                  placeholder="Rechercher un modèle MCP (Linear, Notion, Supabase…)"
                  value={query()}
                  onInput={(event) => setQuery(event.currentTarget.value)}
                />
              </div>
              <div class="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="small"
                  variant={category() === "all" ? "neutral" : "ghost-muted"}
                  onClick={() => setCategory("all")}
                >
                  Tous
                </Button>
                <For each={snap.categories}>
                  {(cat) => (
                    <Button
                      type="button"
                      size="small"
                      variant={category() === cat.id ? "neutral" : "ghost-muted"}
                      onClick={() => setCategory(cat.id)}
                    >
                      {cat.label}
                    </Button>
                  )}
                </For>
              </div>
            </div>

            <SettingsList variant="catalog">
              <For each={filteredTemplates()}>
                {(tpl) => {
                  const isBusy = () => busyId() === tpl.id
                  const serverSummary = () => findServer(snap.servers, tpl.installedServerId)
                  const installTemplate = async () => {
                    if (current.status === "unauthenticated") {
                      dialog.show(() => <DialogConnectProvider onConnected={() => void load()} />)
                      return
                    }
                    if (tpl.credentials.length > 0 && tpl.authType !== "oauth2") {
                      dialog.show(() => (
                        <McpTemplateCredentialsDialog
                          template={tpl}
                          mode="install"
                          onSubmit={async (credentials) => {
                            setBusyId(tpl.id)
                            try {
                              const res = await api.mcpTemplates.install(tpl.id, credentials)
                              const ok = applySnapshot(res)
                              if (ok) showToast({ variant: "success", title: res.message ?? `${tpl.name} installé` })
                              return ok
                            } finally {
                              setBusyId(undefined)
                            }
                          }}
                        />
                      ))
                      return
                    }
                    setBusyId(tpl.id)
                    try {
                      const res = await api.mcpTemplates.install(tpl.id)
                      if (applySnapshot(res)) {
                        showToast({
                          variant: tpl.authType === "oauth2" ? "default" : "success",
                          title: res.message ?? `${tpl.name} installé`,
                        })
                      }
                    } finally {
                      setBusyId(undefined)
                    }
                  }

                  const toggleServer = async (enabled: boolean) => {
                    if (!tpl.installedServerId) return
                    setBusyId(tpl.id)
                    try {
                      const res = await api.mcpTemplates.update(tpl.installedServerId, { isEnabled: enabled })
                      applySnapshot(res)
                    } finally {
                      setBusyId(undefined)
                    }
                  }

                  const removeServer = async () => {
                    if (!tpl.installedServerId) return
                    setBusyId(tpl.id)
                    try {
                      const res = await api.mcpTemplates.remove(tpl.installedServerId)
                      if (applySnapshot(res)) {
                        showToast({ variant: "default", title: `${tpl.name} supprimé` })
                      }
                    } finally {
                      setBusyId(undefined)
                    }
                  }

                  return (
                    <div class="settings-extension-row">
                      <div class="settings-extension-lead min-w-0 flex-1">
                        <Icon name="cube" class="shrink-0 text-v2-icon-icon-muted" />
                        <div class="flex min-w-0 flex-col gap-0.5">
                          <div class="flex flex-wrap items-center gap-1.5">
                            <span class="settings-extension-name truncate">{tpl.name}</span>
                            <Badge variant="neutral" appearance="compact">
                              {tpl.categoryLabel}
                            </Badge>
                            <Show when={!tpl.tierAllowed}>
                              <Badge variant="subtle" appearance="compact">
                                Forfait {tpl.minTier}
                              </Badge>
                            </Show>
                            <Show when={tpl.installed && serverSummary()?.missingRequiredCredentials}>
                              <Badge variant="danger" appearance="compact">
                                Config. requise
                              </Badge>
                            </Show>
                          </div>
                          <span class="truncate text-12-regular text-v2-text-text-muted">{tpl.description}</span>
                        </div>
                      </div>
                      <div class="settings-extension-trailing flex flex-wrap items-center gap-2">
                        <Show when={tpl.installed && tpl.authType === "oauth2" && tpl.oauthSupported}>
                          <ExternalLink
                            class="settings-extension-link text-12-regular"
                            href={`${WEB_TOOLS_URL}?tab=mcp`}
                          >
                            OAuth mAI Web
                          </ExternalLink>
                        </Show>
                        <Show when={tpl.installed && tpl.credentials.length > 0 && tpl.authType !== "oauth2"}>
                          <Button
                            type="button"
                            size="small"
                            variant="ghost-muted"
                            disabled={isBusy() || !snap.vaultConfigured}
                            onClick={() =>
                              dialog.show(() => (
                                <McpTemplateCredentialsDialog
                                  template={tpl}
                                  mode="update"
                                  onSubmit={async (credentials) => {
                                    if (!tpl.installedServerId) return false
                                    const res = await api.mcpTemplates.update(tpl.installedServerId, { credentials })
                                    const ok = applySnapshot(res)
                                    if (ok)
                                      showToast({ variant: "success", title: `Identifiants ${tpl.name} mis à jour` })
                                    return ok
                                  }}
                                />
                              ))
                            }
                          >
                            Configurer
                          </Button>
                        </Show>
                        <Show
                          when={tpl.installed}
                          fallback={
                            <Button
                              type="button"
                              size="small"
                              variant="neutral"
                              disabled={isBusy() || !tpl.tierAllowed}
                              onClick={() => void installTemplate()}
                            >
                              {isBusy() ? "Installation…" : "Installer"}
                            </Button>
                          }
                        >
                          <Switch
                            checked={tpl.enabled}
                            disabled={isBusy()}
                            onChange={(enabled) => void toggleServer(enabled)}
                          >
                            <span class="sr-only">{tpl.name}</span>
                          </Switch>
                          <Button
                            type="button"
                            size="small"
                            variant="ghost-muted"
                            disabled={isBusy()}
                            onClick={() => void removeServer()}
                          >
                            Supprimer
                          </Button>
                        </Show>
                      </div>
                    </div>
                  )
                }}
              </For>
            </SettingsList>
          </div>
        )
      })()}
    </div>
  )
}

const SkillTemplateDetailDialog: Component<{
  readonly template: MaiSkillTemplateItem
}> = (props) => {
  const dialog = useDialog()
  return (
    <Dialog size="normal" fit>
      <DialogHeader>
        <DialogTitle>{props.template.name}</DialogTitle>
      </DialogHeader>
      <DialogBody class="flex flex-col gap-3 px-5 py-4 text-12-regular">
        <p class="m-0 text-v2-text-text-muted">{props.template.description}</p>
        <Show when={props.template.tools.length > 0 || props.template.mcpServerNames.length > 0}>
          <div class="flex flex-wrap gap-1.5">
            <For each={props.template.tools}>
              {(tool) => (
                <Badge variant="neutral" appearance="compact">
                  {tool}
                </Badge>
              )}
            </For>
            <For each={props.template.mcpServerNames}>
              {(srv) => (
                <Badge variant="subtle" appearance="compact">
                  MCP : {srv}
                </Badge>
              )}
            </For>
          </div>
        </Show>
        <pre class="max-h-60 overflow-auto rounded-lg border border-v2-border-border-muted bg-v2-background-bg-raised p-3 font-mono text-[11px] whitespace-pre-wrap text-v2-text-text-muted">
          {props.template.instructions}
        </pre>
        <DialogFooter>
          <Button type="button" variant="ghost" size="small" onClick={() => dialog.close()}>
            Fermer
          </Button>
        </DialogFooter>
      </DialogBody>
    </Dialog>
  )
}

/**
 * Catalogue des templates de Skills et skills personnels mAI Web
 * (Paramètres › Extensions › Compétences).
 */
export const MaiSkillsCatalog: Component<{
  readonly onSynced?: () => void
}> = (props) => {
  const api = useMaiAccountApi()
  const dialog = useDialog()
  const sdk = useServerSDK()
  const data = useData()

  const [state, setState] = createSignal<ExtensionLoadState<MaiSkillsSnapshot>>({ status: "loading" })
  const [query, setQuery] = createSignal("")
  const [category, setCategory] = createSignal("all")
  const [busyId, setBusyId] = createSignal<string | undefined>()

  const load = async () => {
    setState({ status: "loading" })
    const res = await api.skills.list()
    if (!res.ok) {
      const cat = await api.catalog()
      const fallbackData = cat.ok ? cat.skills : undefined
      setState(
        resolveErrorState<MaiSkillsSnapshot>(res, fallbackData) ?? {
          status: "error",
          message: "Impossible de joindre mAI Web.",
          ...(fallbackData ? { fallbackData } : {}),
        },
      )
      return
    }
    setState({
      status: "ready",
      data: {
        categories: res.categories,
        personal: res.personal,
        templates: res.templates,
        fallback: res.fallback,
        fallbackReason: res.fallbackReason,
      },
    })
  }

  const markSynced = useFocusResync(async () => {
    await load()
    await api.syncRuntimeCatalog()
  })

  const resyncNow = async () => {
    markSynced()
    await load()
    await api.syncRuntimeCatalog()
  }

  createEffect(() => {
    void sdk.scope
    markSynced()
    void load()
  })

  const applySnapshot = (res: Awaited<ReturnType<typeof api.skills.installTemplate>>) => {
    if (!res.ok) {
      showToast({
        variant: "error",
        title: "Erreur Skills mAI",
        description: res.message ?? "Opération impossible.",
      })
      return false
    }
    if (res.templates) {
      setState({
        status: "ready",
        data: {
          categories: res.categories,
          personal: res.personal,
          templates: res.templates,
          fallback: res.fallback,
          fallbackReason: res.fallbackReason,
        },
      })
      void data.location.skill.sync().catch(() => undefined)
      props.onSynced?.()
      return true
    }
    showToast({
      variant: "error",
      title: "Erreur Skills mAI",
      description: "Opération impossible.",
    })
    return false
  }

  const currentSnapshot = createMemo(() => {
    const current = state()
    if (current.status === "ready") return current.data
    if (current.status === "unauthenticated" || current.status === "error") return current.fallbackData
    return undefined
  })

  const filteredTemplates = createMemo(() => {
    const dataSnapshot = currentSnapshot()
    if (!dataSnapshot) return []
    const needle = query().trim().toLowerCase()
    const cat = category()
    return dataSnapshot.templates.filter((tpl) => {
      if (cat !== "all" && tpl.category !== cat) return false
      if (!needle) return true
      return (
        tpl.name.toLowerCase().includes(needle) ||
        tpl.description.toLowerCase().includes(needle) ||
        tpl.instructions.toLowerCase().includes(needle) ||
        tpl.tags.some((t) => t.toLowerCase().includes(needle))
      )
    })
  })

  const filteredPersonal = createMemo(() => {
    const dataSnapshot = currentSnapshot()
    if (!dataSnapshot) return []
    const needle = query().trim().toLowerCase()
    if (!needle) return dataSnapshot.personal
    return dataSnapshot.personal.filter(
      (item) =>
        item.name.toLowerCase().includes(needle) ||
        item.description.toLowerCase().includes(needle) ||
        item.tags.some((t) => t.toLowerCase().includes(needle)),
    )
  })

  const requireAuth = () => {
    if (state().status !== "unauthenticated") return false
    dialog.show(() => <DialogConnectProvider onConnected={() => void load()} />)
    return true
  }

  const installTemplate = async (tpl: MaiSkillTemplateItem) => {
    if (requireAuth()) return
    setBusyId(tpl.id)
    try {
      const res = await api.skills.installTemplate(tpl.id)
      if (applySnapshot(res)) {
        showToast({ variant: "success", title: res.message ?? `${tpl.name} installé` })
      }
    } finally {
      setBusyId(undefined)
    }
  }

  const toggleTemplate = async (tpl: MaiSkillTemplateItem, enabled: boolean) => {
    if (requireAuth()) return
    setBusyId(tpl.id)
    try {
      const targetId = tpl.installedSkillId ?? tpl.id
      const res = await api.skills.updateTemplate(targetId, { isEnabled: enabled })
      if (applySnapshot(res)) {
        showToast({ variant: "default", title: `${tpl.name} ${enabled ? "activé" : "désactivé"}` })
      }
    } finally {
      setBusyId(undefined)
    }
  }

  const removeTemplate = async (tpl: MaiSkillTemplateItem) => {
    if (requireAuth()) return
    setBusyId(tpl.id)
    try {
      const res = await api.skills.removeTemplate(tpl.installedSkillId ?? tpl.id)
      if (applySnapshot(res)) {
        showToast({ variant: "default", title: `${tpl.name} désinstallé` })
      }
    } finally {
      setBusyId(undefined)
    }
  }

  const togglePersonal = async (item: MaiPersonalSkillItem, enabled: boolean) => {
    if (requireAuth()) return
    setBusyId(item.id)
    try {
      const res = await api.skills.updatePersonal(item.id, { isEnabled: enabled })
      if (applySnapshot(res)) {
        showToast({ variant: "default", title: `${item.name} ${enabled ? "activé" : "désactivé"}` })
      }
    } finally {
      setBusyId(undefined)
    }
  }

  const removePersonal = async (item: MaiPersonalSkillItem) => {
    if (requireAuth()) return
    setBusyId(item.id)
    try {
      const res = await api.skills.removePersonal(item.id)
      if (applySnapshot(res)) {
        showToast({ variant: "default", title: `${item.name} supprimé` })
      }
    } finally {
      setBusyId(undefined)
    }
  }

  return (
    <div class="settings-section">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-col gap-0.5">
          <span class="settings-extension-heading text-13-medium">Compétences &amp; modèles (mAI Web)</span>
          <span class="text-12-regular text-v2-text-text-muted">
            Installez et activez vos compétences prêtes à l’emploi et vos skills personnels synchronisés avec mAI Web.
          </span>
        </div>
        <div class="flex items-center gap-2">
          <ExternalLink class="settings-extension-link text-12-regular" href={`${WEB_TOOLS_URL}?tab=skills`}>
            Ouvrir sur mAI Web
          </ExternalLink>
          <Button type="button" size="small" variant="ghost-muted" onClick={() => void resyncNow()}>
            Actualiser
          </Button>
        </div>
      </div>

      {(() => {
        const current = state()
        if (current.status === "loading") {
          return <p class="project-settings-extension-empty-description">Chargement des compétences mAI…</p>
        }
        const notice =
          current.status === "unauthenticated" ? (
            <MaiAuthRequiredNotice message={current.message} onConnected={() => void load()} />
          ) : current.status === "error" ? (
            <div class="flex items-center justify-between gap-2 rounded-lg border border-v2-border-border-danger px-3 py-2 text-12-regular text-v2-state-fg-danger">
              <span>{current.message}</span>
              <Button type="button" size="small" variant="ghost" onClick={() => void load()}>
                Réessayer
              </Button>
            </div>
          ) : null
        const snap = current.status === "ready" ? current.data : current.fallbackData
        if (!snap) return notice

        return (
          <div class="flex flex-col gap-3">
            {notice}
            <Show when={snap.fallback}>
              <div class="rounded-lg border border-v2-border-border-warning bg-v2-background-bg-raised px-3 py-2 text-12-regular text-v2-text-fg-base">
                Synchronisation distante indisponible ({snap.fallbackReason ?? "réseau"}) — catalogue local affiché.
              </div>
            </Show>

            <div class="flex flex-wrap items-center gap-2">
              <div class="min-w-[200px] flex-1">
                <TextInput
                  class="w-full"
                  type="text"
                  appearance="large"
                  placeholder="Rechercher un skill ou un modèle…"
                  value={query()}
                  onInput={(event) => setQuery(event.currentTarget.value)}
                />
              </div>
              <div class="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="small"
                  variant={category() === "all" ? "neutral" : "ghost-muted"}
                  onClick={() => setCategory("all")}
                >
                  Tous
                </Button>
                <For each={snap.categories}>
                  {(cat) => (
                    <Button
                      type="button"
                      size="small"
                      variant={category() === cat.id ? "neutral" : "ghost-muted"}
                      onClick={() => setCategory(cat.id)}
                    >
                      {cat.label}
                    </Button>
                  )}
                </For>
              </div>
            </div>

            <Show when={filteredPersonal().length > 0}>
              <div class="flex flex-col gap-2">
                <span class="text-12-medium text-v2-text-text-muted">Vos skills personnalisés (mAI Web)</span>
                <SettingsList variant="catalog">
                  <For each={filteredPersonal()}>
                    {(item) => {
                      const isBusy = () => busyId() === item.id
                      return (
                        <div class="settings-extension-row">
                          <div class="settings-extension-lead min-w-0 flex-1">
                            <Icon name="post-skill" class="shrink-0 text-v2-icon-icon-muted" />
                            <div class="flex min-w-0 flex-col gap-0.5">
                              <span class="settings-extension-name truncate">{item.name}</span>
                              <Show when={item.description}>
                                <span class="truncate text-12-regular text-v2-text-text-muted">{item.description}</span>
                              </Show>
                            </div>
                          </div>
                          <div class="settings-extension-trailing flex items-center gap-2">
                            <Switch
                              checked={item.enabled}
                              disabled={isBusy()}
                              onChange={(enabled) => void togglePersonal(item, enabled)}
                            >
                              <span class="sr-only">{item.name}</span>
                            </Switch>
                            <Button
                              type="button"
                              size="small"
                              variant="ghost-muted"
                              disabled={isBusy()}
                              onClick={() => void removePersonal(item)}
                            >
                              Supprimer
                            </Button>
                          </div>
                        </div>
                      )
                    }}
                  </For>
                </SettingsList>
              </div>
            </Show>

            <SettingsList variant="catalog">
              <For each={filteredTemplates()}>
                {(tpl) => {
                  const isBusy = () => busyId() === tpl.id
                  return (
                    <div class="settings-extension-row">
                      <div class="settings-extension-lead min-w-0 flex-1">
                        <Icon name="post-skill" class="shrink-0 text-v2-icon-icon-muted" />
                        <div class="flex min-w-0 flex-col gap-0.5">
                          <div class="flex flex-wrap items-center gap-1.5">
                            <span class="settings-extension-name truncate">{tpl.name}</span>
                            <Badge variant="neutral" appearance="compact">
                              {tpl.categoryLabel}
                            </Badge>
                            <Show when={!tpl.tierAllowed}>
                              <Badge variant="subtle" appearance="compact">
                                Forfait {tpl.minTier}
                              </Badge>
                            </Show>
                          </div>
                          <span class="truncate text-12-regular text-v2-text-text-muted">{tpl.description}</span>
                        </div>
                      </div>
                      <div class="settings-extension-trailing flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="small"
                          variant="ghost-muted"
                          onClick={() => dialog.show(() => <SkillTemplateDetailDialog template={tpl} />)}
                        >
                          Détails
                        </Button>
                        <Show
                          when={tpl.installed}
                          fallback={
                            <Button
                              type="button"
                              size="small"
                              variant="neutral"
                              disabled={isBusy() || !tpl.tierAllowed}
                              onClick={() => void installTemplate(tpl)}
                            >
                              {isBusy() ? "Installation…" : "Installer"}
                            </Button>
                          }
                        >
                          <Switch
                            checked={tpl.enabled}
                            disabled={isBusy()}
                            onChange={(enabled) => void toggleTemplate(tpl, enabled)}
                          >
                            <span class="sr-only">{tpl.name}</span>
                          </Switch>
                          <Button
                            type="button"
                            size="small"
                            variant="ghost-muted"
                            disabled={isBusy()}
                            onClick={() => void removeTemplate(tpl)}
                          >
                            Désinstaller
                          </Button>
                        </Show>
                      </div>
                    </div>
                  )
                }}
              </For>
            </SettingsList>
          </div>
        )
      })()}
    </div>
  )
}
