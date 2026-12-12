/** Spectre horizontal échantillonné depuis `public/logo.png` (orange → rouge → violet → bleu → cyan → vert). */
export const palette = [
  "#fc8028",
  "#f44c24",
  "#eb3020",
  "#e71c28",
  "#f12d3b",
  "#df495a",
  "#a855f7",
  "#6366f1",
  "#2563eb",
  "#0284c7",
  "#06b6d4",
  "#10b981",
  "#22c55e",
  "#84cc16",
  "#d3de26",
] as const

/** Monogramme ASCII du logo ondulé `public/logo.png` pour écrans étroits, splash minimal et mise à jour CLI. */
export const monogram = [
  " ▄██▄ ▄██▄ ",
  "▄██▀███▀██▄",
  "██  ▀█▀  ██",
]

/** Emblème « M » 15×4 fidèle aux doubles arches et jambes évasées de `public/logo.png`. */
const emblem = [
  "  ▄██▄   ▄██▄  ",
  " ▄█████▄█████▄ ",
  "▄██▀███████▀██▄",
  "██▀   ▀█▀   ▀██",
]

/** Bannière ASCII principale « mAI Code » du CLI et du TUI. */
export const logo = {
  left: emblem,
  right: [
    "         ▄█▄  ▀█▀  ▄███▄          ██       ",
    "▄██▄██▄ ▄█▀█▄  █   ██    ▄███▄ ▄████ ▄█▀▀▄ ",
    "██ █ ██ █████  █   ██    ██ ██ ██ ██ ██▀▀▀ ",
    "██ ▀ ██ ██ ██ ▄█▄  ▀███▀ ▀███▀ ▀████ ▀███▀ ",
  ],
}

/** Bannière ASCII « mAI » utilisée par l'illustration de la modale de quota. */
export const go = {
  left: emblem,
  right: [
    "         ▄█▄  ▀█▀ ",
    "▄██▄██▄ ▄█▀█▄  █  ",
    "██ █ ██ █████  █  ",
    "██ ▀ ██ ██ ██ ▄█▄ ",
  ],
}
