import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..", "..");

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

describe("Page Tarifs (/site/pricing)", () => {
  const pricingSource = readRepoFile("app/(chat)/site/pricing/page.tsx");

  it("affiche les quotas hebdomadaires mAI Web dérivés de TIER_LIMITS et les autres quotas attendus", () => {
    expect(pricingSource).toContain("TIER_LIMITS");
    expect(pricingSource).toContain(
      "formatTokenCount(limits.chatWeeklyTokens)"
    );
    expect(pricingSource).toContain(
      "formatTokenCount(limits.speechWeeklyTokens)"
    );
    expect(pricingSource).toContain("tokens / semaine");

    // Les autres quotas restent présents
    expect(pricingSource).toContain("Stockage cloud");
    expect(pricingSource).toContain("Images");
    expect(pricingSource).toContain("Audio");
    expect(pricingSource).toContain("Plugins et MCP");
    expect(pricingSource).toContain("Agents personnalisés");
    expect(pricingSource).toContain("Vibe");
    expect(pricingSource).toContain("Accès prioritaire aux nouveautés");
  });

  it("intègre le panneau de paiement et la célébration directement dans /site/pricing sans lien #upgrade-code", () => {
    expect(pricingSource).toContain("PricingCheckoutPanel");
    expect(pricingSource).toContain("DowngradeFreeDialog");
    expect(pricingSource).toContain("UpgradeCelebration");
    expect(pricingSource).not.toContain("#upgrade-code");
  });

  it("présente Plugins & MCP comme inclus dans tous les forfaits", () => {
    expect(pricingSource).toContain('pluginsMCP: "Inclus"');
    const plansBlock = pricingSource.slice(
      pricingSource.indexOf("const PLAN_META"),
      pricingSource.indexOf("const PLANS =")
    );
    const paidSection = plansBlock.slice(plansBlock.indexOf("plus: {"));
    expect(paidSection).not.toContain("pluginsMCP");

    const publicPricingSource = readRepoFile("apps/site/app/pricing/page.tsx");
    expect(publicPricingSource).toContain(
      'pluginsMCP: "Inclus pour tous les forfaits"'
    );
    const publicPlansBlock = publicPricingSource.slice(
      publicPricingSource.indexOf("const PLANS"),
      publicPricingSource.indexOf("function PricingContent")
    );
    const publicPaidSection = publicPlansBlock.slice(
      publicPlansBlock.indexOf('id: "plus"')
    );
    expect(publicPaidSection).not.toContain("pluginsMCP");
  });

  it("renvoie un visiteur vers la connexion de l'hôte avec le retour sur Tarifs", () => {
    expect(pricingSource).toContain("/login?redirectUrl=");
    expect(pricingSource).toContain("/site/pricing");
    expect(pricingSource).not.toContain("/account/login");
    expect(pricingSource).not.toContain("/account/register");
  });
});
