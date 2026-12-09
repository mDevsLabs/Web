import { describe, expect, it } from "vitest";
import {
  isMaiSessionRevoked,
  markMaiSessionRevoked,
} from "@/lib/auth/session";

describe("Révocations en mémoire — aucune éviction d'une entrée vivante (F-03)", () => {
  it("une révocation valide survit à plus de 500 nouvelles entrées", () => {
    const victim = "retention-test-victim-token";
    markMaiSessionRevoked(victim);
    expect(isMaiSessionRevoked(victim)).toBe(true);

    // Ancien comportement : une Map plafonnée à 500 évincait la plus ancienne
    // entrée (FIFO) — un flood de déconnexions suffisait à réhabiliter un
    // jeton encore valide.
    for (let index = 0; index < 800; index += 1) {
      markMaiSessionRevoked(`retention-test-flood-${index}`);
    }

    expect(isMaiSessionRevoked(victim)).toBe(true);
  });
});
