import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Garde du budget CU-hours Neon (offre gratuite : 100 CU/mois, compute 0,25 CU,
 * auto-suspend 5 min). Deux règles à ne pas réintroduire :
 *
 *  1. La relève des routes lourdes doit rester plus espacée que l'auto-suspend
 *     (5 min), sinon le compute ne s'endort jamais et les CU explosent.
 *  2. Pas de `revalidateOnFocus: true` sur les routes lourdes : un retour
 *     d'onglet déclenchait une rafale de requêtes Neon (Wakies = 8 SELECT).
 */
describe("Budget CU-hours Neon", () => {
  const root = process.cwd();

  it("la relève Wakies reste au-delà de l'auto-suspend Neon (5 min)", () => {
    const source = readFileSync(
      join(root, "components", "wakies", "polling.ts"),
      "utf8"
    );
    const match = source.match(/WAKIES_POLL_MS\s*=\s*(\d+(?:_\d+)*)/);
    expect(match, "WAKIES_POLL_MS doit être un littéral numérique").not.toBe(
      null
    );
    const valeur = Number(match?.[1].replaceAll("_", ""));
    // > 5 min : laisse au compute une fenêtre de sommeil entre deux relèves.
    expect(valeur).toBeGreaterThan(5 * 60_000);
  });

  it("aucune route lourde ne revalide au focus", () => {
    const routesLourdes = [
      "components/wakies/workspace-app.tsx",
      "components/wakies/Chat.tsx",
      "components/wakies/FriendsScreen.tsx",
      "components/wakies/GoalsScreen.tsx",
      "components/wakies/MonProfilCard.tsx",
      "components/wakies/ModelPicker.tsx",
      "hooks/use-projects.ts",
      "hooks/use-agent-flags.ts",
      "hooks/use-notifications.ts",
    ];
    for (const fichier of routesLourdes) {
      const source = readFileSync(join(root, fichier), "utf8");
      expect(
        source.includes("revalidateOnFocus: true"),
        `${fichier} ne doit pas revalider au focus (rafale Neon)`
      ).toBe(false);
    }
  });

  it("le SWRProvider global coupe la revalidation au focus", () => {
    const source = readFileSync(
      join(root, "components", "common", "swr-provider.tsx"),
      "utf8"
    );
    expect(source).toContain("revalidateOnFocus: false");
  });
});
