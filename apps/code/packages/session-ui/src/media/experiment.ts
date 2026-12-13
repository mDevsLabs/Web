import { motionTuning } from "@mdevs/mai-ui/motion-tuning"
import { createSignal } from "solid-js"
import { createStore } from "solid-js/store"

export type MediaPlacement = "line" | "reply"

export type MediaDedupe = "tools" | "reply" | "off"

export type MediaStrip = "small" | "large" | "named"

export type MediaLimit = "2" | "3" | "4" | "6" | "all"

// Switched on in the app's settings, under Experimental. The knobs below tune it while it is on.
const [enabled, setEnabled] = createSignal(false)

const placement = motionTuning.choice<MediaPlacement>("media.placement", {
  label: "Emplacement",
  group: "Expérimentations",
  subsection: "Médias",
  // The feature's description too, so its page says where it is switched on while the knobs are hidden.
  description: "Images, vidéos et fichiers audio cités dans une réponse. Activé dans Paramètres > Expérimental",
  when: enabled,
  value: "line",
  labels: { line: "Sous sa ligne", reply: "Fin de la réponse" },
})

// Beside the reply's own placement: everything the turn named, once more, above its footer.
const turn = motionTuning.toggle("media.turn", {
  label: "Galerie en fin de tour",
  group: "Expérimentations",
  subsection: "Médias",
  when: enabled,
  value: true,
})

// The rest of a longer gallery waits behind a "+N" on its last tile.
const limit = motionTuning.choice<MediaLimit>("media.limit", {
  label: "Fichiers affichés",
  group: "Expérimentations",
  subsection: "Médias",
  when: enabled,
  value: "4",
  labels: { "2": "2", "3": "3", "4": "4", "6": "6", all: "Tous" },
})

// A tool's thumbnail and the reply that names its file would show one file twice. Either keeps it: the tool call, where
// it shows first and never moves, or the reply. The turn's gallery then only gathers what is not already in view.
const dedupe = motionTuning.choice<MediaDedupe>("media.dedupe", {
  label: "Fichier affiché en double",
  group: "Expérimentations",
  subsection: "Médias",
  when: enabled,
  value: "tools",
  labels: { tools: "Reste avec l’appel d’outil", reply: "Reste avec la réponse", off: "Afficher deux fois" },
})

const strip = motionTuning.choice<MediaStrip>("media.strip", {
  label: "Images d’appel d’outil",
  group: "Expérimentations",
  subsection: "Médias",
  when: enabled,
  value: "small",
  labels: { small: "Petites", large: "Grandes", named: "Grandes si une réponse les cite" },
})

// A path with no file is also tried under the project, since agents re-root and repeat folders.
const lookup = motionTuning.toggle("media.lookup", {
  label: "Chercher dans le projet",
  group: "Expérimentations",
  subsection: "Médias",
  when: enabled,
  value: true,
})

const gap = motionTuning.number("media.gap", {
  label: "Espacement",
  group: "Expérimentations",
  subsection: "Médias",
  when: enabled,
  value: 4,
  min: 0,
  max: 16,
  step: 1,
  unit: "px",
})

const loneHeight = motionTuning.number("media.loneHeight", {
  label: "Hauteur fichier unique",
  group: "Expérimentations",
  subsection: "Médias",
  when: enabled,
  value: 360,
  min: 160,
  max: 640,
  step: 20,
  unit: "px",
})

const read = () => ({
  enabled: enabled(),
  placement: placement(),
  turn: turn(),
  limit: limit() === "all" ? Infinity : Number(limit()),
  dedupe: dedupe(),
  strip: strip(),
  lookup: lookup(),
  gap: gap(),
  loneHeight: loneHeight(),
})

const [state, setState] = createStore(read())

motionTuning.subscribe(() => setState(read()))

/** Turns the experiment on or off, from the setting that owns it. */
export function setMediaExperimentEnabled(value: boolean) {
  setEnabled(value)
  setState(read())
}

/**
 * Experiment: the media files a reply names in inline code show in the timeline, in the reply where `placement` says
 * and, with `turn`, in a gallery of the whole turn.
 */
export const mediaExperiment = state
