// Contrats partagés client/serveur pour mAI Music.
// Module neutre : aucune dépendance serveur ni React.

export const MUSIC_MOODS = [
  { id: "focus", label: "Focus & Code" },
  { id: "chill", label: "Chill & Lo-Fi" },
  { id: "energie", label: "Énergie" },
  { id: "nuit", label: "Nocturne" },
  { id: "epique", label: "Cinématique" },
  { id: "detente", label: "Détente" },
] as const;

export type MusicMoodId = (typeof MUSIC_MOODS)[number]["id"];

export type MusicRepeatMode = "off" | "all" | "one";

export const MUSIC_PLAYBACK_RATES = [0.75, 1, 1.25, 1.5] as const;
export type MusicPlaybackRate = (typeof MUSIC_PLAYBACK_RATES)[number];

export const MUSIC_EQ_PRESET_IDS = [
  "flat",
  "bass_boost",
  "vocal",
  "night",
  "cinema",
  "electro",
  "lofi",
  "studio",
  "club",
  "ambient",
  "custom",
] as const;
export type MusicEqPresetId = (typeof MUSIC_EQ_PRESET_IDS)[number];

export type MusicEqBands = {
  bass: number;
  mid: number;
  treble: number;
};

export type MusicAbLoopState = {
  end: number | null;
  start: number | null;
};

export const MUSIC_EQ_PRESETS: Record<
  Exclude<MusicEqPresetId, "custom">,
  { bands: MusicEqBands; description: string; label: string }
> = {
  ambient: {
    bands: { bass: 1.5, mid: -1, treble: 3 },
    description: "Aération douce et brillance atmosphérique",
    label: "Ambiance",
  },
  bass_boost: {
    bands: { bass: 5.5, mid: 0.5, treble: 1 },
    description: "Graves plus profonds et chaleureux",
    label: "Basses+",
  },
  cinema: {
    bands: { bass: 4, mid: -1, treble: 3.5 },
    description: "Ampleur cinématique et relief dynamique",
    label: "Cinéma",
  },
  club: {
    bands: { bass: 6.5, mid: -0.5, treble: 3.5 },
    description: "Punch rythmique prononcé pour l'énergie",
    label: "Club",
  },
  electro: {
    bands: { bass: 5, mid: -1.5, treble: 4.5 },
    description: "Impact rythmique et aigus précis",
    label: "Électro",
  },
  flat: {
    bands: { bass: 0, mid: 0, treble: 0 },
    description: "Restitution fidèle sans coloration",
    label: "Neutre",
  },
  lofi: {
    bands: { bass: 3, mid: 1.5, treble: -4 },
    description: "Texture chaude et aigus feutrés façon vinyle",
    label: "Lo-Fi",
  },
  night: {
    bands: { bass: -3, mid: 1, treble: -2 },
    description: "Écoute douce et équilibrée à faible volume",
    label: "Nocturne",
  },
  studio: {
    bands: { bass: 1, mid: 1.5, treble: 2 },
    description: "Clarté analytique et équilibre de monitoring",
    label: "Studio",
  },
  vocal: {
    bands: { bass: -1.5, mid: 4, treble: 2 },
    description: "Médiums clairs pour mettre les mélodies en avant",
    label: "Vocal",
  },
};

export const MUSIC_CROSSFADE_OPTIONS = [0, 2, 4, 6, 8, 12] as const;

export const MUSIC_VISUALIZER_MODES = ["bars", "wave", "halo", "off"] as const;
export type MusicVisualizerMode = (typeof MUSIC_VISUALIZER_MODES)[number];

export type MusicAudioEffectsConfig = {
  crossfadeSeconds: number;
  eqBands: MusicEqBands;
  eqPreset: MusicEqPresetId;
  normalizeVolume: boolean;
  softFade: boolean;
  spatialMode: boolean;
  visualizerMode: MusicVisualizerMode;
};

export const DEFAULT_MUSIC_AUDIO_EFFECTS: MusicAudioEffectsConfig = {
  crossfadeSeconds: 0,
  eqBands: { bass: 0, mid: 0, treble: 0 },
  eqPreset: "flat",
  normalizeVolume: false,
  softFade: true,
  spatialMode: false,
  visualizerMode: "bars",
};

export function clampEqGainDb(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const bounded = Math.max(-12, Math.min(12, value));
  return Math.round(bounded * 2) / 2;
}

export function resolveEqBandsForPreset(
  preset: MusicEqPresetId,
  fallback?: Partial<MusicEqBands>
): MusicEqBands {
  if (preset !== "custom") {
    return { ...MUSIC_EQ_PRESETS[preset].bands };
  }
  return {
    bass: clampEqGainDb(fallback?.bass ?? 0),
    mid: clampEqGainDb(fallback?.mid ?? 0),
    treble: clampEqGainDb(fallback?.treble ?? 0),
  };
}

export function normalizeMusicAudioEffects(
  raw: unknown
): MusicAudioEffectsConfig {
  const rec =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const rawCrossfade =
    typeof rec.crossfadeSeconds === "number" &&
    Number.isFinite(rec.crossfadeSeconds)
      ? Math.max(0, Math.min(12, Math.round(rec.crossfadeSeconds)))
      : DEFAULT_MUSIC_AUDIO_EFFECTS.crossfadeSeconds;

  const validPresets = new Set<string>(MUSIC_EQ_PRESET_IDS);
  const eqPreset: MusicEqPresetId =
    typeof rec.eqPreset === "string" && validPresets.has(rec.eqPreset)
      ? (rec.eqPreset as MusicEqPresetId)
      : DEFAULT_MUSIC_AUDIO_EFFECTS.eqPreset;

  const rawBands =
    rec.eqBands &&
    typeof rec.eqBands === "object" &&
    !Array.isArray(rec.eqBands)
      ? (rec.eqBands as Record<string, unknown>)
      : null;

  const eqBands: MusicEqBands =
    eqPreset === "custom"
      ? {
          bass: clampEqGainDb(
            typeof rawBands?.bass === "number" ? rawBands.bass : 0
          ),
          mid: clampEqGainDb(
            typeof rawBands?.mid === "number" ? rawBands.mid : 0
          ),
          treble: clampEqGainDb(
            typeof rawBands?.treble === "number" ? rawBands.treble : 0
          ),
        }
      : resolveEqBandsForPreset(eqPreset);

  const validVisualizer = new Set<string>(MUSIC_VISUALIZER_MODES);
  const visualizerMode: MusicVisualizerMode =
    typeof rec.visualizerMode === "string" &&
    validVisualizer.has(rec.visualizerMode)
      ? (rec.visualizerMode as MusicVisualizerMode)
      : DEFAULT_MUSIC_AUDIO_EFFECTS.visualizerMode;

  return {
    crossfadeSeconds: rawCrossfade,
    eqBands,
    eqPreset,
    normalizeVolume:
      typeof rec.normalizeVolume === "boolean"
        ? rec.normalizeVolume
        : DEFAULT_MUSIC_AUDIO_EFFECTS.normalizeVolume,
    softFade:
      typeof rec.softFade === "boolean"
        ? rec.softFade
        : DEFAULT_MUSIC_AUDIO_EFFECTS.softFade,
    spatialMode:
      typeof rec.spatialMode === "boolean"
        ? rec.spatialMode
        : DEFAULT_MUSIC_AUDIO_EFFECTS.spatialMode,
    visualizerMode,
  };
}

/** Pochette par défaut partagée pour les pistes et playlists sans image. */
export const DEFAULT_MUSIC_COVER_SRC = "/music.png";

export const MUSIC_HOME_SECTION_IDS = [
  "hero",
  "moods_genres",
  "pinned_playlists",
  "catalog",
  "mixes",
  "playlists",
  "recently_played",
  "top_tracks",
] as const;

export type MusicHomeSectionId = (typeof MUSIC_HOME_SECTION_IDS)[number];

export type MusicHomeCatalogSort = "recent" | "popular" | "duration" | "bpm";

export type MusicHomeSectionConfig = {
  id: MusicHomeSectionId;
  visible: boolean;
};

export type MusicHomeLayoutConfig = {
  defaultCatalogSort: MusicHomeCatalogSort;
  sections: MusicHomeSectionConfig[];
};

export const MUSIC_HOME_SECTION_LABELS: Record<
  MusicHomeSectionId,
  { description: string; label: string }
> = {
  catalog: {
    description:
      "Grille des titres mAI triables par nouveauté, popularité, durée ou BPM",
    label: "Découvrir le catalogue",
  },
  hero: {
    description: "Bannière principale À la une et lancement rapide",
    label: "À la une",
  },
  mixes: {
    description: "Sélections automatiques composées selon vos goûts",
    label: "Mix mAI pour vous",
  },
  moods_genres: {
    description: "Accès direct aux filtres par ambiance et genre musical",
    label: "Ambiances & genres",
  },
  pinned_playlists: {
    description: "Vos playlists épinglées accessibles en un clic",
    label: "Playlists épinglées",
  },
  playlists: {
    description: "Vos playlists personnelles et les playlists officielles mAI",
    label: "Playlists",
  },
  recently_played: {
    description: "Vos dernières pistes écoutées",
    label: "Écoutés récemment",
  },
  top_tracks: {
    description: "Les titres les plus populaires du catalogue",
    label: "Les plus écoutés",
  },
};

export const DEFAULT_MUSIC_HOME_LAYOUT: MusicHomeLayoutConfig = {
  defaultCatalogSort: "recent",
  sections: MUSIC_HOME_SECTION_IDS.map((id) => ({ id, visible: true })),
};

export function normalizeMusicHomeLayout(raw: unknown): MusicHomeLayoutConfig {
  const validIds = new Set<string>(MUSIC_HOME_SECTION_IDS);
  const rec =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const rawSort = rec.defaultCatalogSort;
  const defaultCatalogSort: MusicHomeCatalogSort =
    rawSort === "popular" || rawSort === "duration" || rawSort === "bpm"
      ? rawSort
      : "recent";

  const rawSections = Array.isArray(rec.sections) ? rec.sections : [];
  const seen = new Set<MusicHomeSectionId>();
  const sections: MusicHomeSectionConfig[] = [];

  for (const item of rawSections) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === "string" ? obj.id : "";
    if (!validIds.has(id)) continue;
    const typedId = id as MusicHomeSectionId;
    if (seen.has(typedId)) continue;
    seen.add(typedId);
    sections.push({
      id: typedId,
      visible: typeof obj.visible === "boolean" ? obj.visible : true,
    });
  }

  for (const id of MUSIC_HOME_SECTION_IDS) {
    if (!seen.has(id)) {
      sections.push({ id, visible: true });
    }
  }

  return { defaultCatalogSort, sections };
}

export type MusicTrackDTO = {
  id: string;
  slug: string;
  title: string;
  album: string | null;
  genre: string;
  mood: string;
  bpm: number | null;
  durationSeconds: number;
  /** URL same-origin proxyfiée (respecte la CSP stricte media-src). */
  audioSrc: string;
  /** URL same-origin proxyfiée pour la pochette statique (ou null si absente). */
  coverSrc: string | null;
  /** URL same-origin proxyfiée pour la pochette animée GIF (ou null si absente). */
  coverGifSrc?: string | null;
  description: string | null;
  tags: string[];
  isFeatured: boolean;
  playCount: number;
  isFavorite?: boolean;
  createdAt: string;
};

export type MusicPlaylistDTO = {
  id: string;
  title: string;
  description: string | null;
  coverSrc: string | null;
  isOfficial: boolean;
  isPublic: boolean;
  shareToken: string | null;
  trackCount: number;
  totalDurationSeconds: number;
  isOwner: boolean;
  previewCovers: string[];
  createdAt: string;
  updatedAt: string;
};

export type MusicPlaylistDetailDTO = MusicPlaylistDTO & {
  tracks: MusicTrackDTO[];
};

export type MusicMixDTO = {
  id: string;
  title: string;
  subtitle: string;
  kind: "discovery" | "on_repeat" | "mood" | "genre" | "similar";
  mood?: string;
  genre?: string;
  tracks: MusicTrackDTO[];
};

export type MusicHomePayload = {
  featured: MusicTrackDTO[];
  recentAdditions: MusicTrackDTO[];
  recentlyPlayed: MusicTrackDTO[];
  topTracks: MusicTrackDTO[];
  officialPlaylists: MusicPlaylistDTO[];
  userPlaylists: MusicPlaylistDTO[];
  mixes: MusicMixDTO[];
  genres: string[];
  moods: Array<{ id: string; label: string; count: number }>;
  totalTracks: number;
  homeLayout?: MusicHomeLayoutConfig;
  pinnedPlaylistIds?: string[];
};

export function musicAudioProxyUrl(
  trackId: string,
  shareToken?: string
): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  const qs = shareToken ? `&share=${encodeURIComponent(shareToken)}` : "";
  return `${base}/api/music/media/${encodeURIComponent(trackId)}?kind=audio${qs}`;
}

export function musicCoverProxyUrl(
  trackId: string,
  shareToken?: string
): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  const qs = shareToken ? `&share=${encodeURIComponent(shareToken)}` : "";
  return `${base}/api/music/media/${encodeURIComponent(trackId)}?kind=cover${qs}`;
}

export function musicGifProxyUrl(trackId: string, shareToken?: string): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  const qs = shareToken ? `&share=${encodeURIComponent(shareToken)}` : "";
  return `${base}/api/music/media/${encodeURIComponent(trackId)}?kind=gif${qs}`;
}

export function formatMusicDuration(
  seconds: number | null | undefined
): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const rounded = Math.floor(seconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

export function labelForMood(mood: string): string {
  const found = MUSIC_MOODS.find((m) => m.id === mood.toLowerCase());
  return found?.label ?? mood;
}

const MOOD_ALIASES: Record<string, MusicMoodId> = {
  calme: "detente",
  chill: "chill",
  cinematique: "epique",
  code: "focus",
  concentration: "focus",
  detente: "detente",
  energie: "energie",
  energique: "energie",
  epique: "epique",
  focus: "focus",
  lofi: "chill",
  nocturne: "nuit",
  nuit: "nuit",
  relax: "detente",
  soir: "nuit",
  sport: "energie",
  travail: "focus",
};

/**
 * Normalise une ambiance libre (ex. « Énergie », « Focus & Code », « Nocturne »)
 * vers l'identifiant canonique du catalogue (`focus`, `chill`, `energie`, etc.).
 */
export function normalizeMusicMoodInput(
  raw: string | null | undefined
): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const ascii = trimmed
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!ascii) return undefined;
  for (const mood of MUSIC_MOODS) {
    const labelAscii = mood.label
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (ascii === mood.id || ascii === labelAscii) {
      return mood.id;
    }
  }
  const directAlias = MOOD_ALIASES[ascii.replace(/\s+/g, "")];
  if (directAlias) return directAlias;
  for (const token of ascii.split(/\s+/)) {
    if (MOOD_ALIASES[token]) {
      return MOOD_ALIASES[token];
    }
  }
  return trimmed.toLowerCase();
}

export function slugifyMusicTitle(input: string): string {
  return (
    input
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 96) || "piste-mai"
  );
}

/** Événement fenêtre émis par l'outil IA `maiMusic` pour piloter le lecteur global. */
export const MAI_MUSIC_PLAYER_EVENT = "mai:music-player-command";

export type MusicPlayerCommandDTO =
  | {
      action: "play_track";
      track: MusicTrackDTO;
      queue?: MusicTrackDTO[];
    }
  | {
      action: "play_queue";
      tracks: MusicTrackDTO[];
      startIndex?: number;
    }
  | {
      action: "enqueue_tracks";
      tracks: MusicTrackDTO[];
    }
  | { action: "pause" }
  | { action: "resume" }
  | { action: "next" }
  | { action: "previous" }
  | { action: "set_repeat"; mode: MusicRepeatMode }
  | { action: "set_shuffle"; enabled: boolean }
  | { action: "set_playback_rate"; rate: MusicPlaybackRate }
  | {
      action: "set_sleep_timer";
      minutes?: number;
      mode: "off" | "end_of_track" | "timer";
    }
  | {
      action: "set_audio_effects";
      effects: Partial<MusicAudioEffectsConfig>;
    }
  | { action: "clear_queue" };

export type MaiMusicPlayerCommandDetail = MusicPlayerCommandDTO;

/** Événement fenêtre permettant d'ouvrir le panneau mAI intégré dans Music. */
export const MAI_MUSIC_AI_PANEL_EVENT = "mai:music-ai-panel";

export type MaiMusicAiPanelEventDetail = {
  open?: boolean;
  prompt?: string;
  autoSend?: boolean;
  mentionTrack?: MusicTrackDTO;
  mentionPlaylist?: MusicPlaylistDTO;
};

export type MusicAssistantPlaylistActionDTO = {
  kind: "created" | "updated" | "duplicated";
  playlist: MusicPlaylistDetailDTO;
};

export type MusicFavoriteChangeDTO = {
  favorite: boolean;
  trackId: string;
};

export type MusicAssistantResponsePayload = {
  ok: true;
  reply: string;
  playlists: MusicAssistantPlaylistActionDTO[];
  deletedPlaylistIds: string[];
  favoriteChanges: MusicFavoriteChangeDTO[];
  playerCommands: MusicPlayerCommandDTO[];
  actions: string[];
  tracks: MusicTrackDTO[];
  autoPlayQueue?: boolean;
  preferencesUpdated?: boolean;
  modelId?: string;
  reasoning?: string;
};
