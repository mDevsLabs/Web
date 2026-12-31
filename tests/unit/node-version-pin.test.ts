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

  it("engines accepte la version épinglée (^ ou >=)", () => {
    const pkg = JSON.parse(read("package.json")) as {
      engines?: { node?: string };
    };
    expect(pkg.engines?.node).toMatch(
      new RegExp(`^(>=|\\^)${pinned.replaceAll(".", "\\.")}$`)
    );
  });

  it("chaque app déclare pnpm (même version) et Node.js 24+", () => {
    const rootPkg = JSON.parse(read("package.json")) as {
      packageManager?: string;
    };
    for (const app of readdirSync(join(root, "apps"))) {
      const path = join("apps", app, "package.json");
      if (!existsSync(join(root, path))) {
        continue;
      }
      const pkg = JSON.parse(read(path)) as {
        packageManager?: string;
        engines?: { node?: string };
      };
      // Chaque application et le fork apps/code utilisent le même pnpm (champ packageManager racine).
      expect(pkg.packageManager, path).toBe(rootPkg.packageManager);
      expect(pkg.engines?.node, path).toMatch(/^(>=|\^)24\b/);
    }
  });

  it("le README mentionne le bon packageManager s'il cite un numéro de version", () => {
    const rootPkg = JSON.parse(read("package.json")) as {
      packageManager?: string;
    };
    const matches = read("README.md").match(/pnpm@\d+\.\d+\.\d+/g) ?? [];
    for (const match of matches) {
      expect(match, "README.md").toBe(rootPkg.packageManager);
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
    const hardcodedNodeVersionRe = /^\s+node-version:\s*["']?[\dv.x]+["']?/i;
    // Vérifie aussi la détection sur une ligne entre guillemets (ex. CFG-01).
    expect(hardcodedNodeVersionRe.test('          node-version: "24"')).toBe(
      true
    );
    expect(hardcodedNodeVersionRe.test("          node-version: '20'")).toBe(
      true
    );
    expect(hardcodedNodeVersionRe.test("          node-version: 22")).toBe(
      true
    );
    const yamlFiles: string[] = [];
    for (const file of readdirSync(join(root, ".github/workflows"))) {
      if (file.endsWith(".yml")) {
        yamlFiles.push(join(".github/workflows", file));
      }
    }
    const actionsDir = join(root, ".github/actions");
    if (existsSync(actionsDir)) {
      for (const action of readdirSync(actionsDir)) {
        const candidate = join(".github/actions", action, "action.yml");
        if (existsSync(join(root, candidate))) {
          yamlFiles.push(candidate);
        }
      }
    }
    for (const file of yamlFiles) {
      const content = read(file);
      const lines = content.split("\n");
      const hardcoded = lines.filter((line) =>
        hardcodedNodeVersionRe.test(line)
      );
      expect(hardcoded, file).toEqual([]);
      // Chaque action `actions/setup-node` doit pointer sur `node-version-file: .nvmrc`.
      for (let i = 0; i < lines.length; i += 1) {
        if (/uses:\s*actions\/setup-node@/.test(lines[i])) {
          const block = lines.slice(i, i + 8).join("\n");
          expect(block, `${file}:${i + 1}`).toMatch(
            /node-version-file:\s*\.nvmrc/
          );
        }
      }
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
