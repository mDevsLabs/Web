import type { LocalMusicTrackEntry } from "./local-catalog";
import {
  type MusicTrackDTO,
  musicAudioProxyUrl,
  musicCoverProxyUrl,
  musicGifProxyUrl,
} from "./types";

/**
 * Fusion pure du catalogue local (`public/music/*.mp3`) et des lignes
 * PostgreSQL (`MusicTrack`), avec priorité absolue au dossier `public/music/`.
 *
 * Sans dépendance serveur ni base de données afin d'être directement testable.
 */

export type DbMusicTrackLike = {
  album: string | null;
  bpm: number | null;
  coverGifUrl: string | null;
  coverImageUrl: string | null;
  createdAt: Date;
  description: string | null;
  durationSeconds: number;
  genre: string;
  id: string;
  isFeatured: boolean;
  mood: string;
  playCount: number;
  slug: string;
  tags: string[] | unknown;
  title: string;
};

function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === "string");
}

export function mapDbTrackToDto(
  row: DbMusicTrackLike,
  options: { isFavorite?: boolean; shareToken?: string } = {}
): MusicTrackDTO {
  return {
    album: row.album ?? null,
    audioSrc: musicAudioProxyUrl(row.id, options.shareToken),
    bpm: row.bpm ?? null,
    coverGifSrc: row.coverGifUrl
      ? musicGifProxyUrl(row.id, options.shareToken)
      : null,
    coverSrc: row.coverImageUrl
      ? musicCoverProxyUrl(row.id, options.shareToken)
      : null,
    createdAt: row.createdAt.toISOString(),
    description: row.description ?? null,
    durationSeconds: row.durationSeconds,
    genre: row.genre,
    id: row.id,
    isFavorite: options.isFavorite,
    isFeatured: row.isFeatured,
    mood: row.mood,
    playCount: row.playCount,
    slug: row.slug,
    tags: normalizeTags(row.tags),
    title: row.title,
  };
}

export function mapLocalTrackToDto(
  local: LocalMusicTrackEntry,
  options: {
    dbRow?: DbMusicTrackLike;
    isFavorite?: boolean;
    shareToken?: string;
  } = {}
): MusicTrackDTO {
  const effectiveId = options.dbRow?.id ?? local.id;
  const effectiveIsFavorite = options.isFavorite;
  const hasCover = local.hasCover;
  const coverGifUrl = options.dbRow?.coverGifUrl ?? null;

  return {
    album: local.album,
    audioSrc: musicAudioProxyUrl(effectiveId, options.shareToken),
    bpm: local.bpm ?? options.dbRow?.bpm ?? null,
    coverGifSrc: coverGifUrl
      ? musicGifProxyUrl(effectiveId, options.shareToken)
      : null,
    coverSrc: hasCover
      ? musicCoverProxyUrl(effectiveId, options.shareToken)
      : null,
    createdAt: (options.dbRow?.createdAt ?? local.createdAt).toISOString(),
    description: local.description,
    durationSeconds: local.durationSeconds,
    genre: local.genre,
    id: effectiveId,
    isFavorite: effectiveIsFavorite,
    isFeatured: local.isFeatured || Boolean(options.dbRow?.isFeatured),
    mood: local.mood,
    playCount: options.dbRow?.playCount ?? 0,
    slug: local.slug,
    tags: local.tags,
    title: local.title,
  };
}

/**
 * Fusionne le catalogue local (prioritaire par `slug`) avec les lignes SQL.
 * - Si un `slug` existe des deux côtés : les métadonnées, la durée, la
 *   description, l'audio et la pochette MP3 viennent de `public/music/`, tandis
 *   que l'`id`, les écoutes et le GIF animé éventuel sont préservés depuis la base.
 * - Les pistes uniquement en base restent visibles après les pistes locales.
 */
export function mergeLocalAndDbTracks(params: {
  dbRows: readonly DbMusicTrackLike[];
  favoriteIds?: ReadonlySet<string>;
  localTracks: readonly LocalMusicTrackEntry[];
  shareToken?: string;
}): MusicTrackDTO[] {
  const dbBySlug = new Map<string, DbMusicTrackLike>();
  for (const row of params.dbRows) {
    dbBySlug.set(row.slug, row);
  }

  const localSlugs = new Set<string>();
  const merged: MusicTrackDTO[] = [];

  for (const local of params.localTracks) {
    localSlugs.add(local.slug);
    const dbRow = dbBySlug.get(local.slug);
    const effectiveId = dbRow?.id ?? local.id;
    merged.push(
      mapLocalTrackToDto(local, {
        dbRow,
        isFavorite: params.favoriteIds?.has(effectiveId),
        shareToken: params.shareToken,
      })
    );
  }

  for (const row of params.dbRows) {
    if (localSlugs.has(row.slug)) {
      continue;
    }
    merged.push(
      mapDbTrackToDto(row, {
        isFavorite: params.favoriteIds?.has(row.id),
        shareToken: params.shareToken,
      })
    );
  }

  return merged;
}

/** Normalise une chaîne pour la recherche insensible à la casse et aux accents. */
export function foldMusicSearchText(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

export function trackMatchesSearchTerms(
  track: Pick<
    MusicTrackDTO,
    "album" | "description" | "genre" | "mood" | "tags" | "title"
  >,
  rawTerms: readonly string[]
): boolean {
  if (rawTerms.length === 0) {
    return true;
  }
  const haystack = foldMusicSearchText(
    [
      track.title,
      track.album ?? "",
      track.genre,
      track.mood,
      track.description ?? "",
      track.tags.join(" "),
    ].join(" ")
  );
  return rawTerms.every((term) => haystack.includes(foldMusicSearchText(term)));
}
