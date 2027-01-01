import { describe, expect, it } from "vitest";
import {
  filterMentionPlaylists,
  filterMentionTracks,
  filterSlashActions,
  MUSIC_SLASH_QUICK_ACTIONS,
} from "@/components/music/music-ai-mention-menu";
import {
  DEFAULT_MUSIC_COVER_SRC,
  DEFAULT_MUSIC_HOME_LAYOUT,
  MUSIC_HOME_SECTION_IDS,
  type MusicPlaylistDTO,
  type MusicTrackDTO,
  normalizeMusicHomeLayout,
} from "@/lib/music/types";

const SAMPLE_TRACKS: MusicTrackDTO[] = [
  {
    album: "Horizon",
    audioSrc: "/api/music/media/1",
    bpm: 124,
    coverGifSrc: null,
    coverSrc: "/api/music/media/1?kind=cover",
    createdAt: "2026-01-01T00:00:00.000Z",
    description: "Synthwave nocturne lumineux",
    durationSeconds: 210,
    genre: "Synthwave",
    id: "t1",
    isFavorite: true,
    isFeatured: true,
    mood: "nuit",
    playCount: 14,
    slug: "digital-cosmos",
    tags: ["espace", "neon"],
    title: "Digital Cosmos",
  },
  {
    album: "Mémoires",
    audioSrc: "/api/music/media/2",
    bpm: 84,
    coverGifSrc: null,
    coverSrc: null,
    createdAt: "2026-01-02T00:00:00.000Z",
    description: "Piano nostalgique et chaleureux",
    durationSeconds: 185,
    genre: "Lo-Fi",
    id: "t2",
    isFavorite: false,
    isFeatured: false,
    mood: "detente",
    playCount: 3,
    slug: "souvenirs-d-enfance",
    tags: ["piano", "doux"],
    title: "Souvenirs d'enfance",
  },
];

const SAMPLE_PLAYLISTS: MusicPlaylistDTO[] = [
  {
    coverSrc: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: "Concentration tardive et code",
    id: "p1",
    isOfficial: false,
    isOwner: true,
    isPublic: false,
    previewCovers: [],
    shareToken: null,
    title: "Nuit de Code",
    totalDurationSeconds: 1620,
    trackCount: 8,
    updatedAt: "2026-01-02T00:00:00.000Z",
  },
  {
    coverSrc: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: "Énergie maximale",
    id: "p2",
    isOfficial: false,
    isOwner: true,
    isPublic: true,
    previewCovers: [],
    shareToken: "tok",
    title: "Échauffement Sport",
    totalDurationSeconds: 2400,
    trackCount: 12,
    updatedAt: "2026-01-03T00:00:00.000Z",
  },
];

describe("mAI Music — personnalisation de l'accueil et mentions @ /", () => {
  it("normalise la disposition d'accueil en complétant les sections manquantes et en filtrant les doublons", () => {
    const fallback = normalizeMusicHomeLayout(null);
    expect(fallback.sections.map((s) => s.id)).toEqual([
      ...MUSIC_HOME_SECTION_IDS,
    ]);
    expect(fallback.defaultCatalogSort).toBe(
      DEFAULT_MUSIC_HOME_LAYOUT.defaultCatalogSort
    );

    const custom = normalizeMusicHomeLayout({
      defaultCatalogSort: "bpm",
      sections: [
        { id: "playlists", visible: true },
        { id: "hero", visible: false },
        { id: "playlists", visible: false },
        { id: "inconnue" as never, visible: true },
      ],
    });

    expect(custom.defaultCatalogSort).toBe("bpm");
    expect(custom.sections[0]).toEqual({ id: "playlists", visible: true });
    expect(custom.sections[1]).toEqual({ id: "hero", visible: false });
    expect(custom.sections).toHaveLength(MUSIC_HOME_SECTION_IDS.length);
    // Toutes les autres sections connues sont ajoutées visibles par défaut.
    const restIds = custom.sections.slice(2).map((s) => s.id);
    expect(restIds).toContain("catalog");
    expect(restIds).toContain("pinned_playlists");
    expect(custom.sections.slice(2).every((s) => s.visible)).toBe(true);
  });

  it("filtre les titres (@) et playlists (/) sans sensibilité aux accents", () => {
    expect(DEFAULT_MUSIC_COVER_SRC).toBe("/music.png");

    expect(
      filterMentionTracks(SAMPLE_TRACKS, "cosmos").map((t) => t.id)
    ).toEqual(["t1"]);
    expect(
      filterMentionTracks(SAMPLE_TRACKS, "piano").map((t) => t.id)
    ).toEqual(["t2"]);
    expect(
      filterMentionTracks(SAMPLE_TRACKS, "memoires").map((t) => t.id)
    ).toEqual(["t2"]);

    expect(
      filterMentionPlaylists(SAMPLE_PLAYLISTS, "echauffement").map((p) => p.id)
    ).toEqual(["p2"]);
    expect(
      filterMentionPlaylists(SAMPLE_PLAYLISTS, "code").map((p) => p.id)
    ).toEqual(["p1"]);
  });

  it("filtre les actions rapides / de mAI Music", () => {
    expect(MUSIC_SLASH_QUICK_ACTIONS.length).toBeGreaterThanOrEqual(8);
    expect(
      filterSlashActions("aleatoire").some((a) => a.id === "aleatoire")
    ).toBe(true);
    expect(filterSlashActions("tri").some((a) => a.id === "trier")).toBe(true);
  });
});
