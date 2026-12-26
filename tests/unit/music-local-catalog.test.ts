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

const UUID_V5_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe("mAI Music — catalogue local public/music et priorité sur la base", () => {
  it("détecte les 18 fichiers MP3 avec durées réelles, descriptions et pochettes APIC", () => {
    const tracks = listLocalMusicTracks();
    expect(tracks).toHaveLength(18);

    const bySlug = new Map(tracks.map((track) => [track.slug, track]));
    expect(bySlug.has("bankroll")).toBe(true);
    expect(bySlug.has("deep-ocean-calm")).toBe(true);
    expect(bySlug.has("direction-dubai")).toBe(true);
    expect(bySlug.has("midnight-study")).toBe(true);
    expect(bySlug.has("neon-drive")).toBe(true);
    expect(bySlug.has("neon-horizons")).toBe(true);
    expect(bySlug.has("one-in-space")).toBe(true);
    expect(bySlug.has("sovereign-ascent")).toBe(true);
    expect(bySlug.has("starlight-odyssey")).toBe(true);
    expect(bySlug.has("summer-gold")).toBe(true);
    expect(bySlug.has("voice-away")).toBe(true);
    expect(bySlug.has("we-are-free")).toBe(true);

    for (const track of tracks) {
      expect(track.id).toMatch(UUID_V5_REGEX);
      expect(track.id).toBe(deriveDeterministicMusicTrackId(track.slug));
      expect(track.durationSeconds).toBeGreaterThan(170);
      expect(track.durationSeconds).toBeLessThan(260);
      expect(track.description.length).toBeGreaterThan(40);
      expect("artist" in track).toBe(false);
    }

    const withCover = tracks.filter((track) => track.hasCover);
    const withoutCover = tracks.filter((track) => !track.hasCover);
    expect(withCover).toHaveLength(14);
    expect(withoutCover).toHaveLength(4);

    // Vérifie l'extraction réelle de pochettes JPEG intégrées.
    for (const slug of ["bankroll", "midnight-study", "summer-gold"]) {
      const entry = bySlug.get(slug);
      expect(entry).toBeDefined();
      if (entry) {
        const cover = readLocalMusicCover(entry);
        expect(cover).not.toBeNull();
        expect(cover?.mimeType).toBe("image/jpeg");
        expect(cover?.data[0]).toBe(0xff);
        expect(cover?.data[1]).toBe(0xd8);
        expect(cover?.data[2]).toBe(0xff);
      }
    }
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
