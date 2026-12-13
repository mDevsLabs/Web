/** Spectre horizontal 17 stops échantillonné depuis `public/logo.png` (orange → corail → magenta → indigo → bleu → cyan → émeraude → lime). */
export const palette = [
  "#fb923c",
  "#f97316",
  "#f43f5e",
  "#ef4444",
  "#ec4899",
  "#d946ef",
  "#a855f7",
  "#7c3aed",
  "#4f46e5",
  "#2563eb",
  "#0284c7",
  "#06b6d4",
  "#0d9488",
  "#10b981",
  "#22c55e",
  "#84cc16",
  "#d3de26",
] as const

/** Monogramme ASCII 11×3 du logo ondulé `public/logo.png` avec plis d’ombre 3D pour écrans étroits, splash minimal et mise à jour CLI. */
export const monogram = [" ▄██▄ ▄██▄ ", "▄█^██▄██^█▄", "█▀~ ▀█▀ ~▀█"]

/** Emblème « M » 17×4 fidèle aux doubles arches courbes, plis intérieurs et jambes évasées de `public/logo.png`. */
const emblem = ["  ▄███▄   ▄███▄  ", " ▄██^██▄ ▄██^██▄ ", "▄██~ ▀██▄██▀ ~██▄", "██▀   ▀███▀   ▀██"]

/** Bannière ASCII principale « mAI Code » du CLI et du TUI (63 cols avec gap). */
export const logo = {
  left: emblem,
  right: [
    "         ▄██▄  ▀██▀   ▄██▄           ██     ",
    "▄██▄██▄ ██  ██  ██   ██  ▀ ▄███▄ ▄████ ▄█▀▀▄",
    "██ █ ██ ██^^██  ██   ██  ▄ ██ ██ ██ ██ ██▀▀▀",
    "██ ▀ ██ ██  ██ ▄██▄   ▀██▀ ▀███▀ ▀████ ▀███▀",
  ],
}

/** Bannière ASCII « mAI » utilisée par l’illustration de la modale de quota. */
export const go = {
  left: emblem,
  right: ["         ▄██▄  ▀██▀", "▄██▄██▄ ██  ██  ██ ", "██ █ ██ ██^^██  ██ ", "██ ▀ ██ ██  ██ ▄██▄"],
}
