import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildConflictMarkers,
  normalizeChoice,
  parseChoicesFile,
  validateChoices,
} from "@/scripts/update-opencode/conflicts.mjs";
import { mergeThreeWay } from "@/scripts/update-opencode/merge.mjs";
import {
  isSameImport,
  latestStable,
  parseRemoteTags,
  sortVersions,
} from "@/scripts/update-opencode/versions.mjs";
import { parseCliArgs, runUpstreamSync } from "@/scripts/update-opencode.mjs";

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

describe("scripts/update-opencode.mjs — non-régression upstream", {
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

  it("résout --target latest vers le dernier tag stable", async () => {
    const { upstream, appDir } = createSyntheticUpstreamFixture();
    const report = await runUpstreamSync({
      appDir,
      source: upstream,
      target: "latest",
      dryRun: true,
      interactive: false,
      skipChecks: true,
    });

    expect(report.ok).toBe(true);
    expect(report.to.tag).toBe("v2.5.2");
  });

  it("sans --target, choisit la dernière version stable en non interactif", async () => {
    const { upstream, appDir } = createSyntheticUpstreamFixture();
    const report = await runUpstreamSync({
      appDir,
      source: upstream,
      dryRun: true,
      interactive: false,
      skipChecks: true,
    });

    expect(report.ok).toBe(true);
    expect(report.to.tag).toBe("v2.5.2");
  });

  it("signale déjà à jour quand tag et commit correspondent à UPSTREAM.json", async () => {
    const { upstream, appDir } = createSyntheticUpstreamFixture();
    const v252 = git(["rev-parse", "v2.5.2"], upstream);
    fs.writeFileSync(
      path.join(appDir, "UPSTREAM.json"),
      JSON.stringify(
        { upstreamRepo: upstream, tag: "v2.5.2", commit: v252 },
        null,
        2
      ),
      "utf8"
    );

    const report = await runUpstreamSync({
      appDir,
      source: upstream,
      target: "latest",
      dryRun: true,
      interactive: false,
      skipChecks: true,
    });

    expect(report.upToDate).toBe(true);
    expect(report.to.tag).toBe("v2.5.2");
    expect(report.summary.conflictCount).toBe(0);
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

  it("signale proprement les conflits non résolubles et autorise l'écriture directe sur arbre sale", async () => {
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
        path.join(REPO_ROOT, "scripts/update-opencode.mjs"),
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

  it("applique un choix global --choose sans prompt", async () => {
    const { upstream, appDir } = createSyntheticUpstreamFixture();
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

    const report = await runUpstreamSync({
      appDir,
      source: upstream,
      target: "v2.5.3",
      dryRun: true,
      choose: "theirs",
    });

    expect(report.ok).toBe(true);
    expect(report.resolutions).toHaveLength(1);
    expect(report.resolutions[0]).toMatchObject({
      file: "packages/core/src/config.ts",
      choice: "theirs",
      source: "cli",
    });
  });

  function createDirtyCanaryFixture(
    initialFileContent: string,
    upstreamFileContent: string,
    dirtyFileContent: { initial: string; dirty: string }
  ) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mai-dirty-sync-"));
    cleanups.push(tmp);

    const upstream = path.join(tmp, "upstream");
    const repoRoot = path.join(tmp, "repo");
    const appDir = path.join(repoRoot, "apps", "code");
    fs.mkdirSync(path.join(upstream, "packages/core/src"), { recursive: true });
    fs.mkdirSync(path.join(appDir, "packages/core/src"), { recursive: true });

    git(["init"], upstream);
    fs.writeFileSync(
      path.join(upstream, "packages/core/src/config.ts"),
      initialFileContent,
      "utf8"
    );
    git(["add", "."], upstream);
    git(["commit", "-m", "v2.5.1"], upstream);
    git(["tag", "v2.5.1"], upstream);
    const v251Sha = git(["rev-parse", "HEAD"], upstream);

    fs.writeFileSync(
      path.join(upstream, "packages/core/src/config.ts"),
      upstreamFileContent,
      "utf8"
    );
    git(["add", "."], upstream);
    git(["commit", "-m", "v2.6.1"], upstream);
    git(["tag", "v2.6.1"], upstream);

    git(["init", "-b", "canary"], repoRoot);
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
      dirtyFileContent.initial,
      "utf8"
    );
    git(["add", "."], repoRoot);
    git(["commit", "-m", "init"], repoRoot);

    fs.writeFileSync(
      path.join(appDir, "packages/core/src/config.ts"),
      dirtyFileContent.dirty,
      "utf8"
    );

    return { upstream, appDir };
  }

  it("autorise par défaut l'écriture sur arbre sale avec sauvegarde locale", async () => {
    const { upstream, appDir } = createDirtyCanaryFixture(
      "export function getVersion() { return '2.5.1'; }\n\nexport const label = 'OpenCode';\n",
      "export function getVersion() { return '2.6.1'; }\n\nexport const label = 'OpenCode';\n",
      {
        initial:
          "export function getVersion() { return '2.5.1'; }\n\nexport const label = 'mAI Code';\n",
        dirty:
          "export function getVersion() { return '2.5.1'; }\n\nexport const label = 'Dirty Local Override';\n",
      }
    );

    const parsed = parseCliArgs([
      "--target",
      "v2.6.1",
      "--no-branch",
      "--skip-checks",
    ]);
    expect(parsed.allowDirty).toBe(true);
    expect(parsed.noBranch).toBe(true);
    expect(parsed.checks).toBe(false);

    const report = await runUpstreamSync({
      appDir,
      source: upstream,
      target: "v2.6.1",
      dryRun: false,
      noBranch: true,
      interactive: false,
    });

    expect(report.ok).toBe(true);
    expect(report.backupPatch).not.toBe("");
    cleanups.push(path.dirname(report.backupPatch));
    const merged = fs.readFileSync(
      path.join(appDir, "packages/core/src/config.ts"),
      "utf8"
    );
    expect(merged).toContain("2.6.1");
    expect(merged).toContain("Dirty Local Override");
  });

  it("refuse toujours un arbre sale avec --require-clean", async () => {
    const { upstream, appDir } = createDirtyCanaryFixture("v1\n", "v2\n", {
      initial: "v1\n",
      dirty: "dirty\n",
    });

    await expect(
      runUpstreamSync({
        appDir,
        source: upstream,
        target: "v2.6.1",
        allowDirty: false,
        dryRun: false,
        interactive: false,
      })
    ).rejects.toThrow("non propre");
  });
});

describe("scripts/update-opencode/versions.mjs — versions stables", () => {
  it("filtre vscode et préversions, puis trie numériquement", () => {
    const entries = parseRemoteTags(
      [
        "aaa\trefs/tags/v2.5.0",
        "bbb\trefs/tags/v2.5.1",
        "ccc\trefs/tags/v2.10.0",
        "ddd\trefs/tags/v2.6.0-beta.1",
        "eee\trefs/tags/vscode-v1.0.0",
        "fff\trefs/tags/v2.5.1^{}",
      ].join("\n")
    );

    expect(sortVersions(entries).map((entry) => entry.tag)).toEqual([
      "v2.10.0",
      "v2.5.1",
      "v2.5.0",
    ]);
    expect(latestStable(entries)?.tag).toBe("v2.10.0");
  });

  it("compare tag et commit pour détecter un import identique", () => {
    expect(
      isSameImport(
        { tag: "v2.5.1", commit: "ABC" },
        { tag: "v2.5.1", commit: "abc" }
      )
    ).toBe(true);
    expect(
      isSameImport(
        { tag: "v2.5.1", commit: "def" },
        { tag: "v2.5.1", commit: "abc" }
      )
    ).toBe(false);
    expect(
      isSameImport(
        { tag: "v2.5.2", commit: "abc" },
        { tag: "v2.5.1", commit: "abc" }
      )
    ).toBe(false);
  });
});

describe("scripts/update-opencode/conflicts.mjs — choix purs", () => {
  it("accepte les alias français et les raccourcis du prompt", () => {
    expect(normalizeChoice("moi")).toBe("ours");
    expect(normalizeChoice("eux")).toBe("theirs");
    expect(normalizeChoice("les deux")).toBe("both");
    expect(normalizeChoice("o")).toBe("ours");
    expect(normalizeChoice("e")).toBe("theirs");
    expect(normalizeChoice("b")).toBe("both");
    expect(normalizeChoice("inconnu")).toBeNull();
  });

  it("écrit les deux versions avec marqueurs", () => {
    const content = buildConflictMarkers({
      file: "src/a.ts",
      oursBuf: Buffer.from("const a = 1;\n"),
      theirsBuf: Buffer.from("const a = 2;\n"),
      targetLabel: "v2.5.2",
    }).toString("utf8");

    expect(content).toContain("<<<<<<< moi (mAI) — src/a.ts");
    expect(content).toContain("const a = 1;");
    expect(content).toContain("=======");
    expect(content).toContain("const a = 2;");
    expect(content).toContain(">>>>>>> eux (upstream v2.5.2)");
  });

  it("préserve les espaces de fin et la dernière ligne de chaque version", () => {
    const content = buildConflictMarkers({
      file: "src/a.ts",
      oursBuf: Buffer.from("const a = 1;  \n"),
      theirsBuf: Buffer.from("const a = 2;\t\n"),
      targetLabel: "v2.5.2",
    }).toString("utf8");

    expect(content).toContain("const a = 1;  \n=======");
    expect(content).toContain("const a = 2;\t\n>>>>>>>");
    expect(content.endsWith(">>>>>>> eux (upstream v2.5.2)\n")).toBe(true);
  });

  it("lit et valide un fichier --choices", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-choices-test-"));
    try {
      const file = path.join(dir, "choices.json");
      fs.writeFileSync(
        file,
        JSON.stringify({ "src/a.ts": "moi", "src/b.ts": "eux" }),
        "utf8"
      );
      const choices = parseChoicesFile(file);
      expect(choices.get("src/a.ts")).toBe("ours");
      expect(choices.get("src/b.ts")).toBe("theirs");
      expect(() =>
        validateChoices(choices, [{ file: "src/a.ts" }] as never)
      ).toThrow("src/b.ts");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("scripts/update-opencode/merge.mjs — classifications", () => {
  it("rend visibles modification/suppression et suppression/modification", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-merge-test-"));
    const base = path.join(dir, "base");
    const ours = path.join(dir, "ours");
    const theirs = path.join(dir, "theirs");
    const stage = path.join(dir, "stage");
    try {
      for (const d of [base, ours, theirs]) {
        fs.mkdirSync(d, { recursive: true });
      }
      fs.writeFileSync(path.join(base, "mod.ts"), "v1\n", "utf8");
      fs.writeFileSync(path.join(ours, "mod.ts"), "v2 mAI\n", "utf8");
      fs.writeFileSync(path.join(base, "del.ts"), "v1\n", "utf8");
      fs.writeFileSync(path.join(theirs, "del.ts"), "v2 upstream\n", "utf8");

      const result = mergeThreeWay({
        baseDir: base,
        oursDir: ours,
        theirsDir: theirs,
        stageOutDir: stage,
        targetLabel: "v2.5.2",
      });

      expect(result.conflicts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            file: "mod.ts",
            kind: "modify-delete",
            canTakeBoth: false,
          }),
          expect.objectContaining({
            file: "del.ts",
            kind: "delete-modify",
            canTakeBoth: false,
          }),
        ])
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("préserve intact les préfixes configurés dans preservePrefixes", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-preserve-test-"));
    const base = path.join(dir, "base");
    const ours = path.join(dir, "ours");
    const theirs = path.join(dir, "theirs");
    const stage = path.join(dir, "stage");
    try {
      for (const d of [base, ours, theirs]) {
        fs.mkdirSync(path.join(d, "packages/desktop"), { recursive: true });
      }
      fs.writeFileSync(
        path.join(base, "packages/desktop/old.ts"),
        "v1\n",
        "utf8"
      );
      fs.writeFileSync(
        path.join(ours, "packages/desktop/old.ts"),
        "electron\n",
        "utf8"
      );
      fs.writeFileSync(
        path.join(theirs, "packages/desktop/Cargo.toml"),
        "[package]\n",
        "utf8"
      );

      const result = mergeThreeWay({
        baseDir: base,
        oursDir: ours,
        theirsDir: theirs,
        stageOutDir: stage,
        targetLabel: "v2.6.1",
        preservePrefixes: ["packages/desktop/"],
      });

      expect(result.conflicts).toEqual([]);
      expect(result.added).toEqual([]);
      expect(result.deleted).toEqual([]);
      expect(fs.existsSync(path.join(stage, "packages/desktop/old.ts"))).toBe(
        true
      );
      expect(
        fs.existsSync(path.join(stage, "packages/desktop/Cargo.toml"))
      ).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
