#!/usr/bin/env node

/**
 * Script de mise à jour upstream OpenCode → mAI Code avec résolution déterministe
 * des renommages et réapplication automatique de la purge mAI.
 *
 * Exigences et garde-fous :
 *  - Argument `--target <tag|commit>` explicite obligatoire (jamais `latest`).
 *  - Jamais d'écriture directe sur `main` ou `canary`, jamais de force-push/merge auto.
 *  - Rejoue `tools/mai-rename/denylist.json` puis `tools/mai-rename/codemod.mjs`
 *    sur la base et la cible upstream dans un répertoire temporaire avant fusion 3-voies.
 *  - En cas de conflit non résoluble automatiquement : échec propre sans état partiel
 *    et génération d'un rapport lisible FR + JSON détaillant les fichiers à trancher.
 */

import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..");
const DEFAULT_APP_DIR = path.join(REPO_ROOT, "apps", "code");
const DEFAULT_UPSTREAM_JSON = path.join(DEFAULT_APP_DIR, "UPSTREAM.json");
const DEFAULT_DENYLIST = path.join(
  REPO_ROOT,
  "tools",
  "mai-rename",
  "denylist.json"
);
const DEFAULT_MAPPING = path.join(
  REPO_ROOT,
  "tools",
  "mai-rename",
  "mapping.json"
);
const CODEMOD_SCRIPT = path.join(
  REPO_ROOT,
  "tools",
  "mai-rename",
  "codemod.mjs"
);

const TEXT_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
  ".json",
  ".jsonc",
  ".md",
  ".mdx",
  ".css",
  ".html",
  ".yml",
  ".yaml",
  ".sh",
  ".txt",
  ".toml",
  ".xml",
  ".desktop",
  ".nsh",
  ".svg",
  "",
]);

function isLikelyText(filePath, buf) {
  const ext = path.extname(filePath).toLowerCase();
  if (!TEXT_EXTENSIONS.has(ext) && buf.includes(0)) return false;
  return !buf.subarray(0, 4096).includes(0);
}

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  ".turbo",
  "dist",
  "dist-node",
  "out",
  ".vite",
]);

function listFilesRecursive(rootDir, baseDir = rootDir, acc = []) {
  if (!fs.existsSync(rootDir)) return acc;
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      listFilesRecursive(full, baseDir, acc);
    } else if (entry.isFile()) {
      acc.push(path.relative(baseDir, full).replaceAll("\\", "/"));
    }
  }
  return acc.sort();
}

function runCommand(cmd, args, cwd, extraEnv = {}) {
  const res = spawnSync(cmd, args, {
    cwd,
    env: { ...process.env, ...extraEnv },
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  return res;
}

export function parseCliArgs(argv) {
  const opts = {
    appDir: DEFAULT_APP_DIR,
    baseSource: "",
    baseTag: "",
    branch: "",
    dryRun: false,
    json: false,
    reportFile: "",
    skipChecks: false,
    source: "",
    target: "",
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--skip-checks") {
      opts.skipChecks = true;
    } else if (arg === "--target" && argv[i + 1]) {
      opts.target = argv[++i].trim();
    } else if (arg.startsWith("--target=")) {
      opts.target = arg.slice("--target=".length).trim();
    } else if (arg === "--source" && argv[i + 1]) {
      opts.source = argv[++i].trim();
    } else if (arg.startsWith("--source=")) {
      opts.source = arg.slice("--source=".length).trim();
    } else if (arg === "--base-tag" && argv[i + 1]) {
      opts.baseTag = argv[++i].trim();
    } else if (arg.startsWith("--base-tag=")) {
      opts.baseTag = arg.slice("--base-tag=".length).trim();
    } else if (arg === "--base-source" && argv[i + 1]) {
      opts.baseSource = argv[++i].trim();
    } else if (arg.startsWith("--base-source=")) {
      opts.baseSource = arg.slice("--base-source=".length).trim();
    } else if (arg === "--branch" && argv[i + 1]) {
      opts.branch = argv[++i].trim();
    } else if (arg.startsWith("--branch=")) {
      opts.branch = arg.slice("--branch=".length).trim();
    } else if (arg === "--app-dir" && argv[i + 1]) {
      opts.appDir = path.resolve(argv[++i].trim());
    } else if (arg.startsWith("--app-dir=")) {
      opts.appDir = path.resolve(arg.slice("--app-dir=".length).trim());
    } else if (arg === "--report-file" && argv[i + 1]) {
      opts.reportFile = path.resolve(argv[++i].trim());
    } else if (arg.startsWith("--report-file=")) {
      opts.reportFile = path.resolve(arg.slice("--report-file=".length).trim());
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Usage : node scripts/update-mai-from-opencode.mjs --target <tag|commit> [options]",
          "",
          "Options :",
          "  --target <tag|commit>   Tag ou commit upstream explicite obligatoire (jamais 'latest')",
          "  --source <url|chemin>   Dépôt upstream (défaut : UPSTREAM.json)",
          "  --branch <nom>          Branche cible (défaut : chore/mai-upstream-<version>)",
          "  --dry-run               Simule sans modifier le dépôt",
          "  --json                  Sortie JSON structurée pour la CI",
          "  --report-file <chemin>  Écrit le rapport JSON dans un fichier",
          "  --skip-checks           Ignore typecheck/tests après fusion",
        ].join("\n")
      );
      process.exit(0);
    }
  }

  return opts;
}

function checkoutUpstreamRef(sourceRepo, ref, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const initRes = runCommand("git", ["init", "-q"], destDir);
  if (initRes.status !== 0) {
    throw new Error(
      `Impossible d'initialiser le dossier temporaire upstream : ${initRes.stderr}`
    );
  }
  const fetchRes = runCommand(
    "git",
    ["fetch", "--depth", "1", sourceRepo, ref],
    destDir,
    {
      GIT_TERMINAL_PROMPT: "0",
    }
  );
  if (fetchRes.status !== 0) {
    throw new Error(
      `Échec de récupération de la référence upstream '${ref}' depuis ${sourceRepo} : ${fetchRes.stderr?.trim() || "référence introuvable ou réseau inaccessible"}`
    );
  }
  const resolvedSha = execFileSync("git", ["rev-parse", "FETCH_HEAD"], {
    cwd: destDir,
    encoding: "utf8",
  }).trim();
  const checkoutRes = runCommand(
    "git",
    ["checkout", "-q", "FETCH_HEAD"],
    destDir
  );
  if (checkoutRes.status !== 0) {
    throw new Error(
      `Impossible d'extraire FETCH_HEAD (${resolvedSha}) : ${checkoutRes.stderr}`
    );
  }
  return resolvedSha;
}

function prepareNormalizedUpstreamTree(workDir) {
  const denyRes = runCommand(
    process.execPath,
    [
      CODEMOD_SCRIPT,
      "--dir",
      workDir,
      "--apply-denylist",
      "--denylist",
      DEFAULT_DENYLIST,
      "--mapping",
      DEFAULT_MAPPING,
    ],
    REPO_ROOT
  );
  if (denyRes.status !== 0) {
    throw new Error(
      `Échec de l'application de la denylist sur ${workDir} : ${denyRes.stderr || denyRes.stdout}`
    );
  }
  const codemodRes = runCommand(
    process.execPath,
    [CODEMOD_SCRIPT, "--dir", workDir, "--mapping", DEFAULT_MAPPING],
    REPO_ROOT
  );
  if (codemodRes.status !== 0) {
    throw new Error(
      `Échec du codemod de renommage sur ${workDir} : ${codemodRes.stderr || codemodRes.stdout}`
    );
  }
  const checkRes = runCommand(
    process.execPath,
    [CODEMOD_SCRIPT, "--dir", workDir, "--mapping", DEFAULT_MAPPING, "--check"],
    REPO_ROOT
  );
  return { idempotent: checkRes.status === 0 };
}

function mergeThreeWay(baseDir, oursDir, theirsDir, stageOutDir) {
  const baseFiles = new Set(listFilesRecursive(baseDir));
  const oursFiles = new Set(listFilesRecursive(oursDir));
  const theirsFiles = new Set(listFilesRecursive(theirsDir));
  const allPaths = [
    ...new Set([...baseFiles, ...oursFiles, ...theirsFiles]),
  ].sort();

  const added = [];
  const modified = [];
  const deleted = [];
  const autoResolved = [];
  const conflicts = [];
  const identical = [];

  for (const rel of allPaths) {
    // Préserver les métadonnées propres au fork mAI qui ne viennent pas de l'upstream brut.
    if (rel === "UPSTREAM.json" || rel === "LICENSE" || rel === "NOTICE.md")
      continue;

    const inBase = baseFiles.has(rel);
    const inOurs = oursFiles.has(rel);
    const inTheirs = theirsFiles.has(rel);

    const baseBuf = inBase ? fs.readFileSync(path.join(baseDir, rel)) : null;
    const oursBuf = inOurs ? fs.readFileSync(path.join(oursDir, rel)) : null;
    const theirsBuf = inTheirs
      ? fs.readFileSync(path.join(theirsDir, rel))
      : null;

    const writeStaged = (buf) => {
      const dst = path.join(stageOutDir, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, buf);
    };

    if (!inBase && !inOurs && inTheirs) {
      added.push(rel);
      writeStaged(theirsBuf);
      continue;
    }

    if (!inBase && inOurs && !inTheirs) {
      // Ajout spécifique mAI : conservé intact.
      writeStaged(oursBuf);
      continue;
    }

    if (!inBase && inOurs && inTheirs) {
      if (sha256(oursBuf) === sha256(theirsBuf)) {
        identical.push(rel);
        writeStaged(oursBuf);
      } else {
        conflicts.push({
          file: rel,
          reason:
            "Ajouté des deux côtés (mAI et upstream) avec contenu différent.",
          resolution:
            "Fusionner manuellement le fichier mAI existant avec le nouvel ajout upstream.",
        });
      }
      continue;
    }

    if (inBase && inOurs && !inTheirs) {
      if (sha256(baseBuf) === sha256(oursBuf)) {
        deleted.push(rel);
      } else {
        conflicts.push({
          file: rel,
          reason: "Supprimé côté upstream mais adapté côté mAI.",
          resolution:
            "Ajouter au denylist si obsolète ou conserver l'adaptation mAI.",
        });
      }
      continue;
    }

    if (inBase && !inOurs && inTheirs) {
      // Déjà purgé côté mAI ou absent localement : conservé absent si inchangé upstream, sinon signalé.
      if (sha256(baseBuf) !== sha256(theirsBuf)) {
        autoResolved.push(`${rel} (ignoré : purgé côté mAI)`);
      }
      continue;
    }

    if (!inOurs && !inTheirs) continue;

    // Présent dans base, ours et theirs
    const hBase = sha256(baseBuf);
    const hOurs = sha256(oursBuf);
    const hTheirs = sha256(theirsBuf);

    if (hBase === hTheirs) {
      // Upstream inchangé → préserver mAI
      writeStaged(oursBuf);
      identical.push(rel);
      continue;
    }

    if (hBase === hOurs) {
      // Non modifié localement → prendre l'amont renommé/purgé
      modified.push(rel);
      autoResolved.push(rel);
      writeStaged(theirsBuf);
      continue;
    }

    if (hOurs === hTheirs) {
      identical.push(rel);
      writeStaged(oursBuf);
      continue;
    }

    // Les deux côtés ont changé : tenter `git merge-file` si texte
    if (
      !isLikelyText(rel, oursBuf) ||
      !isLikelyText(rel, theirsBuf) ||
      !isLikelyText(rel, baseBuf)
    ) {
      conflicts.push({
        file: rel,
        reason: "Fichier binaire modifié des deux côtés.",
        resolution:
          "Sélectionner manuellement l'asset binaire mAI ou régénérer via @mdevs/icons.",
      });
      continue;
    }

    const tmpMerge = fs.mkdtempSync(path.join(os.tmpdir(), "mai-merge3-"));
    try {
      const fOurs = path.join(tmpMerge, "ours");
      const fBase = path.join(tmpMerge, "base");
      const fTheirs = path.join(tmpMerge, "theirs");
      fs.writeFileSync(fOurs, oursBuf);
      fs.writeFileSync(fBase, baseBuf);
      fs.writeFileSync(fTheirs, theirsBuf);

      const mergeRes = runCommand(
        "git",
        ["merge-file", "-p", "--diff3", fOurs, fBase, fTheirs],
        tmpMerge
      );
      if (mergeRes.status === 0) {
        modified.push(rel);
        autoResolved.push(rel);
        writeStaged(Buffer.from(mergeRes.stdout, "utf8"));
      } else {
        conflicts.push({
          file: rel,
          reason: "Conflit de fusion 3-voies non résoluble automatiquement.",
          resolution: `Ouvrir ${rel}, appliquer l'adaptation mAI par-dessus le diff upstream puis relancer codemod --check.`,
        });
      }
    } finally {
      fs.rmSync(tmpMerge, { recursive: true, force: true });
    }
  }

  return {
    added,
    modified,
    deleted,
    autoResolved,
    conflicts,
    identicalCount: identical.length,
  };
}

export async function runUpstreamSync(rawOpts) {
  const opts = { ...rawOpts };
  if (!opts.target) {
    throw new Error(
      "Argument --target <tag|commit> obligatoire (ex. --target v2.5.2)."
    );
  }
  if (opts.target.toLowerCase() === "latest") {
    throw new Error(
      "Cible 'latest' interdite : épinglez un tag ou un commit upstream exact."
    );
  }

  const upstreamMetaPath = path.join(opts.appDir, "UPSTREAM.json");
  const upstreamMeta = fs.existsSync(upstreamMetaPath)
    ? JSON.parse(fs.readFileSync(upstreamMetaPath, "utf8"))
    : JSON.parse(fs.readFileSync(DEFAULT_UPSTREAM_JSON, "utf8"));

  const sourceRepo = opts.source || upstreamMeta.upstreamRepo;
  const baseSource = opts.baseSource || sourceRepo;
  const baseRef = opts.baseTag || upstreamMeta.tag || upstreamMeta.commit;
  if (!sourceRepo || !baseRef) {
    throw new Error("Métadonnées upstream incomplètes dans UPSTREAM.json.");
  }

  const safeVersionSlug = opts.target.replace(/[^a-zA-Z0-9._-]/g, "-");
  const branchName = opts.branch || `chore/mai-upstream-${safeVersionSlug}`;

  const currentBranchRes = runCommand(
    "git",
    ["rev-parse", "--abbrev-ref", "HEAD"],
    REPO_ROOT
  );
  const currentBranch =
    currentBranchRes.status === 0 ? currentBranchRes.stdout.trim() : "unknown";

  if (!opts.dryRun) {
    if (currentBranch === "main" || currentBranch === "canary") {
      throw new Error(
        `Exécution en écriture interdite directement sur '${currentBranch}'. Utilisez --dry-run ou créez/basculez vers la branche '${branchName}'.`
      );
    }
    const statusRes = runCommand(
      "git",
      ["status", "--porcelain", "--", path.relative(REPO_ROOT, opts.appDir)],
      REPO_ROOT
    );
    if (statusRes.stdout.trim().length > 0) {
      throw new Error(
        `Arbre ${path.relative(REPO_ROOT, opts.appDir)} non propre : validez ou remisez vos changements avant une mise à jour upstream.`
      );
    }
  }

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mai-upstream-sync-"));
  try {
    const baseTree = path.join(tempRoot, "base");
    const targetTree = path.join(tempRoot, "target");
    const mergedTree = path.join(tempRoot, "merged");
    fs.mkdirSync(mergedTree, { recursive: true });

    console.error(
      `[update-mai-from-opencode] Récupération upstream (${baseRef} / ${opts.target})...`
    );
    const baseSha = checkoutUpstreamRef(baseSource, baseRef, baseTree);
    const sameUpstreamRef =
      baseSource === sourceRepo && baseRef === opts.target;
    const targetSha = sameUpstreamRef
      ? baseSha
      : checkoutUpstreamRef(sourceRepo, opts.target, targetTree);

    console.error(
      `[update-mai-from-opencode] Purge (denylist) + codemod (${baseRef})...`
    );
    const baseNorm = prepareNormalizedUpstreamTree(baseTree);
    const targetNorm = sameUpstreamRef
      ? (() => {
          fs.cpSync(baseTree, targetTree, { recursive: true });
          return baseNorm;
        })()
      : (() => {
          console.error(
            `[update-mai-from-opencode] Purge (denylist) + codemod (${opts.target})...`
          );
          return prepareNormalizedUpstreamTree(targetTree);
        })();
    if (!targetNorm.idempotent || !baseNorm.idempotent) {
      throw new Error(
        "Le codemod de renommage n'a pas convergé de manière idempotente sur l'arbre temporaire."
      );
    }

    console.error("[update-mai-from-opencode] Fusion 3-voies...");
    const mergeResult = mergeThreeWay(
      baseTree,
      opts.appDir,
      targetTree,
      mergedTree
    );

    let checks = {
      skipped: opts.skipChecks || opts.dryRun,
      typecheckPassed: null,
    };
    if (!opts.dryRun && mergeResult.conflicts.length === 0) {
      // Créer ou basculer sur la branche dédiée uniquement si tout est prêt sans conflit
      const branchExists =
        runCommand("git", ["rev-parse", "--verify", branchName], REPO_ROOT)
          .status === 0;
      const checkoutBranchRes = runCommand(
        "git",
        branchExists
          ? ["checkout", branchName]
          : ["checkout", "-b", branchName],
        REPO_ROOT
      );
      if (checkoutBranchRes.status !== 0) {
        throw new Error(
          `Impossible de basculer sur la branche ${branchName} : ${checkoutBranchRes.stderr}`
        );
      }

      // Synchroniser les fichiers fusionnés sans toucher UPSTREAM.json / LICENSE / NOTICE.md
      for (const rel of mergeResult.deleted) {
        const dst = path.join(opts.appDir, rel);
        if (fs.existsSync(dst)) fs.rmSync(dst, { force: true });
      }
      for (const rel of listFilesRecursive(mergedTree)) {
        const src = path.join(mergedTree, rel);
        const dst = path.join(opts.appDir, rel);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
      }

      const nextMeta = {
        ...upstreamMeta,
        tag: opts.target,
        commit: targetSha,
        importedAt: new Date().toISOString(),
      };
      fs.writeFileSync(
        upstreamMetaPath,
        `${JSON.stringify(nextMeta, null, 2)}\n`,
        "utf8"
      );

      const pkgTouched =
        mergeResult.added.some((f) => f.endsWith("package.json")) ||
        mergeResult.modified.some((f) => f.endsWith("package.json"));
      if (pkgTouched && fs.existsSync(path.join(opts.appDir, "bun.lock"))) {
        runCommand("bun", ["install"], opts.appDir);
      }

      if (!opts.skipChecks) {
        const tc = runCommand("bun", ["run", "typecheck"], opts.appDir);
        checks = { skipped: false, typecheckPassed: tc.status === 0 };
        if (tc.status !== 0) {
          throw new Error(
            `Échec de typecheck après synchronisation upstream :\n${tc.stderr || tc.stdout}`
          );
        }
      }
    }

    const report = {
      ok: mergeResult.conflicts.length === 0,
      dryRun: opts.dryRun,
      branch: branchName,
      from: { tag: upstreamMeta.tag, commit: baseSha },
      to: { tag: opts.target, commit: targetSha },
      source: sourceRepo,
      codemodIdempotent: targetNorm.idempotent,
      summary: {
        addedCount: mergeResult.added.length,
        modifiedCount: mergeResult.modified.length,
        deletedCount: mergeResult.deleted.length,
        autoResolvedCount: mergeResult.autoResolved.length,
        conflictCount: mergeResult.conflicts.length,
        unchangedCount: mergeResult.identicalCount,
      },
      added: mergeResult.added,
      modified: mergeResult.modified,
      deleted: mergeResult.deleted,
      autoResolved: mergeResult.autoResolved,
      conflicts: mergeResult.conflicts,
      checks,
    };

    if (opts.reportFile) {
      fs.mkdirSync(path.dirname(opts.reportFile), { recursive: true });
      fs.writeFileSync(
        opts.reportFile,
        `${JSON.stringify(report, null, 2)}\n`,
        "utf8"
      );
    }

    return report;
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

function formatFrenchReport(report) {
  const lines = [
    `=== Rapport de synchronisation upstream OpenCode → mAI Code (${report.dryRun ? "DRY-RUN" : "ÉCRITURE"}) ===`,
    `Source           : ${report.source}`,
    `Version départ   : ${report.from.tag} (${report.from.commit.slice(0, 12)})`,
    `Version cible    : ${report.to.tag} (${report.to.commit.slice(0, 12)})`,
    `Branche dédiée   : ${report.branch}`,
    `Codemod idempotent : ${report.codemodIdempotent ? "OUI" : "NON"}`,
    `Fichiers ajoutés : ${report.summary.addedCount}`,
    `Fichiers modifiés: ${report.summary.modifiedCount} (dont ${report.summary.autoResolvedCount} résolus automatiquement)`,
    `Fichiers purgés/supprimés : ${report.summary.deletedCount}`,
    `Conflits restants: ${report.summary.conflictCount}`,
  ];
  if (report.conflicts.length > 0) {
    lines.push("", "--- Conflits à trancher manuellement ---");
    for (const conflict of report.conflicts) {
      lines.push(
        `- ${conflict.file} : ${conflict.reason} → ${conflict.resolution}`
      );
    }
  }
  return lines.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    const report = await runUpstreamSync(opts);
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatFrenchReport(report));
    }
    if (!opts.dryRun && report.conflicts.length > 0) {
      process.exit(2);
    }
  } catch (error) {
    console.error(
      `[update-mai-from-opencode] ERREUR : ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
  }
}
