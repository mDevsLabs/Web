import { createMemo, createSignal } from "solid-js"
import { copyMode, useConfig, useNewDesigns } from "../config"
import { useRichMedia } from "../config/flag"
import { useThemes } from "../context/theme"
import { useDialog, type DialogContext } from "../ui/dialog"
import { DialogSelect, DialogSelectChoice } from "../ui/dialog-select"
import { useToast } from "../ui/toast"
import { DialogThemeList } from "./dialog-theme-list"

type Setting = {
  title: string
  category: string
  path: string[]
  /** Shown below the list while the setting is selected, under the "new-designs" experiment. */
  description: string
  default: unknown
  /** The default under the `rich_media` flag, when it differs. */
  richMediaDefault?: unknown
  values?: readonly unknown[]
  labels?: readonly string[]
  step?: number
  min?: number
  max?: number
  format?: (value: unknown) => string
  keywords?: readonly string[]
  /** Under the "new-designs" experiment, enter opens this picker instead of cycling. ←/→ still cycle. */
  open?: (dialog: DialogContext) => void
}

export const settings: Setting[] = [
  {
    title: "Thème",
    category: "Apparence",
    path: ["theme", "name"],
    description: "Thème de couleurs utilisé dans l’interface",
    default: "mai",
    keywords: ["color scheme", "colors", "couleurs", "theme"],
    open: (dialog) =>
      dialog.replace(() => (
        <DialogThemeList onClose={() => dialog.replace(() => <DialogConfig current="theme.name" />)} />
      )),
  },
  {
    title: "Mode d’affichage",
    category: "Apparence",
    path: ["theme", "mode"],
    description: "Variante sombre, claire ou calée sur le système",
    default: "system",
    values: ["system", "dark", "light"],
    labels: ["système", "sombre", "clair"],
    keywords: ["dark mode", "light mode", "system theme", "mode couleur"],
  },
  {
    title: "Animations",
    category: "Apparence",
    path: ["animations"],
    description: "Animer les indicateurs de chargement et les transitions",
    default: false,
    values: [false, true],
    labels: ["désactivé", "activé"],
    keywords: ["motion", "effects", "mouvement"],
  },
  {
    title: "Barre latérale",
    category: "Session",
    path: ["session", "sidebar"],
    description: "Afficher la barre latérale lorsqu’il y a assez d’espace",
    default: "auto",
    values: ["hide", "auto"],
    labels: ["masquée", "auto"],
    keywords: ["side panel", "panneau latéral"],
  },
  {
    title: "Barre de défilement",
    category: "Session",
    path: ["session", "scrollbar"],
    description: "Afficher une barre de défilement à côté de la discussion",
    default: false,
    values: [false, true],
    labels: ["désactivée", "activée"],
    keywords: ["scroll bar"],
  },
  {
    title: "Défilement à l’envoi",
    category: "Session",
    path: ["session", "submit_scroll"],
    description: "Défiler vers le dernier message lors de l’envoi d’une invite",
    default: "bottom",
    values: ["bottom", "keep"],
    labels: ["aller au dernier", "conserver la position"],
    keywords: ["submit", "scroll position", "jump to latest", "follow"],
  },
  {
    title: "Réflexion",
    category: "Session",
    path: ["session", "thinking"],
    description: "Afficher le raisonnement du modèle dans la discussion",
    default: "hide",
    values: ["hide", "show"],
    labels: ["masquée", "affichée"],
    keywords: ["reasoning", "chain of thought", "raisonnement"],
  },
  {
    title: "Markdown",
    category: "Session",
    path: ["session", "markdown"],
    description: "Afficher le Markdown mis en forme ou en texte brut",
    default: "rendered",
    values: ["source", "rendered"],
    labels: ["source", "mis en forme"],
    keywords: ["syntax", "concealment", "rendering"],
  },
  {
    title: "Regroupement d’outils",
    category: "Session",
    path: ["session", "grouping"],
    description: "Regrouper les lectures et recherches consécutives",
    default: "auto",
    values: ["none", "auto"],
    labels: ["aucun", "auto"],
    keywords: ["transcript", "messages", "reads", "searches"],
  },
  {
    title: "Verbosité",
    category: "Session",
    path: ["session", "verbosity"],
    description: "Niveau de détail affiché pour les appels d’outils",
    default: "low",
    values: ["low", "medium", "high"],
    labels: ["faible", "moyenne", "élevée"],
    keywords: ["detail", "activity", "summary", "transcript"],
  },
  {
    title: "Images dans le fil",
    category: "Session",
    path: ["session", "image_preview"],
    description: "Afficher les aperçus d’images dans la discussion",
    default: false,
    richMediaDefault: true,
    values: [false, true],
    labels: ["désactivé", "activé"],
    keywords: ["attachments", "images", "tool output"],
  },
  {
    title: "Jetons / s",
    category: "Session",
    path: ["session", "tps"],
    description: "Afficher la vitesse en jetons par seconde des réponses",
    default: true,
    values: [false, true],
    labels: ["désactivé", "activé"],
    keywords: ["tokens per second", "throughput"],
  },
  {
    title: "Mode par défaut",
    category: "Session",
    path: ["session", "default_mode"],
    description: "Mode utilisé au lancement d’une nouvelle session (Agent, Chat ou Plan)",
    default: "build",
    values: ["build", "chat", "plan"],
    labels: ["Agent", "Chat", "Plan"],
    keywords: ["mode", "default mode", "agent", "chat", "plan", "build", "défaut"],
  },
  {
    title: "Répertoire des nouvelles sessions",
    category: "Session",
    path: ["session", "new_location"],
    description: "Répertoire utilisé à la création d’une nouvelle session",
    default: "launch",
    values: ["launch", "inherit"],
    labels: ["dossier de lancement", "session active"],
    keywords: ["directory", "cwd", "inherit"],
  },
  {
    title: "Permissions",
    category: "Session",
    path: ["session", "permissions"],
    description: "Demander confirmation ou approuver automatiquement",
    default: "prompt",
    values: ["prompt", "autoaccept"],
    labels: ["demander", "auto-approuver"],
    keywords: ["approve", "accept", "permission requests"],
  },
  {
    title: "Mode d’onglets",
    category: "Onglets",
    path: ["tabs", "mode"],
    description: "Ouvrir les sessions dans des onglets",
    default: "auto",
    values: ["off", "on", "auto"],
    labels: ["désactivé", "activé", "auto"],
  },
  {
    title: "Portée",
    category: "Onglets",
    path: ["tabs", "scope"],
    description: "Onglets par répertoire ou partagés globalement",
    default: "cwd",
    values: ["cwd", "global"],
    labels: ["répertoire courant", "global"],
  },
  {
    title: "Disposition",
    category: "Onglets",
    path: ["tabs", "layout"],
    description: "Onglets en haut ou sur le côté",
    default: "horizontal",
    values: ["horizontal", "vertical"],
    labels: ["horizontale", "verticale"],
    keywords: ["sidebar", "orientation", "left"],
  },
  {
    title: "Indicateurs",
    category: "Onglets",
    path: ["tabs", "indicators"],
    description: "Afficher les icônes d’état ou toujours les numéros",
    default: "status",
    values: ["status", "numbers"],
    labels: ["icônes d’état", "toujours les numéros"],
    keywords: ["tab numbers", "number mode", "status icons"],
  },
  {
    title: "Disposition",
    category: "Diffs",
    path: ["diffs", "view"],
    description: "Diffs côte à côte ou sur une seule colonne",
    default: "auto",
    values: ["auto", "split", "unified"],
    labels: ["auto", "côte à côte", "unifié"],
    keywords: ["diff layout", "split diff", "unified diff"],
  },
  {
    title: "Retour à la ligne",
    category: "Diffs",
    path: ["diffs", "wrap"],
    description: "Enrouler les longues lignes dans les diffs",
    default: "word",
    values: ["none", "word"],
    labels: ["aucun", "au mot"],
    keywords: ["diff wrap", "word wrap", "line wrap"],
  },
  {
    title: "Arborescence des fichiers",
    category: "Diffs",
    path: ["diffs", "tree"],
    description: "Afficher l’arborescence des fichiers à côté des diffs",
    default: true,
    values: [false, true],
    labels: ["désactivée", "activée"],
    keywords: ["diff files"],
  },
  {
    title: "Patch unique",
    category: "Diffs",
    path: ["diffs", "single"],
    description: "Afficher un seul fichier à la fois dans les diffs",
    default: false,
    values: [false, true],
    labels: ["désactivé", "activé"],
    keywords: ["one file", "selected file"],
  },
  {
    title: "Vitesse de défilement",
    category: "Saisie",
    path: ["scroll", "speed"],
    description: "Distance parcourue à chaque cran de défilement",
    default: 3,
    step: 0.25,
    min: 0.25,
    max: 10,
    format: (value) => Number(value).toFixed(2),
    keywords: ["scrolling"],
  },
  {
    title: "Accélération",
    category: "Saisie",
    path: ["scroll", "acceleration"],
    description: "Accélérer le défilement lorsque vous défilez rapidement",
    default: false,
    values: [false, true],
    labels: ["désactivée", "activée"],
    keywords: ["scroll acceleration"],
  },
  {
    title: "Souris",
    category: "Saisie",
    path: ["mouse"],
    description: "Réagir aux clics et au survol de la souris",
    default: true,
    values: [false, true],
    labels: ["désactivée", "activée"],
    keywords: ["mouse capture"],
  },
  {
    title: "Contexte éditeur",
    category: "Saisie",
    path: ["prompt", "editor"],
    description: "Ajouter automatiquement la sélection de l’éditeur aux invites",
    default: true,
    values: [false, true],
    labels: ["désactivé", "activé"],
    keywords: ["file context", "prompt context", "editor selection"],
  },
  {
    title: "Grands collages",
    category: "Saisie",
    path: ["prompt", "paste"],
    description: "Résumer ou afficher en entier les longs textes collés",
    default: "compact",
    values: ["compact", "full"],
    labels: ["compact", "complet"],
    keywords: ["paste summary", "clipboard", "pasted content"],
  },
  {
    title: "Aperçu des images",
    category: "Saisie",
    path: ["prompt", "image_preview"],
    description: "Prévisualiser les images jointes dans l’invite",
    default: false,
    richMediaDefault: true,
    values: [false, true],
    labels: ["désactivé", "activé"],
    keywords: ["attachments", "clipboard", "images", "prompt", "image preview"],
  },
  {
    title: "Raccourcis affichés",
    category: "Saisie",
    path: ["prompt", "hints"],
    description: "Afficher les raccourcis d’agent et de commandes sous l’invite",
    default: true,
    values: [false, true],
    labels: ["désactivés", "activés"],
    keywords: ["footer hints", "keybind hints", "tab agents", "ctrl+p commands", "prompt"],
  },
  {
    title: "Délai touche leader",
    category: "Saisie",
    path: ["leader", "timeout"],
    description: "Temps d’attente après la touche leader pour la touche suivante",
    default: 2000,
    step: 250,
    min: 250,
    max: 10000,
    format: (value) => `${value} ms`,
    keywords: ["leader key", "shortcut timeout"],
  },
  {
    title: "Notifications",
    category: "Alertes",
    path: ["attention", "notifications"],
    description: "Notifier lorsqu’une session demande votre attention",
    default: false,
    values: [false, true],
    labels: ["désactivées", "activées"],
    keywords: ["system notifications", "desktop notifications", "alerts"],
  },
  {
    title: "Sons",
    category: "Alertes",
    path: ["attention", "sound"],
    description: "Jouer un son lorsqu’une session demande votre attention",
    default: false,
    values: [false, true],
    labels: ["désactivés", "activés"],
    keywords: ["audio", "sound effects", "alerts"],
  },
  {
    title: "Volume",
    category: "Alertes",
    path: ["attention", "volume"],
    description: "Volume des sons d’alerte",
    default: 0.4,
    step: 0.1,
    min: 0,
    max: 1,
    format: (value) => `${Math.round(Number(value) * 100)}%`,
    keywords: ["sound volume", "audio volume"],
  },
  {
    title: "Titre de fenêtre",
    category: "Terminal",
    path: ["terminal", "title"],
    description: "Afficher la session courante dans le titre du terminal",
    default: true,
    values: [false, true],
    labels: ["désactivé", "activé"],
    keywords: ["terminal title", "tab title"],
  },
  {
    title: "Copie à la sélection",
    category: "Terminal",
    path: ["terminal", "copy"],
    description: "Copier automatiquement le texte sélectionné",
    default: copyMode({}),
    values: ["manual", "select", "primary", "both"],
    labels: ["manuelle", "automatique", "primaire", "les deux"],
    keywords: ["selection", "clipboard", "primary selection", "middle click"],
  },
  {
    title: "Outils développeur",
    category: "Débogage",
    path: ["debug", "devtools"],
    description: "Afficher la barre des outils développeur",
    default: false,
    values: [false, true],
    labels: ["désactivés", "activés"],
    keywords: ["debug bar", "developer tools"],
  },
]

export function settingID(setting: Setting) {
  return setting.path.join(".")
}

export function DialogConfig(props: { current?: string }) {
  const config = useConfig()
  const newDesigns = useNewDesigns()
  const richMedia = useRichMedia()
  const dialog = useDialog()
  const toast = useToast()
  const themes = useThemes()
  const current = Math.max(
    0,
    settings.findIndex((setting) => settingID(setting) === props.current),
  )
  const [selected, setSelected] = createSignal(current)
  const [saving, setSaving] = createSignal(false)

  const value = (setting: Setting) => {
    const current = setting.path.reduce<unknown>((result, key) => {
      if (!result || typeof result !== "object") return undefined
      return (result as Record<string, unknown>)[key]
    }, config.data)
    // The theme context resolves aliases and missing themes, so it names what is actually shown.
    if (setting.path.join(".") === "theme.name") return themes.selected
    return current ?? (richMedia() && "richMediaDefault" in setting ? setting.richMediaDefault : setting.default)
  }
  const values = (setting: Setting) =>
    setting.path.join(".") === "theme.name"
      ? Object.keys(themes.all()).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
      : setting.values
  const display = (setting: Setting) => {
    const current = value(setting)
    if (setting.format) return setting.format(current)
    const index = setting.values?.indexOf(current)
    return index === undefined || index < 0 ? String(current) : (setting.labels?.[index] ?? String(current))
  }
  const options = createMemo(() =>
    settings.map((setting, index) => ({
      title: setting.title,
      category: setting.category,
      searchText: setting.keywords?.join(" "),
      footer: newDesigns() ? (
        <DialogSelectChoice value={display(setting)} active={selected() === index} open={setting.open !== undefined} />
      ) : (
        display(setting)
      ),
      footerOverhang: newDesigns() ? 2 : undefined,
      detail: newDesigns() ? setting.description : undefined,
      value: index,
    })),
  )

  async function change(direction: number, index = selected()) {
    if (saving()) return
    const setting = settings[index]
    const current = value(setting)
    const choices = values(setting)
    const next = choices
      ? choices[(choices.indexOf(current) + direction + choices.length) % choices.length]
      : Math.min(setting.max!, Math.max(setting.min!, Number(current) + direction * setting.step!))
    if (next === current) return
    setSaving(true)
    await config
      .update((draft) => {
        const parent = setting.path.slice(0, -1).reduce<Record<string, unknown>>((result, key) => {
          if (!result[key] || typeof result[key] !== "object") result[key] = {}
          return result[key] as Record<string, unknown>
        }, draft)
        parent[setting.path.at(-1)!] = next
      })
      .catch(toast.error)
      .finally(() => setSaving(false))
  }

  return (
    <DialogSelect
      title="Paramètres"
      searchInTitle
      titlePlaceholder="Rechercher un paramètre"
      options={options()}
      // Under new designs the opening setting is focused without the current-item marker; changing a value keeps the
      // selection where it is.
      current={newDesigns() ? undefined : current}
      focusTarget={newDesigns() ? current : undefined}
      preserveSelection={newDesigns()}
      filterThreshold={0.7}
      onMove={(option) => setSelected(option.value)}
      onSelect={(option) => {
        const open = settings[option.value].open
        if (newDesigns() && open) return open(dialog)
        void change(1, option.value)
      }}
      footerHints={newDesigns() ? [] : [{ title: "modifier", label: "←/→" }]}
      bindings={[
        {
          bind: "left",
          title: "Valeur précédente",
          group: "Paramètres",
          run: () => void change(-1),
        },
        {
          bind: "right",
          title: "Valeur suivante",
          group: "Paramètres",
          run: () => void change(1),
        },
      ]}
    />
  )
}
