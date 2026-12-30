/**
 * Synchronise le manifeste léger mAI Music (`lib/music/local-catalog.generated.json`)
 * dans la table PostgreSQL `MusicTrack` de manière idempotente.
 *
 * Exécution : `pnpm run music:sync-db` (après `pnpm run music:manifest`).
 */

import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { dbReady } from "../lib/db/queries/connection";
import { musicTrack } from "../lib/db/schema";
import {
  LOCAL_MUSIC_AUDIO_PREFIX,
  LOCAL_MUSIC_COVER_PREFIX,
} from "../lib/music/local-catalog";
import type { GeneratedMusicCatalogManifest } from "./build-music-manifest";

const MANIFEST_PATH = path.resolve(
  process.cwd(),
  "lib",
  "music",
  "local-catalog.generated.json"
);

async function main() {
  const raw = await readFile(MANIFEST_PATH, "utf8");
  const manifest = JSON.parse(raw) as GeneratedMusicCatalogManifest;
  if (!Array.isArray(manifest.entries) || manifest.entries.length === 0) {
    console.log("[music-sync-db] Aucune piste à synchroniser.");
    return;
  }

  const db = await dbReady();
  const values = manifest.entries.map((entry) => ({
    album: entry.album,
    audioUrl: `${LOCAL_MUSIC_AUDIO_PREFIX}${encodeURIComponent(entry.fileName)}`,
    bpm: entry.bpm,
    coverImageUrl: entry.hasCover
      ? `${LOCAL_MUSIC_COVER_PREFIX}${encodeURIComponent(entry.fileName)}`
      : null,
    description: entry.description,
    durationSeconds: entry.durationSeconds,
    genre: entry.genre,
    id: entry.id,
    isFeatured: entry.isFeatured,
    isPublished: true,
    mood: entry.mood,
    slug: entry.slug,
    tags: entry.tags,
    title: entry.title,
  }));

  await db
    .insert(musicTrack)
    .values(values)
    .onConflictDoUpdate({
      set: {
        album: sql`excluded.album`,
        audioUrl: sql`excluded."audioUrl"`,
        bpm: sql`excluded.bpm`,
        coverImageUrl: sql`excluded."coverImageUrl"`,
        description: sql`excluded.description`,
        durationSeconds: sql`excluded."durationSeconds"`,
        genre: sql`excluded.genre`,
        isFeatured: sql`excluded."isFeatured"`,
        isPublished: true,
        mood: sql`excluded.mood`,
        tags: sql`excluded.tags`,
        title: sql`excluded.title`,
        updatedAt: new Date(),
      },
      target: musicTrack.slug,
    });

  console.log(
    `[music-sync-db] ${values.length} pistes synchronisées dans MusicTrack.`
  );
}

main().catch((err) => {
  console.error("[music-sync-db] échec :", err);
  process.exit(1);
});
