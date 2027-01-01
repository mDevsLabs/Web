import { describe, expect, it } from "vitest";
import {
  filterSlashActions,
  MUSIC_SLASH_QUICK_ACTIONS,
} from "@/components/music/music-ai-mention-menu";
import {
  buildSmartSessionTracks,
  computeCrossfadeGains,
  estimateTrackEnergy,
} from "@/lib/music/audio-engine";
import {
  clampEqGainDb,
  DEFAULT_MUSIC_AUDIO_EFFECTS,
  MUSIC_EQ_PRESETS,
  type MusicTrackDTO,
  normalizeMusicAudioEffects,
  resolveEqBandsForPreset,
} from "@/lib/music/types";

function makeTrack(
  id: string,
  overrides: Partial<MusicTrackDTO> = {}
): MusicTrackDTO {
  return {
    album: "mAI Originals",
    audioSrc: `/api/music/media/${id}?kind=audio`,
    bpm: 100,
    coverSrc: `/api/music/media/${id}?kind=cover`,
    createdAt: "2026-01-01T00:00:00.000Z",
    description: null,
    durationSeconds: 180,
    genre: "Électro",
    id,
    isFeatured: false,
    mood: "focus",
    playCount: 10,
    slug: id,
    tags: [],
    title: `Titre ${id}`,
    ...overrides,
  };
}

describe("mAI Music — moteur audio, égaliseur et sessions intelligentes", () => {
  it("borne et arrondit les gains d'égaliseur par pas de 0,5 dB", () => {
    expect(clampEqGainDb(18)).toBe(12);
    expect(clampEqGainDb(-25)).toBe(-12);
    expect(clampEqGainDb(3.26)).toBe(3.5);
    expect(clampEqGainDb(-1.1)).toBe(-1);
    expect(clampEqGainDb(Number.NaN)).toBe(0);
  });

  it("résout correctement les 10 préréglages d'égaliseur et le mode personnalisé", () => {
    expect(resolveEqBandsForPreset("flat")).toEqual({
      bass: 0,
      mid: 0,
      treble: 0,
    });
    expect(resolveEqBandsForPreset("bass_boost")).toEqual(
      MUSIC_EQ_PRESETS.bass_boost.bands
    );
    expect(resolveEqBandsForPreset("lofi")).toEqual(
      MUSIC_EQ_PRESETS.lofi.bands
    );
    expect(resolveEqBandsForPreset("studio")).toEqual(
      MUSIC_EQ_PRESETS.studio.bands
    );
    expect(resolveEqBandsForPreset("club")).toEqual(
      MUSIC_EQ_PRESETS.club.bands
    );
    expect(resolveEqBandsForPreset("ambient")).toEqual(
      MUSIC_EQ_PRESETS.ambient.bands
    );
    expect(
      resolveEqBandsForPreset("custom", { bass: 14, mid: -2.4, treble: 4 })
    ).toEqual({ bass: 12, mid: -2.5, treble: 4 });
  });

  it("normalise une configuration audio corrompue ou hors bornes", () => {
    expect(normalizeMusicAudioEffects(null)).toEqual(
      DEFAULT_MUSIC_AUDIO_EFFECTS
    );
    const custom = normalizeMusicAudioEffects({
      crossfadeSeconds: 99,
      eqBands: { bass: 20, mid: -15, treble: 2.2 },
      eqPreset: "custom",
      normalizeVolume: true,
      softFade: false,
      spatialMode: true,
      visualizerMode: "halo",
    });
    expect(custom).toEqual({
      crossfadeSeconds: 12,
      eqBands: { bass: 12, mid: -12, treble: 2 },
      eqPreset: "custom",
      normalizeVolume: true,
      softFade: false,
      spatialMode: true,
      visualizerMode: "halo",
    });

    const invalid = normalizeMusicAudioEffects({
      crossfadeSeconds: -5,
      eqPreset: "inconnu",
      spatialMode: "oui",
      visualizerMode: "invalide",
    });
    expect(invalid.crossfadeSeconds).toBe(0);
    expect(invalid.eqPreset).toBe("flat");
    expect(invalid.spatialMode).toBe(false);
    expect(invalid.visualizerMode).toBe("bars");
  });

  it("respecte la courbe à puissance constante (out² + in² = 1) pour le crossfade", () => {
    const start = computeCrossfadeGains(0);
    expect(start.outgoing).toBeCloseTo(1, 5);
    expect(start.incoming).toBeCloseTo(0, 5);

    const end = computeCrossfadeGains(1);
    expect(end.outgoing).toBeCloseTo(0, 5);
    expect(end.incoming).toBeCloseTo(1, 5);

    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      const { incoming, outgoing } = computeCrossfadeGains(p);
      expect(incoming * incoming + outgoing * outgoing).toBeCloseTo(1, 5);
    }

    expect(computeCrossfadeGains(-5).outgoing).toBeCloseTo(1, 5);
    expect(computeCrossfadeGains(5).incoming).toBeCloseTo(1, 5);
    expect(computeCrossfadeGains(Number.NaN).outgoing).toBeCloseTo(1, 5);
  });

  it("estime l'énergie depuis le BPM ou l'ambiance de repli", () => {
    expect(estimateTrackEnergy(makeTrack("a", { bpm: 135 }))).toBe(135);
    expect(
      estimateTrackEnergy(makeTrack("b", { bpm: null, mood: "detente" }))
    ).toBeLessThan(
      estimateTrackEnergy(makeTrack("c", { bpm: null, mood: "energie" }))
    );
  });

  it("compose des sessions intelligentes selon la courbe d'énergie", () => {
    const catalog = [
      makeTrack("t1", { bpm: 70, durationSeconds: 200, mood: "chill" }),
      makeTrack("t2", { bpm: 95, durationSeconds: 200, mood: "focus" }),
      makeTrack("t3", { bpm: 115, durationSeconds: 200, mood: "epique" }),
      makeTrack("t4", { bpm: 138, durationSeconds: 200, mood: "energie" }),
      makeTrack("t5", { bpm: 82, durationSeconds: 200, mood: "chill" }),
    ];

    const ramp = buildSmartSessionTracks({
      energyCurve: "ramp_up",
      targetMinutes: 20,
      tracks: catalog,
    });
    expect(ramp.map((t) => t.bpm)).toEqual([70, 82, 95, 115, 138]);

    const windDown = buildSmartSessionTracks({
      energyCurve: "wind_down",
      targetMinutes: 20,
      tracks: catalog,
    });
    expect(windDown.map((t) => t.bpm)).toEqual([138, 115, 95, 82, 70]);

    const wave = buildSmartSessionTracks({
      energyCurve: "wave",
      targetMinutes: 20,
      tracks: catalog,
    });
    expect(wave).toHaveLength(5);
    // Pic d'énergie au centre de la vague
    expect(wave[2].bpm).toBe(138);

    const moodOnly = buildSmartSessionTracks({
      energyCurve: "ramp_up",
      mood: "chill",
      targetMinutes: 10,
      tracks: catalog,
    });
    expect(moodOnly.every((t) => t.mood === "chill")).toBe(true);

    expect(
      buildSmartSessionTracks({
        energyCurve: "steady",
        targetMinutes: 15,
        tracks: [],
      })
    ).toEqual([]);
  });

  it("expose les nouvelles commandes rapides / (fondu, égaliseur, session, déplacer, épingler, accueil)", () => {
    const ids = new Set(MUSIC_SLASH_QUICK_ACTIONS.map((a) => a.id));
    for (const expected of [
      "fondu",
      "egaliseur",
      "session",
      "deplacer",
      "epingler",
      "accueil",
    ]) {
      expect(ids.has(expected), `action /${expected} manquante`).toBe(true);
    }
    expect(filterSlashActions("egaliseur")[0]?.id).toBe("egaliseur");
    expect(filterSlashActions("fondu")[0]?.id).toBe("fondu");
  });
});
