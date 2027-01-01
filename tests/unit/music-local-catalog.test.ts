import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  type DbMusicTrackLike,
  mergeLocalAndDbTracks,
  trackMatchesSearchTerms,
} from "@/lib/music/catalog-merge";
import {
  listLocalMusicTracks,
  readLocalMusicCover,
  resolveFileNameFromLocalSentinel,
} from "@/lib/music/local-catalog";
import { deriveDeterministicMusicTrackId } from "@/lib/music/mp3-metadata";
import { DEFAULT_MUSIC_COVER_SRC } from "@/lib/music/types";

const UUID_V5_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe("mAI Music — catalogue local public/music et priorité sur la base", () => {
  it("détecte les 35 fichiers MP3 (dont les 17 nouveaux), durées réelles et 30 pochettes", () => {
    const tracks = listLocalMusicTracks();
    expect(tracks).toHaveLength(35);

    const bySlug = new Map(tracks.map((track) => [track.slug, track]));
    // Titres historiques + 17 nouveaux titres intégrés
    for (const slug of [
      "bankroll",
      "deep-ocean-calm",
      "direction-dubai",
      "midnight-study",
      "neon-drive",
      "neon-horizons",
      "one-in-space",
      "sovereign-ascent",
      "starlight-odyssey",
      "summer-gold",
      "voice-away",
      "we-are-free",
      "digital-cosmos",
      "euphoria-rising",
      "furia-noturna",
      "good-old-days",
      "green-screen-door",
      "mirror-on-the-wall",
      "neo-pulse",
      "night-pages",
      "obsidian-pulse",
      "paradise",
      "souvenirs-d-enfance",
      "stellar-horizon",
      "bay-from-above",
      "euphoric-horizons",
      "neon-skyline",
      "skyward",
      "velocity-shift",
    ]) {
      expect(bySlug.has(slug), `slug manquant : ${slug}`).toBe(true);
    }

    for (const track of tracks) {
      expect(track.id).toMatch(UUID_V5_REGEX);
      expect(track.id).toBe(deriveDeterministicMusicTrackId(track.slug));
      expect(track.durationSeconds).toBeGreaterThan(60);
      expect(track.durationSeconds).toBeLessThan(480);
      expect(track.description.length).toBeGreaterThan(40);
      expect("artist" in track).toBe(false);
    }

    const withCover = tracks.filter((track) => track.hasCover);
    const withoutCover = tracks
      .filter((track) => !track.hasCover)
      .map((track) => track.slug)
      .sort();
    expect(withCover).toHaveLength(30);
    expect(withoutCover).toEqual([
      "celestial-drift",
      "cybernetic-decay",
      "dreamy",
      "neon-horizons",
      "souvenirs-d-enfance",
    ]);

    // Vérifie que TOUTES les 30 pistes avec pochette disposent bien d'un fichier extrait
    // sur disque (évite tout 404 en environnement serverless Netlify/Vercel).
    for (const entry of withCover) {
      expect(
        entry.extractedCoverFileName,
        `pochette extraite manquante pour ${entry.slug}`
      ).not.toBeNull();
      expect(
        entry.extractedCoverPath,
        `chemin de pochette extrait manquant pour ${entry.slug}`
      ).not.toBeNull();
      if (entry.extractedCoverPath) {
        expect(
          fs.existsSync(entry.extractedCoverPath),
          `fichier de pochette absent : ${entry.extractedCoverPath}`
        ).toBe(true);
      }
    }

    // Vérifie que les pochettes extraites JPEG sont servies en priorité.
    for (const slug of [
      "bankroll",
      "bay-from-above",
      "euphoric-horizons",
      "midnight-study",
      "neon-skyline",
      "skyward",
      "summer-gold",
      "digital-cosmos",
      "furia-noturna",
      "obsidian-pulse",
      "stellar-horizon",
      "velocity-shift",
    ]) {
      const entry = bySlug.get(slug);
      expect(entry).toBeDefined();
      if (entry) {
        expect(entry.extractedCoverPath).not.toBeNull();
        const cover = readLocalMusicCover(entry);
        expect(cover).not.toBeNull();
        expect(cover?.mimeType).toBe("image/jpeg");
        expect(cover?.data[0]).toBe(0xff);
        expect(cover?.data[1]).toBe(0xd8);
        expect(cover?.data[2]).toBe(0xff);
      }
    }

    // Vérifie la compression de public/music.png (pochette par défaut).
    expect(DEFAULT_MUSIC_COVER_SRC).toBe("/music.png");
    const defaultCoverStat = fs.statSync(
      path.join(process.cwd(), "public", "music.png")
    );
    expect(defaultCoverStat.size).toBeGreaterThan(10_000);
    expect(defaultCoverStat.size).toBeLessThan(500_000);
  });

  it("priorise le dossier public/music sur les lignes DB portant le même slug", () => {
    const [firstLocal] = listLocalMusicTracks();
    expect(firstLocal).toBeDefined();

    const dbRows: DbMusicTrackLike[] = [
      {
        album: "Ancien album DB",
        bpm: 118,
        coverGifUrl: "https://media.exemple.com/anim.gif",
        coverImageUrl: "https://media.exemple.com/old.jpg",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        description: "Ancienne description DB",
        durationSeconds: 10,
        genre: "Autre",
        id: "11111111-1111-4111-8111-111111111111",
        isFeatured: false,
        mood: "detente",
        playCount: 42,
        slug: firstLocal.slug,
        tags: ["ancien"],
        title: "Ancien titre DB",
      },
      {
        album: "Hors dossier",
        bpm: 95,
        coverGifUrl: null,
        coverImageUrl: "https://media.exemple.com/extra.jpg",
        createdAt: new Date("2026-01-02T00:00:00.000Z"),
        description: "Piste uniquement en base",
        durationSeconds: 150,
        genre: "Jazz",
        id: "22222222-2222-4222-8222-222222222222",
        isFeatured: false,
        mood: "chill",
        playCount: 7,
        slug: "piste-db-seule",
        tags: ["jazz"],
        title: "Piste DB seule",
      },
    ];

    const merged = mergeLocalAndDbTracks({
      dbRows,
      favoriteIds: new Set(["11111111-1111-4111-8111-111111111111"]),
      localTracks: [firstLocal],
    });

    expect(merged).toHaveLength(2);
    // La piste locale prime sur le même slug tout en préservant l'ID, les écoutes et le GIF DB.
    expect(merged[0].id).toBe("11111111-1111-4111-8111-111111111111");
    expect(merged[0].title).toBe(firstLocal.title);
    expect(merged[0].description).toBe(firstLocal.description);
    expect(merged[0].durationSeconds).toBe(firstLocal.durationSeconds);
    expect(merged[0].playCount).toBe(42);
    expect(merged[0].isFavorite).toBe(true);
    expect(merged[0].coverGifSrc).toContain("kind=gif");
    // La piste présente uniquement en base reste accessible ensuite.
    expect(merged[1].slug).toBe("piste-db-seule");
  });

  it("filtre la recherche interne sans accent sur titre, description et tags", () => {
    const tracks = listLocalMusicTracks();
    const dubai = tracks.find((track) => track.slug === "direction-dubai");
    expect(dubai).toBeDefined();
    if (dubai) {
      expect(trackMatchesSearchTerms(dubai, ["dubai"])).toBe(true);
      expect(trackMatchesSearchTerms(dubai, ["premiere", "classe"])).toBe(true);
      expect(trackMatchesSearchTerms(dubai, ["synthwave"])).toBe(false);
    }
  });

  it("rejette les sentinelles de traversée de répertoire", () => {
    expect(
      resolveFileNameFromLocalSentinel("local://music/..%2Fsecret.mp3")
    ).toBeNull();
    expect(
      resolveFileNameFromLocalSentinel("local://music/sub%2Ftrack.mp3")
    ).toBeNull();
    expect(
      resolveFileNameFromLocalSentinel("local://music/track.wav")
    ).toBeNull();
    expect(resolveFileNameFromLocalSentinel("local://music/Bankroll.mp3")).toBe(
      "Bankroll.mp3"
    );
  });
});
