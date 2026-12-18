import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Garde-fou C-M1 : le proxy ne peut pas être la seule barrière d'un chemin
// privé. Ce test échoue si une route API du groupe `(chat)` n'appelle AUCUNE
// primitive d'authentification connue. Il ne remplace pas la vérification de
// signature du proxy ; il empêche qu'une route ajoutée plus tard s'appuie
// implicitement sur le matcher.

const API_ROOT = join(process.cwd(), "app", "(chat)", "api");

// Routes publiques par conception (cron avec secret propre, relais vitrine,
// auth, rapports CSP). Toute autre route doit porter une authentification.
const PUBLIC_PREFIXES = [
  "app/(chat)/api/auth/",
  "app/(chat)/api/cron/",
  "app/(chat)/api/security/",
  // Vitrine publique : ses lectures ne portent aucune donnée de compte.
  "app/(chat)/api/site/",
  // Catalogue public de modèles, protégé par le proxy et par un contrat
  // minimisé (tests/unit/models-public-contract.test.ts).
  "app/(chat)/api/models/",
  // Partage public de skills/notifications : jeton signé dans l'URL.
  "app/(chat)/api/skills/share/",
];

const PUBLIC_PATHS = new Set([
  "app/(chat)/api/notifications/digest/unsubscribe/route.ts",
  // Catalogue de gabarits d'agents : lecture seule, aucune donnée de compte.
  "app/(chat)/api/agents/templates/route.ts",
]);

// Primitives d'authentification du dépôt. En ajouter une ici est un acte
// explicite : une route qui n'appelle aucune de ces fonctions échoue.
const AUTH_PATTERN =
  /\brequireUser\s*\(|\brequireSensitiveUser\s*\(|\brequireAuthenticatedTier\s*\(|\brequirePaidPlan\s*\(|\brequireMayAccess\s*\(|\brequirePageSession\s*\(|\bgetMaiUserStrict\s*\(|\bgetMaiUser\s*\(|\bgetSession\s*\(|\bresolveSessionIdentity\s*\(|\bauth\s*\(\s*\)|\bbuildChatContext\s*\(|\bmintLocalVibeToken\s*\(|\bverifyCronSecret\s*\(|\bverifyApiKey\s*\(|\bCRON_SECRET\b/;

function collectRouteFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      files.push(...collectRouteFiles(path));
    } else if (entry === "route.ts") {
      files.push(path);
    }
  }
  return files;
}

describe("garde-fou d'authentification des routes API privées", () => {
  it("aucune route privée ne s'appuie uniquement sur le proxy", () => {
    const offenders = collectRouteFiles(API_ROOT)
      .map((path) => relative(process.cwd(), path).split("\\").join("/"))
      .filter(
        (path) => !PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix))
      )
      .filter((path) => !PUBLIC_PATHS.has(path))
      .filter((path) => !AUTH_PATTERN.test(readFileSync(path, "utf8")));

    expect(offenders).toEqual([]);
  });
});
