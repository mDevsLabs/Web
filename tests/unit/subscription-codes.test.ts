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

describe("Backend Deno — /verify-code", () => {
  const source = read("auth.ts");
  const handler = source.slice(
    source.indexOf('app.post("/verify-code"'),
    source.indexOf('app.post("/update-profile"')
  );

  it("refuse une rétrogradation avec un 409", () => {
    expect(handler).toContain(
      "getTierRank(targetTier) < getTierRank(currentTier)"
    );
    expect(handler).toContain("409");
  });

  it("insère le rachat AVANT d'incrémenter le compteur", () => {
    const rachat = handler.indexOf(
      "INSERT INTO subscription_code_redemptions (code_id, user_id)"
    );
    const compteur = handler.indexOf("UPDATE subscription_codes");
    expect(rachat).toBeGreaterThanOrEqual(0);
    expect(compteur).toBeGreaterThan(rachat);
    expect(handler).toContain("RETURNING id");
    expect(handler).toContain("CodeAbonnementError");
  });

  it("ne pré-contrôle plus « déjà utilisé » avant la réservation", () => {
    // Le pré-contrôle était exécuté hors transaction : deux requêtes
    // concurrentes passaient toutes les deux.
    expect(handler).not.toContain(
      "SELECT id FROM subscription_code_redemptions"
    );
  });

  it("journalise les codes d'environnement", () => {
    expect(handler).toContain("envCodeLabel");
    expect(handler).toContain("code_label");
  });

  it("aligne les clés API sur l'ID canonique", () => {
    expect(handler).toMatch(
      /UPDATE mprojects_api_keys SET plan = \$\{targetTier\}/
    );
    expect(handler).toMatch(
      /WHERE user_id::text = \$\{canonicalUserId\}::text/
    );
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
