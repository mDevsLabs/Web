import { describe, expect, it } from "vitest";
import {
  MAI_MUSIC_AI_PANEL_EVENT,
  normalizeMusicMoodInput,
} from "@/lib/music/types";

describe("Assistant mAI Music — normalisation d'ambiances & contrat", () => {
  it("normalise les libellés français accentués et synonymes vers les IDs canoniques", () => {
    expect(normalizeMusicMoodInput("Focus & Code")).toBe("focus");
    expect(normalizeMusicMoodInput("Énergie")).toBe("energie");
    expect(normalizeMusicMoodInput("énergique")).toBe("energie");
    expect(normalizeMusicMoodInput("Nocturne")).toBe("nuit");
    expect(normalizeMusicMoodInput("Cinématique")).toBe("epique");
    expect(normalizeMusicMoodInput("Détente")).toBe("detente");
    expect(normalizeMusicMoodInput("Chill & Lo-Fi")).toBe("chill");
    expect(normalizeMusicMoodInput("musique pour travailler")).toBe(
      "musique pour travailler"
    );
    expect(normalizeMusicMoodInput("ambiance travail")).toBe("focus");
  });

  it("retourne undefined pour une valeur vide", () => {
    expect(normalizeMusicMoodInput("")).toBeUndefined();
    expect(normalizeMusicMoodInput("   ")).toBeUndefined();
    expect(normalizeMusicMoodInput(null)).toBeUndefined();
    expect(normalizeMusicMoodInput(undefined)).toBeUndefined();
  });

  it("expose un nom d'événement dédié pour l'ouverture du panneau mAI", () => {
    expect(MAI_MUSIC_AI_PANEL_EVENT).toBe("mai:music-ai-panel");
  });
});
