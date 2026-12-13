import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Audit hebdomadaire unifié : toutes les applications sont désormais membres
 * du workspace pnpm racine (`pnpm-lock.yaml`). Aucun lockfile isolé ne doit
 * subsister dans `apps/*`.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const APPS = path.join(ROOT, "apps");

function appsAvecLockfile(): string[] {
  return readdirSync(APPS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `apps/${entry.name}`)
    .filter((dir) => existsSync(path.join(ROOT, dir, "pnpm-lock.yaml")))
    .sort();
}

describe("Audit hebdomadaire des sous-applications", () => {
  const apps = appsAvecLockfile();

  it("ne conserve aucun pnpm-lock.yaml séparé dans apps/*", () => {
    expect(apps).toEqual([]);

    const dryRun = spawnSync(
      process.execPath,
      ["scripts/audit-sub-apps.mjs", "--dry-run"],
      { cwd: ROOT, encoding: "utf8" }
    );
    expect(dryRun.status).toBe(0);
    expect(dryRun.stdout).toContain("pnpm-lock.yaml racine");
  });

  it("le workflow lance l'audit racine sur le workspace unifié", () => {
    const workflow = readFileSync(
      path.join(ROOT, ".github", "workflows", "weekly-audit.yml"),
      "utf8"
    );
    expect(workflow).toContain("pnpm audit --audit-level=high");
    expect(workflow).toContain("node scripts/audit-sub-apps.mjs");
    expect(workflow).toContain("--dry-run");
  });
});
