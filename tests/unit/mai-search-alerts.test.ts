import { describe, expect, it } from "vitest";
import {
  alertDayKey,
  computeNextAlertRunAt,
  diffAlertDigest,
  normalizeAlertTimeZone,
  resolveAlertSearchConfig,
} from "@/lib/search/alerts-logic";

describe("Lot D — Veille mAI Search (résolution serveur, fuseau IANA, déduplication digest)", () => {
  it("impose le plafond des préférences et du forfait (fail-safe free)", () => {
    const freeRes = resolveAlertSearchConfig({
      preferredCount: 100,
      preferredSources: ["web", "news"],
      requestedCount: 200,
      requestedSources: ["web", "github", "arxiv"],
      tier: "invalide",
    });
    // `free` plafonne à 50 par source et n'élargit pas au-delà de ["web", "news"].
    expect(freeRes.count).toBe(50);
    expect(freeRes.sources).toEqual(["web"]);

    const maxRes = resolveAlertSearchConfig({
      preferredCount: 200,
      preferredSources: ["web", "news", "wikipedia"],
      requestedCount: 180,
      requestedSources: ["news", "wikipedia"],
      tier: "max",
    });
    expect(maxRes.count).toBe(180);
    expect(maxRes.sources).toEqual(["news", "wikipedia"]);
  });

  it("calcule la prochaine échéance dans le fuseau IANA demandé et valide le repli Europe/Paris", () => {
    expect(normalizeAlertTimeZone("Zone/Invalide")).toBe("Europe/Paris");
    const base = new Date("2026-06-10T10:00:00.000Z");

    const dailyNext = computeNextAlertRunAt({
      frequency: "daily",
      from: base,
      timezone: "Europe/Paris",
    });
    expect(dailyNext.getTime()).toBeGreaterThan(base.getTime());
    expect(alertDayKey(dailyNext, "Europe/Paris")).toBe("2026-06-11");

    const weeklyNext = computeNextAlertRunAt({
      frequency: "weekly",
      from: base,
      timezone: "America/New_York",
    });
    expect(alertDayKey(weeklyNext, "America/New_York")).toBe("2026-06-17");
  });

  it("déduplique les résultats déjà vus et ne signale aucune nouveauté au rejeu", () => {
    const hits = [
      { title: "Article A", url: "https://exemple.fr/a#section-1" },
      { title: "Article B", url: "https://exemple.fr/b" },
    ];
    const run1 = diffAlertDigest([], hits);
    expect(run1.newHits).toHaveLength(2);
    expect(run1.nextHashes).toHaveLength(2);

    // Rejeu des mêmes URLs (y compris avec un fragment différent) -> 0 nouveauté
    const run2 = diffAlertDigest(run1.nextHashes, [
      { title: "Article A", url: "https://exemple.fr/a#autre" },
      { title: "Article B", url: "https://exemple.fr/b" },
    ]);
    expect(run2.newHits).toHaveLength(0);

    // Un nouvel article apparaît -> 1 seule nouveauté
    const run3 = diffAlertDigest(run2.nextHashes, [
      ...hits,
      { title: "Article C", url: "https://exemple.fr/c" },
    ]);
    expect(run3.newHits).toHaveLength(1);
    expect(run3.newHits[0]?.url).toBe("https://exemple.fr/c");
  });
});
