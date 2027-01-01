import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * R-08d — Garde-fou CI anti-régression :
 * 1. Aucun route handler `app/** /route.ts` ne doit lire `.tier` depuis la
 *    session JWT (`session.user.tier`, `auth.user.tier`, `user.tier`,
 *    `maiUser.tier`) hors liste blanche explicitement justifiée.
 * 2. Aucun module applicatif (`app/` ou `lib/`) hors `lib/auth/server/plans.ts`
 *    ne doit écrire directement `UPDATE users SET ... tier`.
 */

const ALLOWED_SESSION_TIER_ROUTES: Readonly<Record<string, string>> = {
  // `authenticateChatRequest()` écrase déjà `auth.maiUser.tier` et
  // `ctx.maiUser.tier` avec le forfait autoritatif lu en base (`lib/chat/auth.ts`).
  "app/(chat)/api/chat/route.ts":
    "authoritative_overwritten_by_authenticateChatRequest",
  // Transmet `session.user.tier` uniquement en argument d'entrée à
  // `resolveEffectiveUserTier(...)` (utilisé seulement dans l'exception
  // documentée « ligne users absente »).
  "app/(chat)/api/files/upload/route.ts":
    "passed_only_to_resolveEffectiveUserTier",
  // Route pure d'affichage appelée à chaque hydratation de `/site` : reste sur
  // le fast-path session pour éviter de réveiller Neon inutilement (aucune
  // décision de quota ni de paywall).
  "app/(chat)/api/site/v1/auth/me/route.ts": "display_only_fast_path",
};

const SESSION_TIER_RE = /\b(session\.user|auth\.user|maiUser|user)\??\.tier\b/;
const DIRECT_TIER_SQL_RE =
  /UPDATE\s+users\s+[\s\S]{0,120}\bSET\b[\s\S]{0,120}\btier\s*=/i;

function listFiles(
  rootDir: string,
  predicate: (name: string) => boolean
): string[] {
  const results: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === ".next") continue;
      const fullPath = path.join(dir, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        walk(fullPath);
      } else if (predicate(entry)) {
        results.push(fullPath);
      }
    }
  };
  walk(rootDir);
  return results.sort();
}

export function findSessionTierReads(source: string): Array<{
  line: number;
  snippet: string;
}> {
  const hits: Array<{ line: number; snippet: string }> = [];
  const lines = source.split("\n");
  let inBlockComment = false;

  for (let i = 0; i < lines.length; i += 1) {
    let line = lines[i];
    if (inBlockComment) {
      const endIdx = line.indexOf("*/");
      if (endIdx === -1) continue;
      line = line.slice(endIdx + 2);
      inBlockComment = false;
    }
    const blockStart = line.indexOf("/*");
    if (blockStart !== -1) {
      const blockEnd = line.indexOf("*/", blockStart + 2);
      if (blockEnd === -1) {
        line = line.slice(0, blockStart);
        inBlockComment = true;
      } else {
        line = line.slice(0, blockStart) + line.slice(blockEnd + 2);
      }
    }
    const lineComment = line.indexOf("//");
    if (lineComment !== -1) {
      line = line.slice(0, lineComment);
    }

    if (SESSION_TIER_RE.test(line)) {
      hits.push({ line: i + 1, snippet: line.trim() });
    }
  }
  return hits;
}

describe("R-08d — Garde-fou CI : forfait autoritatif partout dans app/**/route.ts", () => {
  it("détecte immédiatement un nouvel usage décisionnel de session.user.tier", () => {
    const sample = [
      "export async function POST() {",
      "  const limit = getLimit(session.user.tier);",
      "  return Response.json({ limit });",
      "}",
    ].join("\n");
    const hits = findSessionTierReads(sample);
    expect(hits).toHaveLength(1);
    expect(hits[0].line).toBe(2);
  });

  it("n'autorise aucune lecture de .tier de session hors liste blanche commentée", () => {
    const appDir = path.join(process.cwd(), "app");
    const routeFiles = listFiles(appDir, (name) => name === "route.ts");
    expect(routeFiles.length).toBeGreaterThan(200);

    const violations: string[] = [];
    for (const absPath of routeFiles) {
      const relPath = path.relative(process.cwd(), absPath).replace(/\\/g, "/");
      if (relPath in ALLOWED_SESSION_TIER_ROUTES) {
        if (relPath === "app/(chat)/api/files/upload/route.ts") {
          // Vérifie que l'unique occurrence est bien passée à resolveEffectiveUserTier.
          const source = readFileSync(absPath, "utf8");
          expect(source).toContain("resolveEffectiveUserTier");
          expect(findSessionTierReads(source)).toHaveLength(1);
        }
        continue;
      }
      const source = readFileSync(absPath, "utf8");
      for (const hit of findSessionTierReads(source)) {
        violations.push(`${relPath}:${hit.line} -> ${hit.snippet}`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("R-08c : interdit toute écriture SQL directe de users.tier hors lib/auth/server/plans.ts dans app/ et lib/", () => {
    const dirs = [
      path.join(process.cwd(), "app"),
      path.join(process.cwd(), "lib"),
    ];
    const violations: string[] = [];

    for (const dir of dirs) {
      const files = listFiles(
        dir,
        (name) => name.endsWith(".ts") || name.endsWith(".tsx")
      );
      for (const absPath of files) {
        const relPath = path
          .relative(process.cwd(), absPath)
          .replace(/\\/g, "/");
        if (relPath === "lib/auth/server/plans.ts") {
          continue;
        }
        const source = readFileSync(absPath, "utf8");
        if (DIRECT_TIER_SQL_RE.test(source)) {
          violations.push(relPath);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
