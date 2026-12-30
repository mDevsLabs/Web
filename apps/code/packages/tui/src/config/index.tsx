export * as Config from "."

import { createBindingLookup } from "@opentui/keymap/extras"
import { Vcs } from "@mdevs/mai-schema/vcs"
import { Schema } from "effect"
import { createContext, createMemo, onCleanup, type JSX, useContext } from "solid-js"
import { createStore, reconcile } from "solid-js/store"
import { safeWatch } from "../util/watch"
import { existsSync, lstatSync, realpathSync } from "node:fs"
import path from "path"
import { TuiKeybind } from "./keybind"

export interface Interface {
  readonly path?: string
  readonly get: () => Promise<Info>
  readonly update: (update: (draft: any) => void) => Promise<Info>
}

export const AttentionSoundName = Schema.Literals([
  "default",
  "question",
  "permission",
  "error",
  "done",
  "subagent_done",
])
export type AttentionSoundName = Schema.Schema.Type<typeof AttentionSoundName>
export type AttentionSoundPaths = Partial<Record<AttentionSoundName, string>>

export const MiniWorkSpinner = Schema.Literals([
  "block-soft-slide",
  "block-soft-sweep",
  "block-low-comet",
  "block-low-duet",
  "block-shuttle",
  "block-bridge",
  "block-squeeze",
  "small-toggle",
  "square-toggle",
  "grow-shrink",
  "quadrant-orbit",
  "crosshatch",
  "density-wave",
  "seed",
])
export type MiniWorkSpinner = Schema.Schema.Type<typeof MiniWorkSpinner>

export const Plugin = Schema.Union([
  Schema.String,
  Schema.Struct({
    package: Schema.String.annotate({ description: "Nom ou chemin du paquet du plugin" }),
    options: Schema.optional(Schema.Record(Schema.String, Schema.Any)).annotate({
      description: "Options transmises au plugin",
    }),
  }),
])

export const DiffSource = Schema.Union([Vcs.Mode, Schema.Literal("turn")])
export type DiffSource = Schema.Schema.Type<typeof DiffSource>

export const CopyMode = Schema.Literals(["manual", "select", "primary", "both"])
export type CopyMode = Schema.Schema.Type<typeof CopyMode>

export function copyMode(config: Pick<Info, "terminal">): CopyMode {
  if (config.terminal?.copy) return config.terminal.copy
  if (process.platform === "win32") return "manual"
  return process.platform === "linux" ? "both" : "select"
}

export const Cursor = Schema.Struct({
  style: Schema.optional(Schema.Literals(["block", "underline", "line", "default"])).annotate({
    description: "Forme du curseur. Utilisez 'default' pour conserver le réglage du terminal",
  }),
  blinking: Schema.optional(Schema.Boolean).annotate({
    description: "Indique si le curseur clignote. Sans effet quand style vaut 'default'",
  }),
}).annotate({ description: "Réglages du curseur du terminal" })

export const Info = Schema.Struct({
  theme: Schema.optional(
    Schema.Struct({
      name: Schema.optional(Schema.String).annotate({ description: "Nom du thème" }),
      mode: Schema.optional(Schema.Literals(["system", "dark", "light"])).annotate({
        description: "Mode de couleur ; 'system' suit le terminal",
      }),
    }),
  ).annotate({ description: "Réglages du thème de couleurs" }),
  keybinds: Schema.optional(TuiKeybind.KeybindOverrides).annotate({ description: "Raccourcis clavier personnalisés" }),
  plugins: Schema.optional(Schema.Array(Plugin)).annotate({
    description: "Directives d'activation des plugins et déclarations de paquets externes, dans l'ordre",
  }),
  leader: Schema.optional(
    Schema.Struct({
      timeout: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))).annotate({
        description: "Temps d'attente en millisecondes d'une touche après la touche leader",
      }),
    }),
  ).annotate({ description: "Comportement de la touche leader" }),
  scroll: Schema.optional(
    Schema.Struct({
      speed: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0.001))).annotate({
        description: "Distance de défilement par cycle d'entrée",
      }),
      acceleration: Schema.optional(Schema.Boolean).annotate({
        description: "Accélérer le défilement en cas d'entrée répétée",
      }),
    }),
  ).annotate({ description: "Comportement du défilement" }),
  attention: Schema.optional(
    Schema.Struct({
      notifications: Schema.optional(Schema.Boolean).annotate({ description: "Afficher les notifications système" }),
      sound: Schema.optional(Schema.Boolean).annotate({ description: "Jouer les sons d'attention" }),
      volume: Schema.optional(
        Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
      ).annotate({ description: "Volume des sons d'attention, de 0 à 1" }),
      sound_pack: Schema.optional(Schema.String).annotate({
        description: "Identifiant du pack de sons d'attention actif",
      }),
      sounds: Schema.optional(Schema.Record(AttentionSoundName, Schema.optionalKey(Schema.String))).annotate({
        description: "Fichiers de sons remplacés par événement d'attention",
      }),
    }),
  ).annotate({ description: "Réglages des notifications système et des sons" }),
  diffs: Schema.optional(
    Schema.Struct({
      source: Schema.optional(DiffSource).annotate({
        description:
          "Source initiale du diff ; 'branch' par défaut (branche et modifications non validées). 'turn' montre le dernier tour de la session et revient à 'branch' hors session",
      }),
      wrap: Schema.optional(Schema.Literals(["word", "none"])).annotate({
        description: "Comportement de retour à la ligne dans le diff",
      }),
      tree: Schema.optional(Schema.Boolean).annotate({ description: "Afficher l'arborescence des fichiers du diff" }),
      single: Schema.optional(Schema.Boolean).annotate({
        description: "Afficher uniquement le correctif du fichier sélectionné",
      }),
      fullscreen: Schema.optional(Schema.Boolean).annotate({
        description: "Ouvrir le panneau latéral du diff en plein écran ; mémorise le dernier choix plein écran",
      }),
      view: Schema.optional(Schema.Literals(["auto", "split", "unified"])).annotate({
        description: "Disposition du diff ; 'auto' choisit une disposition selon la largeur disponible",
      }),
    }),
  ).annotate({ description: "Réglages de présentation du diff" }),
  terminal: Schema.optional(
    Schema.Struct({
      title: Schema.optional(Schema.Boolean).annotate({
        description: "Mettre à jour le titre de la fenêtre du terminal",
      }),
      copy: Schema.optional(CopyMode).annotate({
        description:
          "Copier le texte manuellement, ou à la sélection vers le presse-papiers ('select'), la sélection primaire pour coller au clic du milieu ('primary'), ou les deux",
      }),
    }),
  ).annotate({ description: "Réglages d'intégration du terminal" }),
  prompt: Schema.optional(
    Schema.Struct({
      editor: Schema.optional(Schema.Boolean).annotate({
        description: "Inclure le fichier ou la sélection de l'éditeur actif dans le contexte du prompt",
      }),
      paste: Schema.optional(Schema.Literals(["compact", "full"])).annotate({
        description: "Afficher les gros collages comme des espaces réservés compacts ou en texte complet",
      }),
      image_preview: Schema.optional(Schema.Boolean).annotate({
        description: "Afficher les aperçus des pièces jointes image au-dessus de la saisie",
      }),
      hints: Schema.optional(Schema.Boolean).annotate({
        description: "Afficher les indications de raccourcis de la palette d'agents et de commandes sous la saisie",
      }),
    }),
  ).annotate({ description: "Comportement de la saisie des prompts" }),
  session: Schema.optional(
    Schema.Struct({
      sidebar: Schema.optional(Schema.Literals(["auto", "hide"])).annotate({
        description: "Visibilité de la barre latérale des sessions ; 'auto' l'affiche quand la place le permet",
      }),
      scrollbar: Schema.optional(Schema.Boolean).annotate({
        description: "Afficher la barre de défilement de la transcription de la session",
      }),
      submit_scroll: Schema.optional(Schema.Literals(["bottom", "keep"])).annotate({
        description:
          "Aller au dernier message lors de l'envoi d'un prompt, ou garder la position actuelle dans la transcription",
      }),
      thinking: Schema.optional(Schema.Literals(["show", "hide"])).annotate({
        description: "Afficher ou masquer le raisonnement du modèle par défaut",
      }),
      grouping: Schema.optional(Schema.Literals(["auto", "none"])).annotate({
        description: "Grouper automatiquement les éléments liés de la transcription ou les afficher séparément",
      }),
      verbosity: Schema.optional(Schema.Literals(["low", "medium", "high"])).annotate({
        description:
          "Niveau de détail de la transcription : low résume chaque suite d'outils et de pensées, high ouvre les groupes d'exploration et d'instructions",
      }),
      image_preview: Schema.optional(Schema.Boolean).annotate({
        description:
          "Afficher les images des pièces jointes utilisateur et des résultats d'outils dans la transcription",
      }),
      tps: Schema.optional(Schema.Boolean).annotate({
        description: "Afficher les jetons de sortie par seconde pendant le flux du modèle",
      }),
      markdown: Schema.optional(Schema.Literals(["source", "rendered"])).annotate({
        description: "Afficher les marqueurs Markdown ou les masquer dans le contenu rendu de la transcription",
      }),
      default_mode: Schema.optional(Schema.Literals(["build", "chat", "plan"])).annotate({
        description: "Mode par défaut des nouvelles sessions (Agent, Chat ou Plan)",
      }),
      new_location: Schema.optional(Schema.Literals(["launch", "inherit"])).annotate({
        description:
          "Démarrer les nouvelles sessions dans le répertoire de lancement de la TUI ou hériter de l'emplacement de la session active",
      }),
      permissions: Schema.optional(Schema.Literals(["prompt", "autoaccept"])).annotate({
        description: "Demander confirmation pour les permissions ou les accepter automatiquement",
      }),
    }),
  ).annotate({ description: "Réglages de présentation de la transcription des sessions" }),
  tabs: Schema.optional(
    Schema.Struct({
      mode: Schema.optional(Schema.Literals(["auto", "on", "off"])).annotate({
        description:
          "Utiliser les onglets de session toujours, jamais, ou quand l'environnement du terminal les prend en charge",
      }),
      enabled: Schema.optional(Schema.Boolean).annotate({
        description: "Ancien bouton d'onglets ; utilisez plutôt mode",
      }),
      scope: Schema.optional(Schema.Literals(["global", "cwd"])).annotate({
        description: "Partager les onglets globalement ou garder un ensemble distinct par répertoire de travail",
      }),
      layout: Schema.optional(Schema.Literals(["horizontal", "vertical"])).annotate({
        description: "Afficher les onglets dans une bande horizontale ou une barre latérale verticale",
      }),
      indicators: Schema.optional(Schema.Literals(["status", "numbers"])).annotate({
        description: "Afficher les icônes de statut ou toujours afficher les numéros d'onglet",
      }),
    }),
  ).annotate({ description: "Réglages de la bande d'onglets" }),
  mini: Schema.optional(
    Schema.Struct({
      thinking: Schema.optional(Schema.Literals(["show", "hide"])).annotate({
        description: "Afficher ou masquer le raisonnement du modèle",
      }),
      tools: Schema.optional(Schema.Literals(["show", "hide"])).annotate({
        description: "Afficher ou masquer les appels d'outils et le texte de l'assistant qui les précède",
      }),
      shell_output: Schema.optional(Schema.Literals(["show", "hide"])).annotate({
        description: "Afficher ou masquer la sortie brute de l'outil shell",
      }),
      turn_summary: Schema.optional(Schema.Literals(["show", "hide"])).annotate({
        description: "Afficher ou masquer le résumé de l'agent, du modèle et de la durée dans l'historique",
      }),
      footer: Schema.optional(Schema.Literals(["show", "hide"])).annotate({
        description:
          "Afficher ou masquer les détails persistants d'activité, de modèle, d'usage et de contexte dans le pied de page",
      }),
      splash: Schema.optional(Schema.Literals(["show", "hide"])).annotate({
        description: "Afficher ou masquer les bannières d'entrée et de sortie",
      }),
      work_spinner: Schema.optional(MiniWorkSpinner).annotate({
        description: "Animation de l'indicateur de travail dans le pied de page Mini (par défaut : block-soft-slide)",
      }),
      mono: Schema.optional(Schema.Boolean).annotate({
        description: "Utiliser une sortie ASCII monochrome",
      }),
      replay: Schema.optional(Schema.Boolean).annotate({
        description: "Restaurer l'historique de session à la reprise et au redimensionnement du terminal",
      }),
      replay_limit: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))).annotate({
        description: "Nombre maximal de messages récents restaurés pendant la relecture",
      }),
    }),
  ).annotate({ description: "Réglages de présentation de la transcription Mini" }),
  debug: Schema.optional(
    Schema.Struct({
      devtools: Schema.optional(Schema.Boolean).annotate({ description: "Afficher la barre de débogage DevTools" }),
      timing: Schema.optional(Schema.Boolean).annotate({
        description: "Afficher les diagnostics du délai du premier affichage",
      }),
      turn_tokens: Schema.optional(Schema.Union([Schema.Boolean, Schema.Literal("verbose")])).annotate({
        description:
          "Afficher les diagnostics d'usage des jetons par tour, éventuellement avec les entrées des appels d'outils",
      }),
    }),
  ).annotate({ description: "Réglages de débogage" }),
  experimental: Schema.optional(Schema.Record(Schema.String, Schema.Boolean)).annotate({
    description: "Fonctionnalités expérimentales susceptibles de changer ou d'être supprimées à tout moment",
  }),
  animations: Schema.optional(Schema.Boolean).annotate({ description: "Activer les animations de l'interface" }),
  spinner_style: Schema.optional(
    Schema.Literals(["braille", "pulse", "orbit", "wave", "prism", "sparkle", "bounce", "blocks"]),
  ).annotate({ description: "Style d'indicateur animé dans la TUI" }),
  highlights: Schema.optional(Schema.Boolean).annotate({
    description: "Afficher une fois les nouveautés de la version après une mise à jour de mAICLI",
  }),
  mouse: Schema.optional(Schema.Boolean).annotate({ description: "Activer la capture de la souris par le terminal" }),
  cursor: Schema.optional(Cursor),
})
export type Info = Schema.Schema.Type<typeof Info>

export type Resolved = Omit<Info, "attention" | "cursor" | "keybinds" | "leader" | "mouse" | "session" | "tabs"> & {
  attention: {
    notifications: boolean
    sound: boolean
    volume: number
    sound_pack: string
    sounds: AttentionSoundPaths
  }
  keybinds: TuiKeybind.BindingLookupView
  leader: { timeout: number }
  mouse: boolean
  cursor: {
    style: "block" | "underline" | "line" | "default"
    blinking: boolean
  }
  session: Omit<NonNullable<Info["session"]>, "default_mode" | "new_location" | "permissions" | "tps"> & {
    default_mode: "build" | "chat" | "plan"
    new_location: "launch" | "inherit"
    permissions: "prompt" | "autoaccept"
    tps: boolean
  }
  tabs: {
    mode: "auto" | "on" | "off"
    enabled: boolean
    scope: "global" | "cwd"
    layout: "horizontal" | "vertical"
    indicators: "status" | "numbers"
  }
}

export function resolve(
  input: Info,
  options: { terminalSuspend: boolean; environment?: Readonly<Record<string, string | undefined>> },
): Resolved {
  const tabsMode = input.tabs?.mode ?? (input.tabs?.enabled === undefined ? "auto" : input.tabs.enabled ? "on" : "off")
  const environment = options.environment ?? process.env
  const keybinds: TuiKeybind.KeybindOverrides = { ...input.keybinds }
  if (!options.terminalSuspend) {
    keybinds["terminal.suspend"] = "none"
    if (keybinds["input.undo"] === undefined) {
      const inputUndo = TuiKeybind.defaultValue("input.undo")
      keybinds["input.undo"] = ["ctrl+z", ...(typeof inputUndo === "string" ? inputUndo.split(",") : [])]
        .filter((value, index, values) => values.indexOf(value) === index)
        .join(",")
    }
  }

  return {
    ...input,
    attention: {
      notifications: input.attention?.notifications ?? false,
      sound: input.attention?.sound ?? false,
      volume: input.attention?.volume ?? 0.4,
      sound_pack: input.attention?.sound_pack ?? "mai.default",
      sounds: input.attention?.sounds ?? {},
    },
    keybinds: createBindingLookup(TuiKeybind.toBindingConfig(TuiKeybind.parse(keybinds)), {
      bindingDefaults: TuiKeybind.bindingDefaults(),
    }),
    leader: { timeout: input.leader?.timeout ?? 2000 },
    mouse: input.mouse ?? true,
    cursor: {
      style: input.cursor?.style ?? "block",
      blinking: input.cursor?.blinking ?? true,
    },
    session: {
      ...input.session,
      default_mode: input.session?.default_mode ?? "build",
      new_location: input.session?.new_location ?? "launch",
      permissions: input.session?.permissions ?? "prompt",
      tps: input.session?.tps ?? true,
    },
    tabs: {
      ...input.tabs,
      mode: tabsMode,
      // herdr sets HERDR_ENV; Herdr.app (herdr-core) panes set HC_TERMINAL_ID instead.
      enabled:
        tabsMode === "on" || (tabsMode === "auto" && environment.HERDR_ENV !== "1" && !environment.HC_TERMINAL_ID),
      scope: input.tabs?.scope ?? "cwd",
      layout: input.tabs?.layout ?? "horizontal",
      indicators: input.tabs?.indicators ?? "status",
    },
  }
}

const ConfigContext = createContext<{
  data: Resolved
  path?: string
  update: Interface["update"]
}>()

export function ConfigProvider(props: {
  config: Resolved
  service?: Interface
  options?: { terminalSuspend: boolean; environment?: Readonly<Record<string, string | undefined>> }
  children: JSX.Element
}) {
  const [config, setConfig] = createStore(props.config)
  const host = props.service
  const apply = (info: Info) => setConfig(reconcile(resolve(info, props.options ?? { terminalSuspend: true })))
  let pending: Promise<unknown> = Promise.resolve()
  // Saves run in order, but only the newest queued save applies its result: applying a superseded one would show
  // an intermediate state (e.g. a theme preview the user moved past) until the queue drains.
  let latest = 0
  // The newest successful result that was skipped. If the newest save then fails, this is what the file holds.
  let skipped: Info | undefined
  const settle = (id: number, info: Info) => {
    if (id !== latest) {
      skipped = info
      return
    }
    skipped = undefined
    apply(info)
  }
  const update: Interface["update"] = async (update) => {
    if (!host) throw new Error("Les mises à jour de configuration ne sont pas disponibles")
    const id = ++latest
    const save = pending.then(async () => {
      const info = await host.update(update).catch((error) => {
        if (id === latest && skipped) settle(id, skipped)
        throw error
      })
      settle(id, info)
      return info
    })
    pending = save.catch(() => {})
    return save
  }
  const watchers = host?.path
    ? watchFile(host.path, () => {
        const id = latest
        pending = pending
          .then(() => host.get())
          // A save queued after this reload applies a newer state that already includes the file's contents.
          .then((info) => settle(id, info))
          .catch(() => {})
      })
    : []
  onCleanup(() => watchers.forEach((watcher) => watcher?.close()))
  return (
    <ConfigContext.Provider value={{ data: config, path: host?.path, update }}>{props.children}</ConfigContext.Provider>
  )
}

// Editing a symlinked file's target changes nothing in the link's directory, so also watch the target's directory.
function watchFile(file: string, reload: () => void) {
  const watcher = safeWatch(path.dirname(file), reload)
  if (!lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() || !existsSync(file)) return [watcher]
  const target = realpathSync(file)
  if (path.dirname(target) === realpathSync(path.dirname(file))) return [watcher]
  return [
    watcher,
    safeWatch(path.dirname(target), (_event, filename) => {
      if (filename === null || filename === path.basename(target)) reload()
    }),
  ]
}

export function useConfig() {
  const value = useContext(ConfigContext)
  if (!value) throw new Error("ConfigProvider is missing")
  return value
}

/**
 * The configured textarea cursor, replaced only when the cursor config changes. A fresh object on every render effect
 * would restyle the textarea whenever an unrelated prop changes, discarding a style a plugin set on it.
 */
export function useCursorStyle() {
  const config = useConfig()
  return createMemo(() => ({ style: config.data.cursor.style, blinking: config.data.cursor.blinking }))
}

/** Reactive accessor for the temporary "new-designs" experiment. On unless the config turns it off. */
export function useNewDesigns() {
  const config = useConfig()
  return () => config.data.experimental?.["new-designs"] !== false
}

/** Reactive accessor for the temporary "session-find" experiment. */
export function useSessionFindExperiment() {
  const config = useConfig()
  return () => config.data.experimental?.["session-find"] === true
}

/** Reactive accessor for the temporary "compaction_fold" experiment. */
export function useCompactionFoldExperiment() {
  const config = useConfig()
  return () => config.data.experimental?.compaction_fold === true
}

/** Reactive accessor for the temporary "client-mcp" experiment. */
export function useClientMcpExperiment() {
  const config = useConfig()
  return () => config.data.experimental?.["client-mcp"] === true
}
