/**
 * Précompile le manifeste léger du catalogue local mAI Music
 * (`lib/music/local-catalog.generated.json`, ~18 Ko) à partir de `public/music/*.mp3`
 * et des pochettes pré-extraites `public/music/covers/*`.
 *
 * Objectif : éviter tout `readdirSync`/`statSync`/`readFileSync` de 121 Mo de MP3
 * au démarrage à froid des fonctions serverless et supprimer le traçage
 * `outputFileTracingIncludes` des MP3 dans les bundles API.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import {
  buildFallbackTrackDescription,
  LOCAL_TRACK_METADATA_BY_SLUG,
} from "../lib/music/local-metadata";
import {
  deriveDeterministicMusicTrackId,
  parseMp3Buffer,
} from "../lib/music/mp3-metadata";
import { slugifyMusicTitle } from "../lib/music/types";

const MUSIC_PUBLIC_DIR = path.resolve(process.cwd(), "public", "music");
const MUSIC_COVERS_DIR = path.resolve(MUSIC_PUBLIC_DIR, "covers");
const OUTPUT_PATH = path.resolve(
  process.cwd(),
  "lib",
  "music",
  "local-catalog.generated.json"
);

export type GeneratedMusicTrackManifestEntry = {
  album: string | null;
  bpm: number | null;
  coverMimeType: string | null;
  description: string;
  durationSeconds: number;
  extractedCoverFileName: string | null;
  fileName: string;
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

export type GeneratedMusicCatalogManifest = {
  entries: GeneratedMusicTrackManifestEntry[];
  generatedAt: string;
};

function findExtractedCover(
  slug: string
): { fileName: string; mimeType: string } | null {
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
      return { fileName, mimeType: candidate.mimeType };
    }
  }
  return null;
}

async function main() {
  const entries: GeneratedMusicTrackManifestEntry[] = [];

  if (existsSync(MUSIC_PUBLIC_DIR)) {
    const dirEntries = readdirSync(MUSIC_PUBLIC_DIR)
      .filter((name) => path.extname(name).toLowerCase() === ".mp3")
      .sort((a, b) => a.localeCompare(b, "fr"));

    for (const fileName of dirEntries) {
      const filePath = path.resolve(MUSIC_PUBLIC_DIR, fileName);
      if (!filePath.startsWith(MUSIC_PUBLIC_DIR + path.sep)) {
        continue;
      }
      const st = statSync(filePath);
      if (!st.isFile()) {
        continue;
      }
      const buf = readFileSync(filePath);
      const parsedMeta = parseMp3Buffer(buf, { includeCoverData: false });

      const baseName = path.basename(fileName, path.extname(fileName));
      const fallbackTitle = baseName.trim() || "Piste mAI";
      const rawSlugTitle = parsedMeta.title?.trim() || fallbackTitle;
      const slug = slugifyMusicTitle(rawSlugTitle);
      const editorial = LOCAL_TRACK_METADATA_BY_SLUG[slug];

      const title =
        editorial?.title ?? parsedMeta.title?.trim() ?? fallbackTitle;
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
      const extractedCover = findExtractedCover(slug);
      const hasCover = Boolean(extractedCover || parsedMeta.hasCover);

      entries.push({
        album,
        bpm,
        coverMimeType: extractedCover?.mimeType ?? parsedMeta.coverMimeType,
        description,
        durationSeconds: parsedMeta.durationSeconds,
        extractedCoverFileName: extractedCover?.fileName ?? null,
        fileName,
        fileSize: st.size,
        genre,
        hasCover,
        id,
        isFeatured: Boolean(editorial?.isFeatured),
        mood,
        mtimeMs: Math.trunc(st.mtimeMs),
        slug,
        tags,
        title,
      });
    }
  }

  entries.sort(
    (a, b) =>
      Number(b.isFeatured) - Number(a.isFeatured) ||
      a.title.localeCompare(b.title, "fr")
  );

  const manifest: GeneratedMusicCatalogManifest = {
    entries,
    generatedAt: new Date().toISOString(),
  };

  await writeFile(
    OUTPUT_PATH,
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8"
  );
  console.log(
    `[music-manifest] ${entries.length} pistes indexées (${entries.filter((e) => e.hasCover).length} pochettes)`
  );
}

main().catch((err) => {
  console.error("[music-manifest] échec :", err);
  process.exit(1);
});
