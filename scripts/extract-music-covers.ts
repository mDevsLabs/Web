#!/usr/bin/env tsx
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { parseMp3Buffer } from "@/lib/music/mp3-metadata";
import { slugifyMusicTitle } from "@/lib/music/types";

/**
 * Extrait et optimise les pochettes `APIC` embarquées dans `public/music/*.mp3`
 * vers `public/music/covers/<slug>.jpg` (800×800 max, JPEG progressif qualité 84).
 *
 * Script idempotent : relancer après chaque ajout de piste MP3 pour bénéficier
 * du chargement statique rapide des pochettes sans relire tout le MP3.
 */

const MUSIC_DIR = path.resolve(process.cwd(), "public", "music");
const COVERS_DIR = path.resolve(MUSIC_DIR, "covers");
const MAX_COVER_EDGE_PX = 800;
const JPEG_QUALITY = 84;

async function main() {
  if (!existsSync(MUSIC_DIR)) {
    console.error("Dossier public/music introuvable.");
    process.exit(1);
  }
  mkdirSync(COVERS_DIR, { recursive: true });

  const mp3Files = readdirSync(MUSIC_DIR)
    .filter((name) => path.extname(name).toLowerCase() === ".mp3")
    .sort((a, b) => a.localeCompare(b, "fr"));

  let extracted = 0;
  let withoutCover = 0;

  for (const fileName of mp3Files) {
    const filePath = path.join(MUSIC_DIR, fileName);
    const baseName = path.basename(fileName, path.extname(fileName));
    const buf = readFileSync(filePath);
    const meta = parseMp3Buffer(buf, { includeCoverData: true });
    const slug = slugifyMusicTitle(meta.title?.trim() || baseName);

    if (!meta.cover) {
      withoutCover += 1;
      console.log(`- [sans pochette] ${fileName} (${slug}) -> /music.png`);
      continue;
    }

    const optimized = await sharp(meta.cover.data)
      .resize(MAX_COVER_EDGE_PX, MAX_COVER_EDGE_PX, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({
        mozjpeg: true,
        progressive: true,
        quality: JPEG_QUALITY,
      })
      .toBuffer();

    const outPath = path.join(COVERS_DIR, `${slug}.jpg`);
    writeFileSync(outPath, optimized);
    extracted += 1;
    const beforeKb = Math.round(meta.cover.data.length / 1024);
    const afterKb = Math.round(optimized.length / 1024);
    console.log(
      `✓ ${fileName} -> covers/${slug}.jpg (${beforeKb} Ko -> ${afterKb} Ko)`
    );
  }

  console.log(
    `\nTerminé : ${extracted} pochette(s) extraite(s), ${withoutCover} piste(s) sans pochette.`
  );
}

void main();
