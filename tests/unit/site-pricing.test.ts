import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..", "..");

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

describe("Page Tarifs (/site/pricing)", () => {
  const pricingSource = readRepoFile("app/(chat)/site/pricing/page.tsx");

  it("remplace uniquement le Quota mAI par les 4 phrases attendues tout en gardant les autres quotas", () => {
    expect(pricingSource).toContain("Une limite élevée pour tester");
    expect(pricingSource).toContain(
      "Des limites importantes pour des petits projets"
    );
    expect(pricingSource).toContain("Une puissance incroyable");
    expect(pricingSource).toContain(
      "Les limites les plus élevées pour un travail perfectionné"
    );

    // Les autres quotas restent intacts
    expect(pricingSource).toContain("Stockage Cloud");
    expect(pricingSource).toContain("Quota Images");
    expect(pricingSource).toContain("Quota Audio (TTS)");
    expect(pricingSource).toContain("Plugins &amp; MCP");
    expect(pricingSource).toContain("Agents");
    expect(pricingSource).toContain("Vibe");
    expect(pricingSource).toContain(
      "Accès prioritaire aux nouvelles fonctionnalités"
    );
  });

  it("intègre les dialogues et la célébration directement dans /site/pricing sans lien #upgrade-code", () => {
    expect(pricingSource).toContain("UpgradeCodeDialog");
    expect(pricingSource).toContain("DowngradeFreeDialog");
    expect(pricingSource).toContain("UpgradeCelebration");
    expect(pricingSource).not.toContain("#upgrade-code");
  });

  it("présente Plugins & MCP comme inclus dans tous les forfaits", () => {
    expect(pricingSource).toContain(
      'pluginsMCP: "Inclus pour tous les forfaits"'
    );
    const plansBlock = pricingSource.slice(
      pricingSource.indexOf("const PLANS"),
      pricingSource.indexOf("function PricingContent")
    );
    const paidSection = plansBlock.slice(plansBlock.indexOf('id: "plus"'));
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
