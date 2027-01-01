import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getTierRank } from "@/lib/auth/plan";

/**
 * BUG-M31 — codes d'abonnement.
 *
 * Trois invariants, figés ici parce qu'une refactorisation pourrait les défaire
 * silencieusement :
 *  - l'ordre des forfaits est strict (Free < Plus < Pro < Max) et un code ne
 *    RÉTROGRADE jamais ;
 *  - le rachat est inséré AVANT l'incrément du compteur d'utilisation, ce qui
 *    départage deux requêtes concurrentes du même compte ;
 *  - les codes d'environnement sont journalisés et bornés à un rachat par
 *    compte, au lieu d'être réutilisables à l'infini sans trace.
 */

function read(relative: string): string {
  return readFileSync(path.join(process.cwd(), relative), "utf8");
}

describe("Forfaits — ordre strict", () => {
  it("ordonne Free < Plus < Pro < Max", () => {
    expect(getTierRank("Free")).toBe(0);
    expect(getTierRank("Plus")).toBe(1);
    expect(getTierRank("Pro")).toBe(2);
    expect(getTierRank("Max")).toBe(3);
    expect(getTierRank("gratuit")).toBe(0);
    expect(getTierRank(null)).toBe(0);
  });

  it("détecte une rétrogradation", () => {
    expect(getTierRank("Plus") < getTierRank("Max")).toBe(true);
    expect(getTierRank("Max") < getTierRank("Plus")).toBe(false);
  });
});

describe("Next — redeemUpgradeCodeForUser", () => {
  const source = read("lib/auth/server/plans.ts");
  const fn = source.slice(
    source.indexOf("export async function redeemUpgradeCodeForUser"),
    source.indexOf("export async function downgradeUserToFree")
  );

  it("refuse une rétrogradation", () => {
    expect(fn).toContain("downgrade_refused");
    expect(fn).toContain("getTierRank(targetTier) < getTierRank(currentTier)");
  });

  it("insère le rachat avant le compteur", () => {
    const rachat = fn.indexOf("INSERT INTO subscription_code_redemptions");
    const compteur = fn.indexOf("UPDATE subscription_codes");
    expect(rachat).toBeGreaterThanOrEqual(0);
    expect(compteur).toBeGreaterThan(rachat);
  });

  it("journalise aussi les codes d'environnement", () => {
    expect(fn).toContain("code_label");
    expect(fn).toContain("already_redeemed");
  });
});

describe("Migration — unicité du rachat", () => {
  it("déclare UNIQUE(code_id, user_id) et le journal des codes d'environnement", () => {
    const migration = read(
      "lib/db/migrations/0111_subscription_redemption_unique.sql"
    );
    expect(migration).toContain('UNIQUE ("code_id", "user_id")');
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "code_label"');
    expect(migration).toContain("uq_redemption_code_label_user");
    // Idempotence : la migration doit être sûre à rejouer.
    expect(migration).toContain("IF NOT EXISTS");
    expect(migration).toContain("EXCEPTION");
  });
});
