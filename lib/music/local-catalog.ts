import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  buildFallbackTrackDescription,
  LOCAL_TRACK_METADATA_BY_SLUG,
} from "./local-metadata";
import {
  deriveDeterministicMusicTrackId,
  type EmbeddedMp3Cover,
  parseMp3Buffer,
} from "./mp3-metadata";
import { slugifyMusicTitle } from "./types";

/**
 * Catalogue local embarqué depuis `public/music/*.mp3`.
 *
 * Source prioritaire devant PostgreSQL : tout fichier `.mp3` présent dans
 * `public/music/` est automatiquement détecté, analysé (durée réelle, titre,
 * pochette `APIC` intégrée) et enrichi par les descriptions françaises.
 *
 * Les métadonnées légères sont mises en cache par signature de dossier
 * (`nom:taille:mtimeMs`), tandis que les octets de pochette sont extraits à la
 * demande et mis en cache séparément afin de limiter l'empreinte mémoire.
 */

export const LOCAL_MUSIC_AUDIO_PREFIX = "local://music/";
export const LOCAL_MUSIC_COVER_PREFIX = "local://music-cover/";

const MUSIC_PUBLIC_DIR = path.resolve(process.cwd(), "public", "music");
const MAX_COVER_CACHE_ENTRIES = 64;

export type LocalMusicTrackEntry = {
  album: string | null;
  audioUrl: string;
  bpm: number | null;
  coverImageUrl: string | null;
  coverMimeType: string | null;
  createdAt: Date;
  description: string;
  durationSeconds: number;
  fileName: string;
  filePath: string;
  fileSize: number;
  genre: string;
  hasCover: boolean;
  id: string;
  isFeatured: boolean;
  mood: string;
  mtimeMs: number;
  slug: string;
  tags: string[];
  title: string;
};

type CachedCatalog = {
  byId: Map<string, LocalMusicTrackEntry>;
  bySlug: Map<string, LocalMusicTrackEntry>;
  entries: LocalMusicTrackEntry[];
  signature: string;
};

let cachedCatalog: CachedCatalog | null = null;
const coverCache = new Map<string, EmbeddedMp3Cover | null>();

export function buildLocalAudioSentinel(fileName: string): string {
  return `${LOCAL_MUSIC_AUDIO_PREFIX}${encodeURIComponent(fileName)}`;
}

export function buildLocalCoverSentinel(fileName: string): string {
  return `${LOCAL_MUSIC_COVER_PREFIX}${encodeURIComponent(fileName)}`;
}

export function isLocalMusicAudioUrl(url: string): boolean {
  return url.startsWith(LOCAL_MUSIC_AUDIO_PREFIX);
}

export function isLocalMusicCoverUrl(url: string): boolean {
  return url.startsWith(LOCAL_MUSIC_COVER_PREFIX);
}

function resolveSafeLocalMp3Path(fileName: string): string | null {
  if (
    !fileName ||
    fileName.includes("/") ||
    fileName.includes("\\") ||
    fileName.includes("..") ||
    fileName.includes("\0") ||
    path.extname(fileName).toLowerCase() !== ".mp3"
  ) {
    return null;
  }
  const resolved = path.resolve(MUSIC_PUBLIC_DIR, fileName);
  if (!resolved.startsWith(MUSIC_PUBLIC_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

export function resolveFileNameFromLocalSentinel(url: string): string | null {
  const prefix = isLocalMusicAudioUrl(url)
    ? LOCAL_MUSIC_AUDIO_PREFIX
    : isLocalMusicCoverUrl(url)
      ? LOCAL_MUSIC_COVER_PREFIX
      : null;
  if (!prefix) {
    return null;
  }
  try {
    const decoded = decodeURIComponent(url.slice(prefix.length));
    return resolveSafeLocalMp3Path(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function loadLocalCatalog(): CachedCatalog {
  if (!existsSync(MUSIC_PUBLIC_DIR)) {
    return {
      byId: new Map(),
      bySlug: new Map(),
      entries: [],
      signature: "missing",
    };
  }

  let dirEntries: string[];
  try {
    dirEntries = readdirSync(MUSIC_PUBLIC_DIR)
      .filter((name) => path.extname(name).toLowerCase() === ".mp3")
      .sort((a, b) => a.localeCompare(b, "fr"));
  } catch (error) {
    console.error("[mAI Music] Lecture de public/music impossible :", error);
    return {
      byId: new Map(),
      bySlug: new Map(),
      entries: [],
      signature: "error",
    };
  }

  const fileStats: Array<{
    fileName: string;
    filePath: string;
    mtimeMs: number;
    size: number;
  }> = [];
  for (const fileName of dirEntries) {
    const filePath = resolveSafeLocalMp3Path(fileName);
    if (!filePath) continue;
    try {
      const st = statSync(filePath);
      if (!st.isFile()) continue;
      fileStats.push({
        fileName,
        filePath,
        mtimeMs: Math.trunc(st.mtimeMs),
        size: st.size,
      });
    } catch {
      // Ignore les fichiers illisibles ou retirés pendant le scan.
    }
  }

  const signature = fileStats
    .map((f) => `${f.fileName}:${f.size}:${f.mtimeMs}`)
    .join("|");

  if (cachedCatalog && cachedCatalog.signature === signature) {
    return cachedCatalog;
  }

  const entries: LocalMusicTrackEntry[] = [];
  const byId = new Map<string, LocalMusicTrackEntry>();
  const bySlug = new Map<string, LocalMusicTrackEntry>();

  for (const file of fileStats) {
    const baseName = path.basename(file.fileName, path.extname(file.fileName));
    let parsedMeta: ReturnType<typeof parseMp3Buffer> | null = null;
    try {
      const buf = readFileSync(file.filePath);
      parsedMeta = parseMp3Buffer(buf, { includeCoverData: false });
    } catch (error) {
      console.error(
        `[mAI Music] Analyse MP3 impossible pour « ${file.fileName} » :`,
        error
      );
      continue;
    }

    const fallbackTitle = baseName.trim() || "Piste mAI";
    const rawSlugTitle = parsedMeta.title?.trim() || fallbackTitle;
    const slug = slugifyMusicTitle(rawSlugTitle);
    const editorial = LOCAL_TRACK_METADATA_BY_SLUG[slug];

    const title = editorial?.title ?? parsedMeta.title?.trim() ?? fallbackTitle;
    const genre = editorial?.genre ?? parsedMeta.genre ?? "Électro";
    const mood = editorial?.mood ?? "focus";
    const description =
      editorial?.description ??
      buildFallbackTrackDescription({
        genre,
        lyrics: parsedMeta.lyrics,
        mood,
        title,
      });
    const album = editorial?.album ?? parsedMeta.album ?? "mAI Originals";
    const bpm = parsedMeta.bpm ?? null;
    const tags = editorial?.tags ?? [genre.toLowerCase(), mood.toLowerCase()];
    const id = deriveDeterministicMusicTrackId(slug);
    const audioUrl = buildLocalAudioSentinel(file.fileName);
    const coverImageUrl = parsedMeta.hasCover
      ? buildLocalCoverSentinel(file.fileName)
      : null;

    const entry: LocalMusicTrackEntry = {
      album,
      audioUrl,
      bpm,
      coverImageUrl,
      coverMimeType: parsedMeta.coverMimeType,
      createdAt: new Date(file.mtimeMs),
      description,
      durationSeconds: parsedMeta.durationSeconds,
      fileName: file.fileName,
      filePath: file.filePath,
      fileSize: file.size,
      genre,
      hasCover: parsedMeta.hasCover,
      id,
      isFeatured: Boolean(editorial?.isFeatured),
      mood,
      mtimeMs: file.mtimeMs,
      slug,
      tags,
      title,
    };

    entries.push(entry);
    byId.set(entry.id, entry);
    bySlug.set(entry.slug, entry);
  }

  // Met en avant les pistes vedettes puis ordre alphabétique stable.
  entries.sort(
    (a, b) =>
      Number(b.isFeatured) - Number(a.isFeatured) ||
      a.title.localeCompare(b.title, "fr")
  );

  cachedCatalog = { byId, bySlug, entries, signature };
  return cachedCatalog;
}

/** Retourne toutes les pistes locales détectées dans `public/music/`. */
export function listLocalMusicTracks(): LocalMusicTrackEntry[] {
  return loadLocalCatalog().entries;
}

export function getLocalMusicTrackById(
  id: string
): LocalMusicTrackEntry | null {
  return loadLocalCatalog().byId.get(id) ?? null;
}

export function getLocalMusicTrackBySlug(
  slug: string
): LocalMusicTrackEntry | null {
  return loadLocalCatalog().bySlug.get(slug) ?? null;
}

/** Retrouve un fichier MP3 local depuis un sentinel `local://music/...` ou `local://music-cover/...`. */
export function findLocalMusicTrackBySentinel(
  url: string
): LocalMusicTrackEntry | null {
  const fileName = resolveFileNameFromLocalSentinel(url);
  if (!fileName) {
    return null;
  }
  return (
    loadLocalCatalog().entries.find((entry) => entry.fileName === fileName) ??
    null
  );
}

/** Extrait et met en cache la pochette APIC embarquée d'une piste MP3 locale. */
export function readLocalMusicCover(
  entry: LocalMusicTrackEntry
): EmbeddedMp3Cover | null {
  if (!entry.hasCover) {
    return null;
  }
  const cacheKey = `${entry.fileName}:${entry.fileSize}:${entry.mtimeMs}`;
  if (coverCache.has(cacheKey)) {
    return coverCache.get(cacheKey) ?? null;
  }

  try {
    const buf = readFileSync(entry.filePath);
    const parsed = parseMp3Buffer(buf, { includeCoverData: true });
    if (coverCache.size >= MAX_COVER_CACHE_ENTRIES) {
      const oldestKey = coverCache.keys().next().value;
      if (oldestKey) {
        coverCache.delete(oldestKey);
      }
    }
    coverCache.set(cacheKey, parsed.cover);
    return parsed.cover;
  } catch (error) {
    console.error(
      `[mAI Music] Extraction de pochette impossible pour « ${entry.fileName} » :`,
      error
    );
    return null;
  }
}
