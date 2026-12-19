import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveExpectedBunVersionRange } from "../../apps/code/packages/script/src/bun-version";

// `.nvmrc` est la source unique de la version Node.js : pnpm, `engines` et
// GitHub Actions doivent s'y aligner, sinon local et CI divergent sans bruit.
const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");
const pinned = read(".nvmrc").trim();

describe("version Node.js épinglée", () => {
  it(".nvmrc contient une version exacte", () => {
    expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("pnpm exécute les scripts avec la même version", () => {
    expect(read("pnpm-workspace.yaml")).toMatch(
      new RegExp(`^useNodeVersion: ${pinned.replaceAll(".", "\\.")}$`, "m")
    );
  });

  it("engines accepte la version épinglée sur la même majeure", () => {
    const pkg = JSON.parse(read("package.json")) as {
      engines?: { node?: string };
    };
    expect(pkg.engines?.node).toBe(`^${pinned}`);
  });

  it("chaque app déclare pnpm (même version) et Node.js 24+", () => {
    const rootPkg = JSON.parse(read("package.json")) as {
      packageManager?: string;
    };
    for (const app of readdirSync(join(root, "apps"))) {
      if (app === "cli") {
        continue;
      }
      const path = join("apps", app, "package.json");
      if (!existsSync(join(root, path))) {
        continue;
      }
      const pkg = JSON.parse(read(path)) as {
        packageManager?: string;
        engines?: { node?: string };
      };
      // Chaque application et le fork apps/code utilisent le même pnpm@10.32.1.
      expect(pkg.packageManager, path).toBe(rootPkg.packageManager);
      expect(pkg.engines?.node, path).toMatch(/^(>=|\^)24\b/);
    }
  });

  it("aucun lockfile npm, Yarn ou Bun ne concurrence pnpm", () => {
    const forbidden = [
      "package-lock.json",
      "yarn.lock",
      "bun.lock",
      "bun.lockb",
    ];
    for (const dir of [".", "packages", "apps"]) {
      const targets =
        dir === "."
          ? ["."]
          : readdirSync(join(root, dir)).map((name) => join(dir, name));
      for (const target of targets) {
        for (const file of forbidden) {
          expect(existsSync(join(root, target, file)), join(target, file)).toBe(
            false
          );
        }
        if (target !== ".") {
          expect(
            existsSync(join(root, target, "pnpm-lock.yaml")),
            join(target, "pnpm-lock.yaml")
          ).toBe(false);
        }
      }
    }
  });

  it("les workflows lisent .nvmrc au lieu d'une version en dur", () => {
    const dir = ".github/workflows";
    for (const file of readdirSync(join(root, dir))) {
      if (!file.endsWith(".yml")) {
        continue;
      }
      const hardcoded = read(join(dir, file))
        .split("\n")
        .filter((line) => /^\s+node-version:\s*(?:22|24)\b/.test(line));
      expect(hardcoded, file).toEqual([]);
    }
  });

  it("apps/code résout la plage Bun depuis engines.bun malgré packageManager pnpm", () => {
    const codePkg = JSON.parse(read("apps/code/package.json")) as {
      packageManager?: string;
      engines?: { bun?: string };
    };
    expect(codePkg.packageManager).toMatch(/^pnpm@/);
    expect(codePkg.engines?.bun).toBeDefined();
    expect(resolveExpectedBunVersionRange(codePkg)).toBe("^1.4.4");
  });
});
