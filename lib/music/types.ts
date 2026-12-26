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

export type MusicTrackDTO = {
  id: string;
  slug: string;
  title: string;
  artist: string;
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
  | { action: "clear_queue" };

export type MaiMusicPlayerCommandDetail = MusicPlayerCommandDTO;

/** Événement fenêtre permettant d'ouvrir le panneau mAI intégré dans Music. */
export const MAI_MUSIC_AI_PANEL_EVENT = "mai:music-ai-panel";

export type MaiMusicAiPanelEventDetail = {
  open?: boolean;
  prompt?: string;
  autoSend?: boolean;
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
  modelId?: string;
  reasoning?: string;
};
