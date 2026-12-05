import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildMonthlyPassTiers,
  formatPassMonthLabel,
  nextUnlockablePassTier,
  PASS_TIER_COST_BW,
  PASS_TOTAL_TIERS,
} from "@/lib/blackline/pass-catalog";
import { normalizeBlacklineSettings } from "@/lib/blackline/settings";

describe("BlackWorld Pass & boutiques migrées (migration 0095)", () => {
  it("génère 50 paliers mensuels à 150 BW avec récompense et boost sans numéro de saison", () => {
    const tiers = buildMonthlyPassTiers("2026-11");
    expect(tiers).toHaveLength(PASS_TOTAL_TIERS);
    expect(PASS_TOTAL_TIERS).toBe(50);
    expect(PASS_TIER_COST_BW).toBe(150);
    for (const t of tiers) {
      expect(t.costBw).toBe(150);
      expect(t.rewardName.length).toBeGreaterThan(2);
      expect(t.boostLabel.length).toBeGreaterThan(2);
    }

    const label = formatPassMonthLabel("2026-11");
    expect(label).toBe("Novembre 2026");
    expect(label.toLowerCase()).not.toContain("saison");
    expect(nextUnlockablePassTier([])).toBe(1);
    expect(nextUnlockablePassTier([1, 2, 3])).toBe(4);
  });

  it("normalise les nouveaux réglages téléphone (phoneTheme, showHomeRoute)", () => {
    expect(
      normalizeBlacklineSettings({ phoneTheme: "light", showHomeRoute: false })
    ).toMatchObject({
      phoneTheme: "light",
      showHomeRoute: false,
    });
    expect(
      normalizeBlacklineSettings({ phoneTheme: "invalid" })
    ).not.toHaveProperty("phoneTheme");
  });

  it("déclare la migration 0095 dans le journal et les tables dans le SQL", () => {
    const root = resolve(process.cwd());
    const sql = readFileSync(
      resolve(root, "lib/db/migrations/0095_shops_and_blackworld_pass.sql"),
      "utf8"
    );
    const journal = JSON.parse(
      readFileSync(
        resolve(root, "lib/db/migrations/meta/_journal.json"),
        "utf8"
      )
    ) as { entries: { tag: string }[] };

    expect(
      journal.entries.some((e) => e.tag === "0095_shops_and_blackworld_pass")
    ).toBe(true);
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "BlackworldShopItem"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "BlackworldPassTier"');
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS "BlackworldPassProgress"'
    );
    expect(sql).toContain('INSERT INTO "QuizzlyShopItem"');
    expect(sql).toContain('INSERT INTO "BlackworldShopItem"');
  });
});
