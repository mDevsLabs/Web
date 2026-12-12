import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * F-49 — `NEXT_PUBLIC_GITHUB_TOKEN` était lu dans trois composants du Site.
 *
 * Une variable `NEXT_PUBLIC_*` n'est pas un secret : elle est INLINÉE dans le
 * bundle JavaScript. La lire côté client ne « protège » rien, elle publie la
 * valeur. Le dépôt a acté « plus de token GitHub global » ; ce test empêche la
 * variable de revenir, sous quelque nom que ce soit.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const DIRS = [
  "app",
  "components",
  "hooks",
  "lib",
  "scripts",
  "apps/site/components",
  "apps/site/lib",
] as const;

function walk(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (statSync(full).isDirectory()) {
      files.push(...walk(full));
    } else {
      files.push(full);
    }
  }
  return files;
}

const FILES = DIRS.flatMap((dir) => walk(path.join(ROOT, dir))).filter((file) =>
  /\.(?:tsx?|mjs)$/.test(file)
);

/** Les commentaires peuvent CITER la variable pour expliquer son retrait. */
function executableLines(source: string): string {
  return source
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      return !(
        trimmed.startsWith("//") ||
        trimmed.startsWith("*") ||
        trimmed.startsWith("/*")
      );
    })
    .join("\n");
}

describe("Aucun jeton public dans le code exécutable", () => {
  it("a scanné les dossiers attendus", () => {
    expect(FILES.length).toBeGreaterThan(100);
  });

  it("n'expose aucune variable NEXT_PUBLIC_*TOKEN/SECRET", () => {
    const fautifs = FILES.filter((file) =>
      /NEXT_PUBLIC_[A-Z0-9_]*(?:TOKEN|SECRET)/.test(
        executableLines(readFileSync(file, "utf8"))
      )
    ).map((file) => path.relative(ROOT, file).split(path.sep).join("/"));

    expect(fautifs).toEqual([]);
  });

  it("les widgets GitHub du Site n'envoient plus d'Authorization", () => {
    for (const nom of [
      "github-activity.tsx",
      "github-release.tsx",
      "github-repo-stats.tsx",
    ]) {
      const source = readFileSync(
        path.join(ROOT, "apps/site/components", nom),
        "utf8"
      );
      expect(source, nom).not.toContain("NEXT_PUBLIC_GITHUB_TOKEN");
      expect(source, nom).not.toContain("Authorization");
    }
  });
});
