import { describe, expect, it } from "vitest";
import {
  isAllowedAudioContentType,
  isAllowedImageContentType,
  validateHttpsMediaUrl,
} from "@/lib/music/media-proxy";
import {
  buildAutomaticMixes,
  buildSimilarTrackMix,
} from "@/lib/music/mix-engine";
import {
  estMusiquePublique,
  jetonMusiquePublique,
} from "@/lib/music/public-policy";
import {
  formatMusicDuration,
  type MusicTrackDTO,
  slugifyMusicTitle,
} from "@/lib/music/types";

function track(overrides: Partial<MusicTrackDTO>): MusicTrackDTO {
  return {
    album: null,
    artist: "mAI Studio",
    audioSrc: "/api/music/media/t1?kind=audio",
    bpm: 120,
    coverSrc: null,
    createdAt: "2026-12-24T09:00:00.000Z",
    description: null,
    durationSeconds: 185,
    genre: "Électro",
    id: "t1",
    isFeatured: false,
    mood: "focus",
    playCount: 10,
    slug: "piste-1",
    tags: ["synth", "focus"],
    title: "Piste 1",
    ...overrides,
  };
}

describe("mAI Music — moteur de mix, politique publique et proxy média", () => {
  it("construit les mix automatiques En boucle, Découverte et par ambiance", () => {
    const catalog = [
      track({ id: "t1", mood: "focus", playCount: 30, title: "Focus Pulse" }),
      track({ id: "t2", mood: "chill", playCount: 5, title: "Lo-Fi Rain" }),
      track({ id: "t3", mood: "focus", playCount: 12, title: "Deep Code" }),
    ];
    const mixes = buildAutomaticMixes({
      catalog,
      favoriteTrackIds: new Set(["t1"]),
      playCountByTrackId: new Map([["t1", 4]]),
    });

    expect(mixes.some((m) => m.kind === "on_repeat")).toBe(true);
    expect(mixes.some((m) => m.kind === "discovery")).toBe(true);
    expect(mixes.some((m) => m.id === "mood:focus")).toBe(true);

    const radio = buildSimilarTrackMix(catalog[0], catalog, 5);
    expect(radio.tracks[0].id).toBe("t1");
    expect(radio.tracks[1].id).toBe("t3");
  });

  it("valide strictement les liens de partage public /music/share/[token]", () => {
    const token = "AbCdEfGhIjKlMnOpQrSt1234";
    expect(estMusiquePublique(`/music/share/${token}`)).toBe(true);
    expect(jetonMusiquePublique(`/music/share/${token}`)).toBe(token);
    expect(estMusiquePublique("/music/share/trop-court")).toBe(false);
    expect(estMusiquePublique(`/music/share/${token}/extra`)).toBe(false);
    expect(estMusiquePublique("/music/library")).toBe(false);
  });

  it("refuse les URLs non HTTPS et filtre les MIME audio/image", () => {
    expect(validateHttpsMediaUrl("http://exemple.com/track.mp3").ok).toBe(
      false
    );
    expect(
      validateHttpsMediaUrl("https://user:pass@exemple.com/a.mp3").ok
    ).toBe(false);
    expect(validateHttpsMediaUrl("https://cdn.exemple.com/track.mp3").ok).toBe(
      true
    );
    expect(isAllowedAudioContentType("audio/mpeg")).toBe(true);
    expect(isAllowedAudioContentType("text/html")).toBe(false);
    expect(isAllowedImageContentType("image/webp")).toBe(true);
    expect(isAllowedImageContentType("image/svg+xml")).toBe(false);
    expect(formatMusicDuration(185)).toBe("3:05");
    expect(slugifyMusicTitle("Écho Nocturne #1")).toBe("echo-nocturne-1");
  });
});
