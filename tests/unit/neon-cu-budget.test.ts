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
 *     d'onglet déclenchait une rafale de requêtes Neon.
 */
describe("Budget CU-hours Neon", () => {
  const root = process.cwd();

  it("aucune route lourde ne revalide au focus", () => {
    const routesLourdes = [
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
