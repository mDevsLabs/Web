import { useRenderer } from "@opentui/solid"
import "./component/spinner-renderable"
import { type SessionInfo } from "@mdevs/mai-client"
import { useClipboard } from "./context/clipboard"
import { useExit } from "./context/exit"
import { getSlashAliases } from "./util/slash-aliases"
import { useRoute } from "./context/route"
import { createMemo } from "solid-js"
import { useTuiApp } from "./context/runtime"
import { useDialog } from "./ui/dialog"
import { DialogIntegration } from "./component/dialog-integration"
import { useClient } from "./context/client"
import { useData } from "./context/data"
import { useSessionTabs } from "./context/session-tabs"
import { useLocation } from "./context/location"
import { useLocal } from "./context/local"
import { DialogModel } from "./component/dialog-model"
import { useConnected } from "./component/use-connected"
import { DialogMcp } from "./component/dialog-mcp"
import { DialogUsage } from "./component/usage"
import { DialogStatus } from "./component/dialog-status"
import { DialogDevices } from "./component/dialog-devices"
import { DialogExecution } from "./component/dialog-execution"
import { DialogMay } from "./component/dialog-may"
import { DialogConfig } from "./component/dialog-config"
import { DialogDebug } from "./component/dialog-debug"
import { DialogDev } from "./component/dialog-dev"
import { DialogThemeList } from "./component/dialog-theme-list"
import { DialogHelp } from "./ui/dialog-help"
import { DialogAgent } from "./component/dialog-agent"
import { DialogSessionList } from "./component/dialog-session-list"
import { DialogOpen, DialogOpenKey } from "./component/dialog-open"
import { useTheme } from "./context/theme"
import { useToast } from "./ui/toast"
import { openUrl } from "@mdevs/mai-util/open"
import { usePromptRef } from "./context/prompt"
import { useConfig } from "./config"
import { newSessionLocation } from "./config/new-session-location"
import { useUpdateNotification } from "./context/update-notification"
import { CommandPaletteDialog } from "./component/command-palette"
import { COMMAND_PALETTE_COMMAND, type KeymapCommand } from "./context/keymap"

import { DialogVariant } from "./component/dialog-variant"
import { setTerminalTitle } from "./util/renderer"
import { usePanel } from "./context/panel"

// Stopped while the media viewer is open: it shows one session's media, over that session.

export type AppCommandsContext = {
  app: ReturnType<typeof useTuiApp>
  config: ReturnType<typeof useConfig>
  route: ReturnType<typeof useRoute>
  renderer: ReturnType<typeof useRenderer>
  dialog: ReturnType<typeof useDialog>
  local: ReturnType<typeof useLocal>
  sessionTabs: ReturnType<typeof useSessionTabs>
  panels: ReturnType<typeof usePanel>
  client: ReturnType<typeof useClient>
  toast: ReturnType<typeof useToast>
  updater: ReturnType<typeof useUpdateNotification>
  theme: ReturnType<typeof useTheme>
  mode: () => "light" | "dark"
  supports: (mode: "light" | "dark") => boolean
  setMode: (mode: "light" | "dark") => void
  locked: () => boolean
  lock: () => void
  unlock: () => void
  data: ReturnType<typeof useData>
  location: ReturnType<typeof useLocation>
  exit: ReturnType<typeof useExit>
  promptRef: ReturnType<typeof usePromptRef>
  clipboard: ReturnType<typeof useClipboard>
  openSessions: () => SessionInfo[]
  setOpenSessions: (next: SessionInfo[]) => void
  connected: ReturnType<typeof useConnected>
  maiSignedIn: () => boolean
  setMaiSignedIn: (value: boolean) => void
  refreshMaiAuthStatus: () => Promise<void>
  logoutMaiAccount: () => Promise<void>
  terminalTitleEnabled: () => boolean
  pasteSummaryEnabled: () => boolean
}

export function createAppCommands(ctx: AppCommandsContext) {
  const {
    config,
    route,
    renderer,
    dialog,
    local,
    sessionTabs,
    client,
    toast,
    updater,
    mode,
    supports,
    setMode,
    locked,
    lock,
    unlock,
    data,
    location,
    exit,
    openSessions,
    setOpenSessions,
    connected,
    maiSignedIn,
    setMaiSignedIn,
    logoutMaiAccount,
    terminalTitleEnabled,
    pasteSummaryEnabled,
  } = ctx

  const appCommands = createMemo(() =>
    [
      {
        name: COMMAND_PALETTE_COMMAND,
        title: "Afficher la palette de commandes",
        category: "Système",
        palette: undefined,
        run: () => {
          dialog.replace(() => <CommandPaletteDialog />)
        },
      },
      {
        name: "session.list",
        title: "Changer de session",
        category: "Session",
        suggested: data.session.list().length > 0,
        slash: { name: "sessions", aliases: [...getSlashAliases("sessions")] },
        run: () => {
          dialog.replace(() => <DialogSessionList />)
        },
      },
      {
        name: "session.new",
        title: "Nouvelle session",
        suggested: route.data.type === "session",
        category: "Session",
        slash: { name: "new", aliases: [...getSlashAliases("new")] },
        run: () => {
          const model = local.model.current()
          const agent = local.agent.current()
          const current =
            route.data.type === "session"
              ? (data.session.get(route.data.sessionID)?.location ?? location.ref)
              : undefined
          route.navigate({
            type: "home",
            location: newSessionLocation(
              config.data.session.new_location,
              data.location.default().directory,
              current,
              location.error?.location,
            ),
          })
          if (agent) local.agent.set(agent.id)
          if (model) local.model.set(model)
          dialog.clear()
        },
      },
      {
        name: "session.clear",
        title: "Effacer la session",
        category: "Session",
        slash: { name: "clear", aliases: [...getSlashAliases("clear")] },
        run: () => {
          const model = local.model.current()
          const agent = local.agent.current()
          const current =
            route.data.type === "session"
              ? (data.session.get(route.data.sessionID)?.location ?? location.ref)
              : undefined
          sessionTabs.close()
          route.navigate({
            type: "home",
            location: newSessionLocation(
              config.data.session.new_location,
              data.location.default().directory,
              current,
              location.error?.location,
            ),
          })
          if (agent) local.agent.set(agent.id)
          if (model) local.model.set(model)
          dialog.clear()
        },
      },
      {
        name: "open.menu",
        title: "Ouvrir une session ou un projet",
        category: "Session",
        slash: { name: "open", aliases: [...getSlashAliases("open")] },
        run: () => {
          if (dialog.key === DialogOpenKey) return
          dialog.replace(() => <DialogOpen sessions={openSessions()} onLoad={setOpenSessions} />, undefined, {
            key: DialogOpenKey,
            size: "large",
          })
        },
      },
      ...Array.from({ length: 9 }, (_, i) => ({
        name: `session.quick_switch.${i + 1}`,
        title: `Aller à la session rapide ${i + 1}`,
        category: "Session",
        palette: undefined,
        enabled: () => !sessionTabs.enabled(),
        run: () => local.session.quickSwitch(i + 1),
      })),
      {
        name: "session.tab.next",
        title: "Onglet suivant",
        category: "Session",
        palette: undefined,
        enabled: sessionTabs.enabled,
        run: () => sessionTabs.cycle(1),
      },
      {
        name: "session.tab.previous",
        title: "Onglet précédent",
        category: "Session",
        palette: undefined,
        enabled: sessionTabs.enabled,
        run: () => sessionTabs.cycle(-1),
      },
      {
        name: "session.tab.next_unread",
        title: "Onglet non lu suivant",
        category: "Session",
        palette: undefined,
        enabled: sessionTabs.enabled,
        run: () => sessionTabs.cycleUnread(1),
      },
      {
        name: "session.tab.previous_unread",
        title: "Onglet non lu précédent",
        category: "Session",
        palette: undefined,
        enabled: sessionTabs.enabled,
        run: () => sessionTabs.cycleUnread(-1),
      },
      {
        name: "session.tab.close",
        title: "Fermer l’onglet",
        category: "Session",
        enabled: sessionTabs.enabled,
        run: () => sessionTabs.close(),
      },
      {
        name: "session.tab.reopen",
        title: "Rouvrir l’onglet fermé",
        category: "Session",
        enabled: sessionTabs.enabled,
        run: () => sessionTabs.reopen(),
      },
      ...Array.from({ length: 10 }, (_, i) => ({
        name: `session.tab.select.${i + 1}`,
        title: `Aller à l’onglet ${i + 1}`,
        category: "Session",
        palette: undefined,
        enabled: sessionTabs.enabled,
        run: () => sessionTabs.selectIndex(i),
      })),
      {
        name: "model.list",
        title: "Changer de modèle",
        suggested: true,
        category: "Agent",
        slash: { name: "models", aliases: [...getSlashAliases("models")] },
        run: () => {
          dialog.replace(() => <DialogModel />)
        },
      },
      {
        name: "model.cycle_recent",
        title: "Modèle suivant",
        category: "Agent",
        palette: undefined,
        run: () => {
          local.model.cycle(1)
        },
      },
      {
        name: "model.cycle_recent_reverse",
        title: "Modèle précédent",
        category: "Agent",
        palette: undefined,
        run: () => {
          local.model.cycle(-1)
        },
      },
      {
        name: "model.cycle_favorite",
        title: "Modèle favori suivant",
        category: "Agent",
        palette: undefined,
        run: () => {
          local.model.cycleFavorite(1)
        },
      },
      {
        name: "model.cycle_favorite_reverse",
        title: "Modèle favori précédent",
        category: "Agent",
        palette: undefined,
        run: () => {
          local.model.cycleFavorite(-1)
        },
      },
      {
        name: "agent.list",
        title: "Changer d’agent",
        category: "Agent",
        slash: { name: "agents", aliases: [...getSlashAliases("agents")] },
        run: () => {
          dialog.replace(() => <DialogAgent />)
        },
      },
      {
        name: "usage.show",
        title: "Voir l’utilisation",
        category: "Agent",
        slash: { name: "usage", aliases: [...getSlashAliases("usage")] },
        run: () => {
          dialog.replace(() => <DialogUsage />)
        },
      },
      {
        name: "mcp.list",
        title: "Serveurs et modèles MCP",
        category: "Agent",
        slash: { name: "mcps", aliases: [...getSlashAliases("mcps")] },
        run: () => {
          dialog.replace(() => <DialogMcp />)
        },
      },
      {
        name: "agent.cycle",
        title: "Agent suivant",
        category: "Agent",
        palette: undefined,
        run: () => {
          local.agent.move(1)
        },
      },
      {
        name: "variant.cycle",
        title: "Variante suivante",
        category: "Agent",
        run: () => {
          local.model.variant.cycle()
        },
      },
      {
        name: "variant.list",
        title: "Changer la variante du modèle",
        category: "Agent",
        palette: local.model.variant.list().length === 0 ? undefined : (true as const),
        slash: { name: "variants", aliases: [...getSlashAliases("variants")] },
        run: () => {
          if (local.model.variant.list().length === 0) {
            return toast.show({
              title: "Aucune variante disponible",
              message: "Le modèle actuel ne prend en charge aucune variante.",
              variant: "info",
            })
          }
          dialog.replace(() => <DialogVariant />)
        },
      },
      {
        name: "agent.cycle.reverse",
        title: "Agent précédent",
        category: "Agent",
        palette: undefined,
        run: () => {
          local.agent.move(-1)
        },
      },
      ...(!maiSignedIn()
        ? [
            {
              name: "provider.connect",
              title: "Compte mAI (Connexion & Quota)",
              suggested: !connected(),
              slash: { name: "login", aliases: [...getSlashAliases("login")] },
              run: () => {
                dialog.replace(() => (
                  <DialogIntegration onConnected={() => dialog.clear()} onAuthChange={(auth) => setMaiSignedIn(auth)} />
                ))
              },
              category: "Compte mAI",
            },
          ]
        : [
            {
              name: "provider.logout",
              title: "Se déconnecter de mAI",
              slash: { name: "logout", aliases: [...getSlashAliases("logout")] },
              run: () => {
                void logoutMaiAccount()
              },
              category: "Compte mAI",
            },
          ]),
      {
        name: "mai.settings",
        title: "Ouvrir les paramètres",
        suggested: true,
        slash: { name: "settings", aliases: [...getSlashAliases("settings")] },
        run: () => {
          dialog.replace(() => <DialogConfig />)
        },
        category: "Système",
      },
      {
        name: "mai.status",
        title: "Afficher l’état (appareil & MCP)",
        slash: { name: "status", aliases: [...getSlashAliases("status")] },
        run: () => {
          dialog.replace(() => <DialogStatus />)
        },
        category: "Système",
      },
      {
        name: "mai.devices",
        title: "Appareils et dossiers autorisés",
        suggested: true,
        slash: { name: "appareils", aliases: [...getSlashAliases("appareils")] },
        run: () => {
          dialog.replace(() => <DialogDevices />, undefined, { size: "large" })
        },
        category: "Appareils & Exécutions",
      },
      {
        name: "mai.execution",
        title: "Exécutions et synchronisation mAI Web",
        suggested: true,
        slash: { name: "execution", aliases: [...getSlashAliases("execution")] },
        run: () => {
          dialog.replace(() => <DialogExecution />, undefined, { size: "large" })
        },
        category: "Appareils & Exécutions",
      },
      {
        name: "mai.may",
        title: "May — fil unique Cloud",
        slash: { name: "may", aliases: [...getSlashAliases("may")] },
        run: () => {
          dialog.replace(() => <DialogMay />, undefined, { size: "large" })
        },
        category: "Compte mAI",
      },
      ...(updater.open
        ? [
            {
              name: "mai.update",
              title: "Mettre à jour mAICLI",
              slash: { name: "update", aliases: [...getSlashAliases("update")] },
              run: () => updater.open?.("manual"),
              category: "Système",
            },
          ]
        : []),
      ...(client.restart
        ? [
            {
              name: "service.restart",
              title: "Redémarrer le service",
              slash: { name: "restart", aliases: [...getSlashAliases("restart")] },
              run: async () => {
                const restart = client.restart
                if (!restart) return
                dialog.clear()
                toast.show({ variant: "info", message: "Redémarrage du service…", duration: 30000 })
                // restart resolves once the replacement service is healthy; the
                // event stream reattaches through the reconnect loop.
                await restart()
                  .then(() => toast.show({ variant: "success", message: "Service redémarré" }))
                  .catch(toast.error)
              },
              category: "Système",
            },
          ]
        : []),
      {
        name: "location.reload",
        title: "Recharger la configuration",
        slash: { name: "reload", aliases: [...getSlashAliases("reload")] },
        run: async () => {
          dialog.clear()
          toast.show({ variant: "info", message: "Rechargement de la configuration…", duration: 30000 })
          await client.api.location
            .reload()
            .then(() => {
              toast.show({ variant: "success", message: "Configuration rechargée" })
            })
            .catch(toast.error)
        },
        category: "Système",
      },
      {
        name: "mai.debug",
        title: "Informations de débogage",
        slash: { name: "debug" },
        run: () => {
          dialog.replace(() => <DialogDebug />)
        },
        category: "Système",
      },
      {
        name: "mai.dev",
        title: "Mode Dev · Synchronisation upstream et conflits",
        slash: { name: "dev" },
        run: () => {
          dialog.replace(() => <DialogDev />)
        },
        category: "Système",
      },
      {
        name: "theme.switch",
        title: "Changer de thème",
        slash: { name: "themes", aliases: [...getSlashAliases("themes")] },
        run: () => {
          dialog.replace(() => <DialogThemeList />)
        },
        category: "Système",
      },
      {
        name: "theme.switch_mode",
        title: mode() === "dark" ? "Passer en mode clair" : "Passer en mode sombre",
        palette: undefined,
        enabled: () => supports(mode() === "dark" ? "light" : "dark"),
        run: () => {
          setMode(mode() === "dark" ? "light" : "dark")
          dialog.clear()
        },
        category: "Système",
      },
      {
        name: "theme.mode.lock",
        title: locked() ? "Déverrouiller le mode du thème" : "Verrouiller le mode du thème",
        palette: undefined,
        run: () => {
          if (locked()) unlock()
          else lock()
          dialog.clear()
        },
        category: "Système",
      },
      {
        name: "help.show",
        title: "Aide",
        slash: { name: "help", aliases: [...getSlashAliases("help")] },
        run: () => {
          dialog.replace(() => <DialogHelp />)
        },
        category: "Système",
      },
      {
        name: "docs.open",
        title: "Ouvrir la documentation",
        run: () => {
          openUrl("https://mai-officiel.vercel.app/docs").catch(() => {})
          dialog.clear()
        },
        category: "Système",
      },
      {
        name: "app.exit",
        title: "Quitter l’application",
        slash: { name: "exit", aliases: [...getSlashAliases("exit")] },
        run: () => exit(),
        category: "Système",
      },
      {
        name: "app.debug",
        title: "Afficher/masquer le panneau de débogage",
        category: "Système",
        palette: undefined,
        run: () => {
          renderer.toggleDebugOverlay()
          dialog.clear()
        },
      },
      {
        name: "app.console",
        title: "Afficher/masquer la console",
        category: "Système",
        run: () => {
          renderer.console.toggle()
          dialog.clear()
        },
      },
      {
        name: "terminal.suspend",
        title: "Suspendre le terminal",
        category: "Système",
        palette: undefined,
        enabled: process.platform !== "win32",
        run: async () => {
          await renderer.suspend()
          process.once("SIGCONT", () => renderer.resume())
          process.kill(0, "SIGTSTP")
        },
      },
      {
        name: "terminal.title.toggle",
        title: terminalTitleEnabled() ? "Désactiver le titre du terminal" : "Activer le titre du terminal",
        category: "Système",
        palette: undefined,
        run: () => {
          const next = !terminalTitleEnabled()
          if (!next) setTerminalTitle(renderer, "")
          void config
            .update((draft) => {
              draft.terminal = { ...draft.terminal, title: next }
            })
            .catch(toast.error)
          dialog.clear()
        },
      },
      {
        name: "app.toggle.animations",
        title: (config.data.animations ?? true) ? "Désactiver les animations" : "Activer les animations",
        category: "Système",
        palette: undefined,
        run: () => {
          void config
            .update((draft) => {
              draft.animations = !(config.data.animations ?? true)
            })
            .catch(toast.error)
          dialog.clear()
        },
      },
      {
        name: "app.toggle.file_context",
        title: (config.data.prompt?.editor ?? true) ? "Désactiver le contexte éditeur" : "Activer le contexte éditeur",
        category: "Système",
        palette: undefined,
        run: () => {
          void config
            .update((draft) => {
              draft.prompt = { ...draft.prompt, editor: !(config.data.prompt?.editor ?? true) }
            })
            .catch(toast.error)
          dialog.clear()
        },
      },
      {
        name: "app.toggle.diffwrap",
        title:
          (config.data.diffs?.wrap ?? "word") === "word"
            ? "Désactiver le retour à la ligne des diffs"
            : "Activer le retour à la ligne des diffs",
        category: "Système",
        palette: undefined,
        run: () => {
          void config
            .update((draft) => {
              draft.diffs = {
                ...draft.diffs,
                wrap: (config.data.diffs?.wrap ?? "word") === "word" ? "none" : "word",
              }
            })
            .catch(toast.error)
          dialog.clear()
        },
      },
      {
        name: "app.toggle.paste_summary",
        title: pasteSummaryEnabled() ? "Désactiver le résumé des collages" : "Activer le résumé des collages",
        category: "Système",
        palette: undefined,
        run: () => {
          void config
            .update((draft) => {
              draft.prompt = { ...draft.prompt, paste: pasteSummaryEnabled() ? "full" : "compact" }
            })
            .catch(toast.error)
          dialog.clear()
        },
      },
    ].map(
      ({ name, category, ...command }) =>
        ({
          id: name,
          group: category,
          bind: false,
          palette: true as const,
          ...command,
        }) satisfies KeymapCommand,
    ),
  )

  return appCommands
}
