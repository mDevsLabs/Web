import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import localCatalogManifest from "./local-catalog.generated.json";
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
 * Source précompilée dans `lib/music/local-catalog.generated.json` (~24 Ko) :
 * aucun `readdirSync`, `statSync` ni lecture des 121 Mo de MP3 au démarrage à
 * froid ou par requête sur Fluid Compute. Un repli FS reste disponible si le
 * manifeste est vide ou si `MAI_MUSIC_LIVE_FS_SCAN=1` est posé en local.
 */

export const LOCAL_MUSIC_AUDIO_PREFIX = "local://music/";
export const LOCAL_MUSIC_COVER_PREFIX = "local://music-cover/";

const MUSIC_PUBLIC_DIR = path.resolve(process.cwd(), "public", "music");
const MUSIC_COVERS_DIR = path.resolve(MUSIC_PUBLIC_DIR, "covers");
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
  extractedCoverFileName: string | null;
  extractedCoverPath: string | null;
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
  byFileName: Map<string, LocalMusicTrackEntry>;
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

function resolveSafeExtractedCoverPath(
  slug: string
): { fileName: string; filePath: string; mimeType: string } | null {
  if (!slug || !/^[a-z0-9-]+$/i.test(slug)) {
    return null;
  }
  const candidates: Array<{ ext: string; mimeType: string }> = [
    { ext: ".jpg", mimeType: "image/jpeg" },
    { ext: ".jpeg", mimeType: "image/jpeg" },
    { ext: ".webp", mimeType: "image/webp" },
    { ext: ".png", mimeType: "image/png" },
  ];
  for (const candidate of candidates) {
    const fileName = `${slug}${candidate.ext}`;
    const resolved = path.resolve(MUSIC_COVERS_DIR, fileName);
    if (!resolved.startsWith(MUSIC_COVERS_DIR + path.sep)) {
      continue;
    }
    if (existsSync(resolved)) {
      return { fileName, filePath: resolved, mimeType: candidate.mimeType };
    }
  }
  return null;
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

function loadCatalogFromGeneratedManifest(): CachedCatalog | null {
  const manifestEntries = Array.isArray(localCatalogManifest?.entries)
    ? localCatalogManifest.entries
    : [];
  if (manifestEntries.length === 0) {
    return null;
  }

  const entries: LocalMusicTrackEntry[] = [];
  const byFileName = new Map<string, LocalMusicTrackEntry>();
  const byId = new Map<string, LocalMusicTrackEntry>();
  const bySlug = new Map<string, LocalMusicTrackEntry>();

  for (const item of manifestEntries) {
    const filePath = resolveSafeLocalMp3Path(item.fileName);
    if (!filePath) continue;
    const extractedCoverFileName = item.extractedCoverFileName ?? null;
    const extractedCoverPath = extractedCoverFileName
      ? path.resolve(MUSIC_COVERS_DIR, extractedCoverFileName)
      : null;
    const entry: LocalMusicTrackEntry = {
      album: item.album ?? null,
      audioUrl: buildLocalAudioSentinel(item.fileName),
      bpm: item.bpm ?? null,
      coverImageUrl: item.hasCover
        ? buildLocalCoverSentinel(item.fileName)
        : null,
      coverMimeType: item.coverMimeType ?? null,
      createdAt: new Date(item.mtimeMs),
      description: item.description,
      durationSeconds: item.durationSeconds,
      extractedCoverFileName,
      extractedCoverPath: extractedCoverPath?.startsWith(
        MUSIC_COVERS_DIR + path.sep
      )
        ? extractedCoverPath
        : null,
      fileName: item.fileName,
      filePath,
      fileSize: item.fileSize,
      genre: item.genre,
      hasCover: Boolean(item.hasCover),
      id: item.id,
      isFeatured: Boolean(item.isFeatured),
      mood: item.mood,
      mtimeMs: item.mtimeMs,
      slug: item.slug,
      tags: Array.isArray(item.tags) ? item.tags : [],
      title: item.title,
    };
    entries.push(entry);
    byFileName.set(entry.fileName, entry);
    byId.set(entry.id, entry);
    bySlug.set(entry.slug, entry);
  }

  return {
    byFileName,
    byId,
    bySlug,
    entries,
    signature: `manifest:${localCatalogManifest.generatedAt}`,
  };
}

function loadLocalCatalog(): CachedCatalog {
  const forceLiveScan = process.env.MAI_MUSIC_LIVE_FS_SCAN === "1";
  if (!forceLiveScan) {
    if (cachedCatalog?.signature.startsWith("manifest:")) {
      return cachedCatalog;
    }
    const fromManifest = loadCatalogFromGeneratedManifest();
    if (fromManifest) {
      cachedCatalog = fromManifest;
      return fromManifest;
    }
  }

  if (!existsSync(MUSIC_PUBLIC_DIR)) {
    return {
      byFileName: new Map(),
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
      byFileName: new Map(),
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
  const byFileName = new Map<string, LocalMusicTrackEntry>();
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
    const extractedCover = resolveSafeExtractedCoverPath(slug);
    const hasCover = Boolean(extractedCover || parsedMeta.hasCover);
    const coverImageUrl = hasCover
      ? buildLocalCoverSentinel(file.fileName)
      : null;

    const entry: LocalMusicTrackEntry = {
      album,
      audioUrl,
      bpm,
      coverImageUrl,
      coverMimeType: extractedCover?.mimeType ?? parsedMeta.coverMimeType,
      createdAt: new Date(file.mtimeMs),
      description,
      durationSeconds: parsedMeta.durationSeconds,
      extractedCoverFileName: extractedCover?.fileName ?? null,
      extractedCoverPath: extractedCover?.filePath ?? null,
      fileName: file.fileName,
      filePath: file.filePath,
      fileSize: file.size,
      genre,
      hasCover,
      id,
      isFeatured: Boolean(editorial?.isFeatured),
      mood,
      mtimeMs: file.mtimeMs,
      slug,
      tags,
      title,
    };

    entries.push(entry);
    byFileName.set(entry.fileName, entry);
    byId.set(entry.id, entry);
    bySlug.set(entry.slug, entry);
  }

  // Met en avant les pistes vedettes puis ordre alphabétique stable.
  entries.sort(
    (a, b) =>
      Number(b.isFeatured) - Number(a.isFeatured) ||
      a.title.localeCompare(b.title, "fr")
  );

  cachedCatalog = { byFileName, byId, bySlug, entries, signature };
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
  return loadLocalCatalog().byFileName.get(fileName) ?? null;
}

/**
 * Lit la pochette optimisée extraite dans `public/music/covers/<slug>.jpg` en
 * priorité, puis se replie sur l'extraction `APIC` embarquée dans le MP3 si
 * aucune image pré-extraite n'existe encore sur disque.
 */
export function readLocalMusicCover(
  entry: LocalMusicTrackEntry
): EmbeddedMp3Cover | null {
  if (!entry.hasCover) {
    return null;
  }
  const cacheKey = `${entry.fileName}:${entry.fileSize}:${entry.mtimeMs}:${entry.extractedCoverPath ?? "apic"}`;
  if (coverCache.has(cacheKey)) {
    return coverCache.get(cacheKey) ?? null;
  }

  try {
    let resolvedCover: EmbeddedMp3Cover | null = null;
    if (entry.extractedCoverPath && existsSync(entry.extractedCoverPath)) {
      const data = readFileSync(entry.extractedCoverPath);
      if (data.length > 0) {
        resolvedCover = {
          data,
          mimeType: entry.coverMimeType ?? "image/jpeg",
        };
      }
    }
    if (!resolvedCover) {
      const buf = readFileSync(entry.filePath);
      const parsed = parseMp3Buffer(buf, { includeCoverData: true });
      resolvedCover = parsed.cover;
    }
    if (coverCache.size >= MAX_COVER_CACHE_ENTRIES) {
      const oldestKey = coverCache.keys().next().value;
      if (oldestKey) {
        coverCache.delete(oldestKey);
      }
    }
    coverCache.set(cacheKey, resolvedCover);
    return resolvedCover;
  } catch (error) {
    console.error(
      `[mAI Music] Extraction de pochette impossible pour « ${entry.fileName} » :`,
      error
    );
    return null;
  }
}
