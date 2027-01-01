import { describe, expect, it } from "vitest";
import {
  adminMusicTrackInputSchema,
  parseDurationInput,
  parseTagsInput,
} from "../../scripts/admin-music";

describe("CLI scripts/admin-music.ts", () => {
  it("parse les durées en secondes ou au format mm:ss / hh:mm:ss", () => {
    expect(parseDurationInput("3:25")).toBe(205);
    expect(parseDurationInput("1:02:05")).toBe(3725);
    expect(parseDurationInput("180")).toBe(180);
    expect(parseDurationInput(95)).toBe(95);
    expect(parseDurationInput("")).toBe(0);
  });

  it("normalise les tags et valide les URLs HTTPS audio/pochette", () => {
    expect(parseTagsInput("synth, focus , , nuit")).toEqual([
      "synth",
      "focus",
      "nuit",
    ]);

    expect("artist" in adminMusicTrackInputSchema.shape).toBe(false);

    const ok = adminMusicTrackInputSchema.safeParse({
      audioUrl: "https://media.exemple.com/tracks/horizon.mp3",
      coverGifUrl: "https://media.exemple.com/covers/horizon.gif",
      coverImageUrl: "https://media.exemple.com/covers/horizon.jpg",
      durationSeconds: 210,
      genre: "Synthwave",
      mood: "focus",
      title: "Horizon mAI",
    });
    expect(ok.success).toBe(true);
    expect(ok.data && "artist" in ok.data).toBe(false);

    const badGif = adminMusicTrackInputSchema.safeParse({
      audioUrl: "https://media.exemple.com/tracks/horizon.mp3",
      coverGifUrl: "http://media.exemple.com/covers/horizon.gif",
      title: "GIF HTTP refusé",
    });
    expect(badGif.success).toBe(false);

    const rejected = adminMusicTrackInputSchema.safeParse({
      audioUrl: "http://media.exemple.com/tracks/horizon.mp3",
      title: "Non sécurisé",
    });
    expect(rejected.success).toBe(false);
  });
});
