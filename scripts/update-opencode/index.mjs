/**
 * Orchestration de la synchronisation upstream.
 *
 * Le pipeline reste déterministe : purge denylist, codemod, fusion 3-voies,
 * puis résolution des conflits. Aucun commit n'est créé. Le dépôt principal
 * n'est jamais la cible d'un `git pull` : l'amont est extrait dans un dépôt
 * nu temporaire, puis dans des dossiers sans métadonnées Git.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runCodemod } from "../../tools/mai-rename/codemod.mjs";
import {
  DEFAULT_APP_DIR,
  DEFAULT_DENYLIST,
  DEFAULT_MAPPING,
  DEFAULT_UPSTREAM_JSON,
  REPO_ROOT,
} from "./args.mjs";
import { parseChoicesFile, resolveConflicts } from "./conflicts.mjs";
import {
  createBackupPatch,
  currentBranch,
  getRemoteUrl,
  git,
  initBareRepo,
  isPathClean,
  listRemoteTags,
  materializeTree,
  pruneWorktrees,
  resolveRepoRoot,
  runCommand,
} from "./git.mjs";
import { listFilesRecursive, mergeThreeWay } from "./merge.mjs";
import { writeReportFile } from "./report.mjs";
import {
  chooseMode,
  chooseTarget,
  isSameImport,
  latestStable,
  parseRemoteTags,
  sortVersions,
} from "./versions.mjs";

function readUpstreamMeta(appDir) {
  const local = path.join(appDir, "UPSTREAM.json");
  const source = fs.existsSync(local) ? local : DEFAULT_UPSTREAM_JSON;
  return JSON.parse(fs.readFileSync(source, "utf8"));
}

function prepareNormalizedUpstreamTree(workDir) {
  // Appel direct in-process à runCodemod plutôt que 3 sous-processus Node par
  // arbre : évite 6 démarrages de VM et la dérive de timeout en CI.
  try {
    runCodemod({
      dir: workDir,
      mappingPath: DEFAULT_MAPPING,
      denylistPath: DEFAULT_DENYLIST,
      applyDenylistFlag: true,
    });
  } catch (error) {
    throw new Error(
      `Échec de l'application de la denylist ou du codemod sur ${workDir} : ${error instanceof Error ? error.message : String(error)}`
    );
  }
  const checkRes = runCodemod({
    dir: workDir,
    mappingPath: DEFAULT_MAPPING,
    check: true,
  });
  return { idempotent: checkRes.ok };
}

function resolveSourceRepo(opts, repoRoot) {
  if (opts.source) return opts.source;
  return getRemoteUrl({ cwd: repoRoot, remote: opts.remote });
}

function checkoutBranch({ branchName, cwd }) {
  const exists = git(["rev-parse", "--verify", branchName], cwd).status === 0;
  const res = runCommand(
    "git",
    exists ? ["checkout", branchName] : ["checkout", "-b", branchName],
    cwd
  );
  if (res.status !== 0) {
    throw new Error(
      `Impossible de basculer sur la branche ${branchName} : ${res.stderr?.trim() || "git checkout a échoué"}`
    );
  }
  return branchName;
}

function applyMergedTree({
  appDir,
  mergedTree,
  mergeResult,
  resolutions,
  upstreamMeta,
  target,
  targetSha,
}) {
  const deletions = new Set(mergeResult.deleted);
  for (const resolution of resolutions) {
    if (resolution.deleted) deletions.add(resolution.file);
  }

  for (const rel of deletions) {
    fs.rmSync(path.join(appDir, rel), { force: true });
  }

  for (const rel of listFilesRecursive(mergedTree)) {
    const src = path.join(mergedTree, rel);
    const dst = path.join(appDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }

  const metaPath = path.join(appDir, "UPSTREAM.json");
  const nextMeta = {
    ...upstreamMeta,
    tag: target,
    commit: targetSha,
    importedAt: new Date().toISOString(),
  };
  fs.writeFileSync(metaPath, `${JSON.stringify(nextMeta, null, 2)}\n`, "utf8");

  return deletions.size;
}

function packageJsonTouched(mergeResult, resolutions) {
  const files = [
    ...mergeResult.added,
    ...mergeResult.modified,
    ...resolutions.map((resolution) => resolution.file),
  ];
  return files.some((file) => file.endsWith("package.json"));
}

function buildStoppedReport({
  cancelled = false,
  opts,
  sourceRepo,
  target,
  targetEntry,
  upToDate = false,
  upstreamMeta,
}) {
  const slug = String(target || "latest").replace(/[^a-zA-Z0-9._-]/g, "-");
  return {
    ok: true,
    aborted: false,
    cancelled,
    upToDate,
    dryRun: opts.dryRun,
    branch: opts.branch || `chore/mai-upstream-${slug}`,
    branchUsed: "",
    remote: opts.remote,
    source: sourceRepo,
    from: {
      tag: upstreamMeta.tag ?? null,
      commit: upstreamMeta.commit ?? null,
    },
    to: {
      tag: target ?? null,
      commit: targetEntry?.commit ?? null,
    },
    codemodIdempotent: true,
    summary: {
      addedCount: 0,
      modifiedCount: 0,
      deletedCount: 0,
      autoResolvedCount: 0,
      conflictCount: 0,
      resolvedCount: 0,
      unresolvedCount: 0,
      unchangedCount: 0,
    },
    added: [],
    modified: [],
    deleted: [],
    autoResolved: [],
    conflicts: [],
    resolutions: [],
    unresolved: [],
    backupPatch: "",
    installCommand: "",
    checks: { skipped: true, typecheckPassed: null },
    warnings: [],
  };
}

export async function runUpstreamSync(rawOpts) {
  const opts = {
    appDir: DEFAULT_APP_DIR,
    allowDirty: true,
    baseSource: "",
    baseTag: "",
    branch: "",
    checks: false,
    choicesFile: "",
    choose: "",
    diffLines: 400,
    dryRun: false,
    install: false,
    interactive: null,
    json: false,
    noBranch: false,
    noCommit: true,
    remote: "upstream",
    reportFile: "",
    source: "",
    target: "",
    ...rawOpts,
  };

  const upstreamMeta = readUpstreamMeta(opts.appDir);
  const gitRepoRoot = resolveRepoRoot(opts.appDir);
  const repoRoot = gitRepoRoot ?? REPO_ROOT;
  const sourceRepo = resolveSourceRepo(opts, repoRoot);
  const interactive = opts.interactive ?? Boolean(process.stdin.isTTY);
  const promptOutput = opts.json ? process.stderr : process.stdout;
  const requestedTarget = String(opts.target ?? "").trim();
  const targetProvided = Boolean(requestedTarget);
  let targetEntry = null;
  let target = requestedTarget;

  if (
    !target ||
    target.toLowerCase() === "latest" ||
    target.toLowerCase() === "stable"
  ) {
    const entries = parseRemoteTags(
      listRemoteTags({ cwd: repoRoot, url: sourceRepo })
    );
    const versions = sortVersions(entries);
    const latest = latestStable(versions);
    if (!latest) {
      throw new Error(
        "Aucune version stable vX.Y.Z trouvée sur le remote upstream. Utilisez --target <tag|commit>."
      );
    }
    target = latest.tag;
    targetEntry = latest;
    if (!targetProvided && interactive) {
      const chosen = await chooseTarget({
        current: upstreamMeta,
        input: process.stdin,
        output: promptOutput,
        versions,
      });
      if (!chosen) {
        return buildStoppedReport({
          cancelled: true,
          opts,
          sourceRepo,
          target: null,
          targetEntry: null,
          upstreamMeta,
        });
      }
      if (chosen === "latest" || chosen === "stable") {
        target = versions[0].tag;
        targetEntry = versions[0];
      } else {
        target = chosen;
        targetEntry = versions.find((entry) => entry.tag === chosen) ?? null;
      }
    }
  }

  if (!target) {
    throw new Error("Aucune cible upstream sélectionnée.");
  }
  opts.target = target;

  const baseSource = opts.baseSource || sourceRepo;
  const baseRef = opts.baseTag || upstreamMeta.tag || upstreamMeta.commit;
  if (!sourceRepo || !baseRef) {
    throw new Error("Métadonnées upstream incomplètes dans UPSTREAM.json.");
  }

  const safeVersionSlug = target.replace(/[^a-zA-Z0-9._-]/g, "-");
  const branchName = opts.branch || `chore/mai-upstream-${safeVersionSlug}`;
  const currentBranchName = gitRepoRoot
    ? currentBranch(gitRepoRoot)
    : "unknown";
  const relativeAppDir = gitRepoRoot
    ? path.relative(gitRepoRoot, opts.appDir) || "."
    : opts.appDir;
  const protectedBranch = currentBranchName === "main";

  // Même tag ET même commit : rien à récupérer, rien à fusionner.
  if (targetEntry && isSameImport(targetEntry, upstreamMeta)) {
    return buildStoppedReport({
      opts,
      sourceRepo,
      target,
      targetEntry,
      upToDate: true,
      upstreamMeta,
    });
  }

  let dirty = false;
  if (!opts.dryRun && gitRepoRoot) {
    dirty = !isPathClean({
      cwd: gitRepoRoot,
      targetPath: relativeAppDir,
    });
  }

  if (!targetProvided && interactive && !opts.dryRun) {
    const canWrite = protectedBranch
      ? !dirty && !opts.noBranch
      : !dirty || opts.allowDirty;
    const mode = await chooseMode({
      canWrite,
      input: process.stdin,
      output: promptOutput,
    });
    if (mode === "quit") {
      return buildStoppedReport({
        cancelled: true,
        opts,
        sourceRepo,
        target,
        targetEntry,
        upstreamMeta,
      });
    }
    if (mode === "dry-run") opts.dryRun = true;
  }

  if (!opts.dryRun) {
    if (protectedBranch && (opts.noBranch || dirty)) {
      throw new Error(
        `Écriture directe interdite sur '${currentBranchName}'. Utilisez --dry-run, ou un arbre propre avec création de branche (sans --no-branch).`
      );
    }
    if (dirty && !opts.allowDirty) {
      throw new Error(
        `Arbre ${relativeAppDir} non propre. Utilisez --dry-run, --allow-dirty pour intégrer vos modifications locales comme version « moi », ou validez-les avant.`
      );
    }
  }
  const warnings = [];
  let backupPatch = "";
  let branchUsed = "";

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mai-upstream-sync-"));
  const bareRepo = path.join(tempRoot, "upstream.git");

  try {
    const baseTree = path.join(tempRoot, "base");
    const targetTree = path.join(tempRoot, "target");
    const mergedTree = path.join(tempRoot, "merged");
    fs.mkdirSync(mergedTree, { recursive: true });

    initBareRepo(bareRepo);

    console.error(
      `[update-opencode] Récupération upstream (${baseRef} / ${opts.target})...`
    );
    const baseMaterialized = materializeTree({
      repoDir: bareRepo,
      url: baseSource,
      ref: baseRef,
      destDir: baseTree,
    });
    if (baseMaterialized.warning) warnings.push(baseMaterialized.warning);

    console.error(
      `[update-opencode] Purge (denylist) + codemod (${baseRef})...`
    );
    const baseNorm = prepareNormalizedUpstreamTree(baseTree);

    let targetSha = baseMaterialized.sha;
    let targetNorm = baseNorm;
    const sameUpstreamRef =
      baseSource === sourceRepo && baseRef === opts.target;
    if (!sameUpstreamRef) {
      const targetMaterialized = materializeTree({
        repoDir: bareRepo,
        url: sourceRepo,
        ref: opts.target,
        destDir: targetTree,
      });
      if (targetMaterialized.warning) {
        warnings.push(targetMaterialized.warning);
      }
      targetSha = targetMaterialized.sha;
      console.error(
        `[update-opencode] Purge (denylist) + codemod (${opts.target})...`
      );
      targetNorm = prepareNormalizedUpstreamTree(targetTree);
    }

    if (!targetNorm.idempotent || !baseNorm.idempotent) {
      throw new Error(
        "Le codemod de renommage n'a pas convergé de manière idempotente sur l'arbre temporaire."
      );
    }

    console.error("[update-opencode] Fusion 3-voies...");
    const preservePrefixes = Array.isArray(upstreamMeta.preservePrefixes)
      ? upstreamMeta.preservePrefixes
      : [];
    const mergeResult = mergeThreeWay({
      baseDir: baseTree,
      oursDir: opts.appDir,
      theirsDir: sameUpstreamRef ? baseTree : targetTree,
      stageOutDir: mergedTree,
      targetLabel: opts.target,
      preservePrefixes,
    });

    const choices = opts.choicesFile
      ? parseChoicesFile(opts.choicesFile)
      : undefined;
    const resolution = await resolveConflicts({
      conflicts: mergeResult.conflicts,
      choices,
      choose: opts.choose,
      interactive,
      stageOutDir: mergedTree,
      targetLabel: opts.target,
      output: promptOutput,
      diffLines: opts.diffLines,
    });

    let installCommand = "";
    let checks = { skipped: true, typecheckPassed: null };
    let checkFailed = false;

    if (
      !opts.dryRun &&
      resolution.unresolved.length === 0 &&
      !resolution.quit
    ) {
      if (dirty && gitRepoRoot) {
        const backup = createBackupPatch({
          cwd: gitRepoRoot,
          targetPath: relativeAppDir,
        });
        backupPatch = backup.patchPath;
        warnings.push(
          `Modifications locales sauvegardées dans ${backup.patchPath} (suivi) et ${backup.untrackedDir} (non suivi, liste : ${backup.untrackedPath}).`
        );
      }

      if (!opts.noBranch && !dirty && gitRepoRoot) {
        branchUsed = checkoutBranch({ branchName, cwd: gitRepoRoot });
      } else if (dirty) {
        warnings.push(
          "Arbre sale : aucune création ni bascule de branche automatique. Les fichiers sont écrits sur la branche courante, sans commit."
        );
      }

      applyMergedTree({
        appDir: opts.appDir,
        mergedTree,
        mergeResult,
        resolutions: resolution.resolutions,
        upstreamMeta,
        target: opts.target,
        targetSha,
      });

      const pkgTouched = packageJsonTouched(
        mergeResult,
        resolution.resolutions
      );
      if (pkgTouched) {
        installCommand = "pnpm install (racine workspace)";
        if (opts.install) {
          const installRes = runCommand("pnpm", ["install"], REPO_ROOT);
          if (installRes.status !== 0) {
            warnings.push(
              `pnpm install a échoué : ${installRes.stderr?.trim() || installRes.stdout?.trim() || "code non nul"}`
            );
          }
        }
      }

      if (opts.stage && gitRepoRoot) {
        const addRes = runCommand(
          "git",
          ["add", "-A", "--", relativeAppDir],
          gitRepoRoot
        );
        if (addRes.status !== 0) {
          warnings.push(
            `git add a échoué : ${addRes.stderr?.trim() || "code non nul"}`
          );
        }
      }

      if (opts.checks) {
        const tc = runCommand("pnpm", ["run", "typecheck"], opts.appDir);
        checks = {
          skipped: false,
          typecheckPassed: tc.status === 0,
          stderr:
            tc.status === 0
              ? null
              : (tc.stderr || tc.stdout || "").slice(-4000),
        };
        checkFailed = tc.status !== 0;
      }
    }

    const ok =
      !resolution.quit && resolution.unresolved.length === 0 && !checkFailed;

    const report = {
      ok,
      aborted: resolution.quit,
      upToDate: false,
      dryRun: opts.dryRun,
      branch: branchName,
      branchUsed,
      remote: opts.remote,
      source: sourceRepo,
      from: {
        tag: upstreamMeta.tag ?? baseRef,
        commit: baseMaterialized.sha,
      },
      to: { tag: opts.target, commit: targetSha },
      codemodIdempotent: targetNorm.idempotent,
      summary: {
        addedCount: mergeResult.added.length,
        modifiedCount: mergeResult.modified.length,
        deletedCount:
          mergeResult.deleted.length +
          resolution.resolutions.filter(
            (item) => item.deleted && !mergeResult.deleted.includes(item.file)
          ).length,
        autoResolvedCount: mergeResult.autoResolved.length,
        conflictCount: mergeResult.conflicts.length,
        resolvedCount: resolution.resolutions.length,
        unresolvedCount: resolution.unresolved.length,
        unchangedCount: mergeResult.identicalCount,
      },
      added: mergeResult.added,
      modified: mergeResult.modified,
      deleted: mergeResult.deleted,
      autoResolved: mergeResult.autoResolved,
      conflicts: mergeResult.conflicts.map((conflict) => ({
        file: conflict.file,
        kind: conflict.kind,
        reason: conflict.reason,
        resolution: conflict.resolution,
        canTakeBoth: conflict.canTakeBoth,
      })),
      resolutions: resolution.resolutions,
      unresolved: resolution.unresolved,
      backupPatch,
      installCommand,
      checks,
      warnings,
    };

    if (opts.reportFile) {
      writeReportFile(opts.reportFile, report);
    }

    return report;
  } finally {
    try {
      pruneWorktrees(bareRepo);
    } catch {
      // Le nettoyage des worktrees ne doit pas masquer l'erreur principale.
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

export { parseCliArgs } from "./args.mjs";
