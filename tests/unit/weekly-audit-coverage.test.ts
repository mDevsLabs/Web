import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * M-50 — l'audit hebdomadaire ne regardait que le lockfile racine.
 *
 * Chaque sous-application porte son propre `pnpm-lock.yaml` : une
 * vulnérabilité haute dans `apps/site` ou `apps/vibe` n'apparaissait dans aucun
 * rapport. Le workflow délègue la découverte à `scripts/audit-sub-apps.mjs`,
 * ce test vérifie que la liste est complète et que le workflow l'appelle.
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

  it("couvre toutes les sous-applications à lockfile séparé", () => {
    expect(apps.length).toBeGreaterThan(0);

    const dryRun = spawnSync(
      process.execPath,
      ["scripts/audit-sub-apps.mjs", "--dry-run"],
      { cwd: ROOT, encoding: "utf8" }
    );
    expect(dryRun.status).toBe(0);
    for (const app of apps) {
      expect(dryRun.stdout, `${app} absent du dry-run`).toContain(app);
    }
  });

  it("le workflow lance l'audit racine ET les sous-applications", () => {
    const workflow = readFileSync(
      path.join(ROOT, ".github", "workflows", "weekly-audit.yml"),
      "utf8"
    );
    expect(workflow).toContain("pnpm audit --audit-level=high");
    expect(workflow).toContain("node scripts/audit-sub-apps.mjs");
    // Le dry-run rend la couverture visible dans le journal du job.
    expect(workflow).toContain("--dry-run");
  });
});
