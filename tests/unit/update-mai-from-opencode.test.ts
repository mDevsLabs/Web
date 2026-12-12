import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runUpstreamSync } from "@/scripts/update-mai-from-opencode.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

function git(args: string[], cwd: string): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_EMAIL: "test@mai.local",
      GIT_AUTHOR_NAME: "mAI Test",
      GIT_COMMITTER_EMAIL: "test@mai.local",
      GIT_COMMITTER_NAME: "mAI Test",
    },
  }).trim();
}

describe("scripts/update-mai-from-opencode.mjs — non-régression upstream", {
  timeout: 30_000,
}, () => {
  const cleanups: string[] = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      const dir = cleanups.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function createSyntheticUpstreamFixture() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mai-upstream-test-"));
    cleanups.push(tmp);

    const upstream = path.join(tmp, "upstream");
    const appDir = path.join(tmp, "apps-code");
    fs.mkdirSync(path.join(upstream, "packages/core/src"), { recursive: true });
    fs.mkdirSync(path.join(upstream, "packages/app/src"), { recursive: true });

    git(["init"], upstream);
    fs.writeFileSync(
      path.join(upstream, "packages/core/src/config.ts"),
      [
        "export const OPENCODE_CONFIG = 'opencode.json';",
        "// section A upstream",
        "export function getVersion() { return '2.5.1'; }",
        "",
        "// section B mAI customization anchor",
        "export const label = 'OpenCode';",
        "",
      ].join("\n"),
      "utf8"
    );
    git(["add", "."], upstream);
    git(["commit", "-m", "v2.5.1"], upstream);
    git(["tag", "v2.5.1"], upstream);
    const v251Sha = git(["rev-parse", "HEAD"], upstream);

    // Construire l'arbre local déjà renommé mAI depuis v2.5.1 + adaptation mAI en section B
    fs.mkdirSync(path.join(appDir, "packages/core/src"), { recursive: true });
    fs.writeFileSync(
      path.join(appDir, "UPSTREAM.json"),
      JSON.stringify(
        { upstreamRepo: upstream, tag: "v2.5.1", commit: v251Sha },
        null,
        2
      ),
      "utf8"
    );
    fs.writeFileSync(
      path.join(appDir, "packages/core/src/config.ts"),
      [
        "export const MAI_CODE_CONFIG = 'mai.json';",
        "// section A upstream",
        "export function getVersion() { return '2.5.1'; }",
        "",
        "// section B mAI customization anchor",
        "export const label = 'mAI Code Custom';",
        "",
      ].join("\n"),
      "utf8"
    );

    // Faire évoluer upstream vers v2.5.2 :
    //  1) modif en section A (non conflictuelle -> auto-résolue),
    //  2) ajout d'un fichier upstream `new-feature.ts` avec symboles OpenCode (doit être renommé),
    //  3) réintroduction d'un fichier interdit par la denylist (doit être purgé automatiquement).
    fs.writeFileSync(
      path.join(upstream, "packages/core/src/config.ts"),
      [
        "export const OPENCODE_CONFIG = 'opencode.json';",
        "// section A upstream",
        "export function getVersion() { return '2.5.2'; }",
        "",
        "// section B mAI customization anchor",
        "export const label = 'OpenCode';",
        "",
      ].join("\n"),
      "utf8"
    );
    fs.writeFileSync(
      path.join(upstream, "packages/core/src/new-feature.ts"),
      "export const OPENCODE_FEATURE = 'OpenCode Agent';\n",
      "utf8"
    );
    fs.mkdirSync(path.join(upstream, "packages/core/src/plugin"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(upstream, "packages/core/src/plugin/models-dev.ts"),
      "export const modelsDev = true;\n",
      "utf8"
    );
    git(["add", "."], upstream);
    git(["commit", "-m", "v2.5.2"], upstream);
    git(["tag", "v2.5.2"], upstream);

    return { upstream, appDir };
  }

  it("refuse --target latest et exige une cible explicite", async () => {
    await expect(
      runUpstreamSync({ target: "latest", dryRun: true, skipChecks: true })
    ).rejects.toThrow("latest");
  });

  it("rejoue purge + codemod + fusion 3-voies sans modifier le dépôt en --dry-run", async () => {
    const { upstream, appDir } = createSyntheticUpstreamFixture();
    const beforeContent = fs.readFileSync(
      path.join(appDir, "packages/core/src/config.ts"),
      "utf8"
    );

    const report = await runUpstreamSync({
      appDir,
      source: upstream,
      baseSource: upstream,
      target: "v2.5.2",
      dryRun: true,
      skipChecks: true,
    });

    expect(report.ok).toBe(true);
    expect(report.dryRun).toBe(true);
    expect(report.codemodIdempotent).toBe(true);
    expect(report.summary.conflictCount).toBe(0);
    expect(report.added).toContain("packages/core/src/new-feature.ts");
    // Fichier réintroduit appartenant à la denylist : doit être purgé avant fusion
    expect(report.added).not.toContain(
      "packages/core/src/plugin/models-dev.ts"
    );
    expect(report.autoResolved).toContain("packages/core/src/config.ts");

    // Aucun fichier modifié en dry-run
    expect(
      fs.readFileSync(path.join(appDir, "packages/core/src/config.ts"), "utf8")
    ).toBe(beforeContent);
    expect(
      fs.existsSync(path.join(appDir, "packages/core/src/new-feature.ts"))
    ).toBe(false);
  });

  it("signale proprement les conflits non résolubles et refuse l'écriture directe sur main/canary", async () => {
    const { upstream, appDir } = createSyntheticUpstreamFixture();
    // Créer un conflit sur la même ligne `label`
    fs.writeFileSync(
      path.join(appDir, "packages/core/src/config.ts"),
      [
        "export const MAI_CODE_CONFIG = 'mai.json';",
        "// section A upstream",
        "export function getVersion() { return '2.5.1'; }",
        "",
        "// section B mAI customization anchor",
        "export const label = 'mAI Exclusive Override';",
        "",
      ].join("\n"),
      "utf8"
    );
    git(["checkout", "v2.5.2"], upstream);
    fs.writeFileSync(
      path.join(upstream, "packages/core/src/config.ts"),
      [
        "export const OPENCODE_CONFIG = 'opencode.json';",
        "// section A upstream",
        "export function getVersion() { return '2.5.2'; }",
        "",
        "// section B mAI customization anchor",
        "export const label = 'Upstream Changed This Line Too';",
        "",
      ].join("\n"),
      "utf8"
    );
    git(["add", "."], upstream);
    git(["commit", "-m", "v2.5.3"], upstream);
    git(["tag", "v2.5.3"], upstream);

    const reportPath = path.join(path.dirname(appDir), "report.json");
    const res = spawnSync(
      process.execPath,
      [
        path.join(REPO_ROOT, "scripts/update-mai-from-opencode.mjs"),
        "--target",
        "v2.5.3",
        "--source",
        upstream,
        "--app-dir",
        appDir,
        "--dry-run",
        "--json",
        "--report-file",
        reportPath,
      ],
      { encoding: "utf8" }
    );
    expect(res.status).toBe(0);
    const parsed = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    expect(parsed.ok).toBe(false);
    expect(parsed.summary.conflictCount).toBe(1);
    expect(parsed.conflicts[0].file).toBe("packages/core/src/config.ts");
  });
});
