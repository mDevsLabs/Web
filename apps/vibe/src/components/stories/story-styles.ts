// ── Arrière-plans prédéfinis ─────────────────────────────────────────────────
export interface BackgroundPreset {
  id: string;
  name: string;
  preview: string;
  className: string;
}

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: "dark-vibe",
    name: "Sombre",
    preview: "linear-gradient(135deg, #09090b, #18181b, #27272a)",
    className: "bg-gradient-to-br from-zinc-950 via-zinc-900 to-zinc-800",
  },
  {
    id: "sunset",
    name: "Coucher de soleil",
    preview: "linear-gradient(135deg, #f59e0b, #f43f5e, #7e22ce)",
    className: "bg-gradient-to-br from-amber-500 via-rose-500 to-purple-700",
  },
  {
    id: "neon-cyber",
    name: "Cyber Néon",
    preview: "linear-gradient(135deg, #c026d3, #7c3aed, #06b6d4)",
    className: "bg-gradient-to-br from-fuchsia-600 via-violet-600 to-cyan-500",
  },
  {
    id: "aurora",
    name: "Aurore",
    preview: "linear-gradient(135deg, #10b981, #0d9488, #312e81)",
    className: "bg-gradient-to-br from-emerald-500 via-teal-600 to-indigo-900",
  },
  {
    id: "ocean-deep",
    name: "Océan",
    preview: "linear-gradient(135deg, #2563eb, #4338ca, #0f172a)",
    className: "bg-gradient-to-br from-blue-600 via-indigo-700 to-slate-950",
  },
  {
    id: "cherry",
    name: "Cerise",
    preview: "linear-gradient(135deg, #ec4899, #e11d48, #4c0519)",
    className: "bg-gradient-to-br from-pink-500 via-rose-600 to-rose-950",
  },
  {
    id: "golden-hour",
    name: "Golden Hour",
    preview: "linear-gradient(135deg, #facc15, #f97316, #b91c1c)",
    className: "bg-gradient-to-br from-yellow-400 via-orange-500 to-red-700",
  },
  {
    id: "emerald-luxe",
    name: "Émeraude",
    preview: "linear-gradient(135deg, #059669, #0f766e, #09090b)",
    className: "bg-gradient-to-br from-emerald-600 via-teal-800 to-zinc-950",
  },
  {
    id: "solid-black",
    name: "Noir mat",
    preview: "#09090b",
    className: "bg-zinc-950",
  },
  {
    id: "solid-purple",
    name: "Violet Vibe",
    preview: "#8b5cf6",
    className: "bg-purple-600",
  },
  {
    id: "solid-blue",
    name: "Bleu roi",
    preview: "#0284c7",
    className: "bg-sky-600",
  },
  {
    id: "solid-rose",
    name: "Rose Pop",
    preview: "#db2777",
    className: "bg-pink-600",
  },
];

// ── Filtres de retouche média ────────────────────────────────────────────────
export interface MediaFilter {
  id: string;
  name: string;
  filter: string;
}

export const MEDIA_FILTERS: MediaFilter[] = [
  { id: "none", name: "Normal", filter: "none" },
  { id: "vibrant", name: "Vibrant", filter: "contrast(1.15) saturate(1.4)" },
  { id: "bw", name: "N&B", filter: "grayscale(1) contrast(1.2)" },
  { id: "vintage", name: "Vintage", filter: "sepia(0.35) contrast(0.95) saturate(1.2)" },
  { id: "dramatic", name: "Dramatique", filter: "contrast(1.3) brightness(0.95)" },
  { id: "warm", name: "Chaud", filter: "sepia(0.2) saturate(1.25) brightness(1.05)" },
  { id: "cold", name: "Froid", filter: "hue-rotate(170deg) saturate(0.9)" },
  { id: "cyber", name: "Cyber", filter: "hue-rotate(280deg) saturate(1.5) contrast(1.1)" },
];

// ── Polices et styles de texte ───────────────────────────────────────────────
export interface TextFont {
  id: string;
  name: string;
  className: string;
}

export const TEXT_FONTS: TextFont[] = [
  { id: "sans", name: "Moderne", className: "font-sans font-bold" },
  { id: "serif", name: "Élégant", className: "font-serif italic font-bold" },
  { id: "mono", name: "Machine", className: "font-mono font-medium tracking-tight" },
  { id: "impact", name: "Impact", className: "font-black uppercase tracking-wider" },
  { id: "cursive", name: "Fantaisie", className: "italic font-semibold" },
];

export interface TextStyleOption {
  id: "clean" | "translucent" | "solid" | "neon";
  name: string;
}

export const TEXT_STYLES: TextStyleOption[] = [
  { id: "clean", name: "Épuré" },
  { id: "translucent", name: "Bandeau" },
  { id: "solid", name: "Encadré" },
  { id: "neon", name: "Néon" },
];

export const TEXT_COLORS = [
  { name: "Blanc", value: "#ffffff" },
  { name: "Noir", value: "#09090b" },
  { name: "Jaune", value: "#fde047" },
  { name: "Rose", value: "#f472b6" },
  { name: "Cyan", value: "#38bdf8" },
  { name: "Vert", value: "#4ade80" },
  { name: "Orange", value: "#fb923c" },
  { name: "Violet", value: "#c084fc" },
];

// ── Catégories de stickers ───────────────────────────────────────────────────
export const STICKER_CATEGORIES = {
  emotions: {
    label: "Émotions",
    stickers: ["❤️", "🔥", "😍", "😂", "🥳", "😎", "🤩", "🥺", "🤯", "💀", "😴", "👏"],
  },
  vibes: {
    label: "Vibes & Fêtes",
    stickers: ["🎉", "✨", "💯", "🌈", "🚀", "⚡", "🌟", "🍕", "☕", "🎵", "🎈", "🍹"],
  },
  badges: {
    label: "Badges Vibe",
    stickers: ["VIBE", "NOUVEAU", "EN DIRECT", "TENDANCE", "HUMEUR", "AMOUR", "DÉTENTE", "CHAUD"],
  },
  infos: {
    label: "Infos & Heure",
    stickers: ["ICI", "10/10", "HEURE_LOCALE", "DATE_JOUR"],
  },
} as const;

