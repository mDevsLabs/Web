import type {
  MusicAssistantPlaylistActionDTO,
  MusicTrackDTO,
} from "@/lib/music/types";

/**
 * Types, catégories rapides et persistance locale (`localStorage`) de
 * l'assistant mAI Music.
 */
export type MusicPanelMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  actions?: string[];
  playlists?: MusicAssistantPlaylistActionDTO[];
  tracks?: MusicTrackDTO[];
  reasoning?: string;
  error?: boolean;
};

export type MusicPanelThread = {
  id: string;
  title: string;
  updatedAt: number;
  messages: MusicPanelMessage[];
};

export type QuickCategoryId = "playlists" | "player" | "discovery" | "stats";

export const THREADS_STORAGE_KEY = "mai.music-ai.threads.v1";
export const MODEL_STORAGE_KEY = "mai.music-ai.model.v1";
export const MAX_THREADS = 20;
export const MAX_MESSAGES_PER_THREAD = 40;

const PLAYLIST_PATH_RE =
  /^\/music\/playlists\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export const QUICK_CATEGORIES: ReadonlyArray<{
  id: QuickCategoryId;
  label: string;
  prompts: readonly string[];
}> = [
  {
    id: "playlists",
    label: "Playlists",
    prompts: [
      "Crée une playlist Focus & Code de 6 titres",
      "Fais-moi une playlist avec mes titres favoris",
      "Crée une playlist Chill & Lo-Fi partageable",
      "Trie ma playlist par BPM croissant",
    ],
  },
  {
    id: "player",
    label: "Lecteur & Mix",
    prompts: [
      "Active un fondu enchaîné de 6 secondes et l'égaliseur Basses+",
      "Compose une session de 25 min en courbe vague avec fondu doux",
      "Lance un mix énergique en mode aléatoire",
      "Passe en visualiseur Onde et active la normalisation",
    ],
  },
  {
    id: "discovery",
    label: "Découverte",
    prompts: [
      "Trouve des morceaux nocturnes autour de 100 BPM",
      "Propose-moi un mix Cinématique",
      "Recommande mes meilleurs titres à réécouter",
      "Cherche des pistes électroniques récentes",
    ],
  },
  {
    id: "stats",
    label: "Stats",
    prompts: [
      "Analyse mes habitudes d'écoute et mes genres favoris",
      "Quelles sont mes pistes les plus écoutées ?",
      "Résume toutes mes playlists personnelles",
      "Affiche ma liste de titres aimés",
    ],
  },
];

export function extractActivePlaylistId(
  pathname: string | null
): string | undefined {
  if (!pathname) return undefined;
  const match = PLAYLIST_PATH_RE.exec(pathname);
  return match?.[1];
}

export function deriveThreadTitle(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "Nouvelle discussion";
  return clean.length > 48 ? `${clean.slice(0, 47)}…` : clean;
}

export function loadSavedThreads(): MusicPanelThread[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(THREADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is MusicPanelThread =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as MusicPanelThread).id === "string" &&
          typeof (item as MusicPanelThread).title === "string" &&
          Array.isArray((item as MusicPanelThread).messages)
      )
      .slice(0, MAX_THREADS);
  } catch {
    return [];
  }
}

export function saveThreads(threads: readonly MusicPanelThread[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      THREADS_STORAGE_KEY,
      JSON.stringify(threads.slice(0, MAX_THREADS))
    );
  } catch {
    // Quota localStorage éventuel : ignoré sans bloquer l'interface.
  }
}
