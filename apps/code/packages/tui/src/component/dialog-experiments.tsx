import { createMemo, createSignal } from "solid-js"
import type { ConfigFlag } from "@mdevs/mai-schema/config/flag"
import { useConfig, useNewDesigns } from "../config"
import { flagEnabled, flagState } from "../config/flag"
import { useTuiApp } from "../context/runtime"
import { DIALOG_LIST_INSET } from "../ui/dialog"
import { DialogSelect } from "../ui/dialog-select"
import { useTheme } from "../context/theme"
import { useToast } from "../ui/toast"

type Experiment = {
  id: string
  title: string
  description: string
  /** Whether the experiment is on when the config does not set it. */
  default?: boolean
  /**
   * The feature flag the entry switches, whose id is its key in the TUI config. A flag is on by default in local and
   * dev builds, so the entry shows its resolved value rather than only the config's.
   */
  flag?: ConfigFlag.Key
}

// In-flight features anyone can opt into. Each entry is temporary: an
// experiment either graduates (delete the entry, make the behavior
// unconditional) or dies (delete the entry and the branch it gated).
export const experiments: Experiment[] = [
  {
    id: "new-designs",
    title: "Nouveau design",
    description: "Prévisualiser les nouvelles interfaces TUI",
    default: true,
  },
  {
    id: "client-mcp",
    title: "Outils TUI",
    description: "Autoriser l’agent à ouvrir des terminaux dans cette TUI (requiert le support serveur)",
  },
  {
    id: "session-find",
    title: "Rechercher dans la session",
    description: "Rechercher dans les messages de la session ouverte via /find ou <leader>f",
  },
  {
    id: "compaction_fold",
    title: "Replier les compactions",
    description: "Afficher une compaction terminée sur une ligne qui ouvre son résumé",
  },
  {
    id: "terminal-results",
    title: "Badges de résultat du terminal",
    description: "Signaler les achèvements et erreurs non lus aux terminaux qui prennent en charge OSC 7501",
  },
  {
    id: "rich_media",
    title: "Médias enrichis",
    description: "Vidéo intégrée, visionneuse plein écran et image dans l’image",
    flag: "rich_media",
  },
]

export function DialogExperiments() {
  const config = useConfig()
  const app = useTuiApp()
  const newDesigns = useNewDesigns()
  const theme = useTheme()
  const toast = useToast()
  const [selected, setSelected] = createSignal<Experiment>()
  const [saving, setSaving] = createSignal(false)

  const enabled = (experiment: Experiment) =>
    experiment.flag
      ? flagEnabled(experiment.flag, config.data.experimental, app.channel)
      : (config.data.experimental?.[experiment.id] ?? experiment.default ?? false) === true

  const options = createMemo(() =>
    experiments.map((experiment) => ({
      title: experiment.title,
      searchText: experiment.description,
      footer: enabled(experiment) ? "on" : "off",
      value: experiment,
    })),
  )

  // All experiments are booleans, so either direction toggles.
  async function change(experiment = selected()) {
    if (saving()) return
    if (!experiment) return
    if (experiment.flag && flagState(experiment.flag, config.data.experimental, app.channel).source === "env")
      return toast.show({
        message: `MAI_CODE_FLAGS définit ${experiment.title} ; ce réglage ne peut pas le modifier`,
        variant: "warning",
      })
    const next = !enabled(experiment)
    setSaving(true)
    await config
      .update((draft) => {
        if (!draft.experimental || typeof draft.experimental !== "object") draft.experimental = {}
        draft.experimental[experiment.id] = next
      })
      .catch(toast.error)
      .finally(() => setSaving(false))
  }

  return (
    <DialogSelect
      title="Expérimentations"
      options={options()}
      renderFilter={experiments.length > 0}
      onMove={(option) => setSelected(option.value)}
      onSelect={(option) => void change(option.value)}
      emptyView={
        <box paddingLeft={DIALOG_LIST_INSET} paddingRight={DIALOG_LIST_INSET}>
          <text fg={theme.text.muted}>Aucune expérimentation disponible</text>
        </box>
      }
      footerHints={experiments.length > 0 && !newDesigns() ? [{ title: "modifier", label: "←/→" }] : []}
      bindings={
        experiments.length > 0
          ? [
              {
                bind: "left",
                title: "Valeur précédente",
                group: "Expérimentations",
                run: () => void change(),
              },
              {
                bind: "right",
                title: "Valeur suivante",
                group: "Expérimentations",
                run: () => void change(),
              },
            ]
          : []
      }
    />
  )
}
