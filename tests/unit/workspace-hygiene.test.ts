import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Gardes d'hygiène du workspace pnpm (CFG-08, CFG-13) :
 * - aucun patch orphelin dans `apps/code/patches/` ;
 * - aucune entrée `catalog:` inutilisée dans `pnpm-workspace.yaml` ;
 * - aucun doublon `overrides` / `trustedDependencies` en parallèle de `pnpm.*`.
 */
const ROOT = process.cwd();

function collectPackageJsonPaths(): string[] {
  const paths = ["package.json"];
  for (const dir of ["packages", "apps", "apps/code/packages"]) {
    const abs = join(ROOT, dir);
    if (!existsSync(abs)) {
      continue;
    }
    for (const entry of readdirSync(abs)) {
      const candidate = join(dir, entry, "package.json");
      if (existsSync(join(ROOT, candidate))) {
        paths.push(candidate);
      }
    }
  }
  return paths;
}

function parseCatalogEntries(): string[] {
  const lines = readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8").split(
    "\n"
  );
  const entries: string[] = [];
  let inCatalog = false;
  for (const line of lines) {
    if (line.startsWith("catalog:")) {
      inCatalog = true;
      continue;
    }
    if (!inCatalog) {
      continue;
    }
    if (line.trim() === "" || line.trim().startsWith("#")) {
      continue;
    }
    if (!line.startsWith("  ")) {
      break;
    }
    const match = /^\s+"?([^":]+)"?:\s+/.exec(line);
    if (match) {
      entries.push(match[1].trim());
    }
  }
  return entries;
}

describe("Hygiène du workspace pnpm", () => {
  const rootPkg = JSON.parse(
    readFileSync(join(ROOT, "package.json"), "utf8")
  ) as {
    overrides?: Record<string, string>;
    trustedDependencies?: string[];
    pnpm?: {
      overrides?: Record<string, string>;
      patchedDependencies?: Record<string, string>;
    };
  };

  it("n'a aucun doublon top-level overrides ou trustedDependencies", () => {
    expect(rootPkg.overrides).toBeUndefined();
    expect(rootPkg.trustedDependencies).toBeUndefined();
  });

  it("n'a aucun patch orphelin dans apps/code/patches/", () => {
    const patchDir = join(ROOT, "apps/code/patches");
    if (!existsSync(patchDir)) {
      return;
    }
    const files = readdirSync(patchDir)
      .filter((name) => statSync(join(patchDir, name)).isFile())
      .sort();
    const referenced = new Set(
      Object.values(rootPkg.pnpm?.patchedDependencies ?? {}).map((value) =>
        basename(value)
      )
    );
    const orphans = files.filter((file) => !referenced.has(file));
    expect(orphans).toEqual([]);
  });

  it("n'a aucune entrée catalog: inutilisée dans pnpm-workspace.yaml", () => {
    const used = new Set<string>();
    for (const [dep, spec] of Object.entries(rootPkg.pnpm?.overrides ?? {})) {
      if (spec.startsWith("catalog:")) {
        used.add(dep);
      }
    }
    for (const pkgPath of collectPackageJsonPaths()) {
      const pkg = JSON.parse(
        readFileSync(join(ROOT, pkgPath), "utf8")
      ) as Record<string, Record<string, string> | undefined>;
      for (const section of [
        "dependencies",
        "devDependencies",
        "peerDependencies",
        "optionalDependencies",
      ]) {
        for (const [dep, spec] of Object.entries(pkg[section] ?? {})) {
          if (typeof spec === "string" && spec.startsWith("catalog:")) {
            used.add(dep);
          }
        }
      }
    }
    const unused = parseCatalogEntries().filter((name) => !used.has(name));
    expect(unused).toEqual([]);
  });
});
