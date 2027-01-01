/**
 * Accès Git de la synchronisation upstream.
 *
 * Un dépôt nu temporaire reçoit les objets de l'amont. Chaque arbre est
 * ensuite extrait dans un dossier de travail sans métadonnées `.git`, pour
 * que le codemod ne parcoure jamais les objets Git. Le dépôt principal n'est
 * jamais utilisé comme cible de fetch : seuls ses remotes sont lus.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function runCommand(cmd, args, cwd, extraEnv = {}) {
  return spawnSync(cmd, args, {
    cwd,
    env: { ...process.env, ...extraEnv },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

export function git(args, cwd, extraEnv = {}) {
  return runCommand("git", args, cwd, extraEnv);
}

export function getRemoteUrl({ cwd, remote }) {
  const res = git(["remote", "get-url", remote], cwd);
  if (res.status !== 0) {
    throw new Error(
      `Remote Git '${remote}' introuvable. Ajoutez-le avec : git remote add ${remote} https://github.com/anomalyco/opencode`
    );
  }
  return res.stdout.trim();
}

/**
 * Liste les tags du remote sans cloner le dépôt. La sortie brute est ensuite
 * filtrée par `versions.mjs`, qui ne garde que les versions stables.
 */
export function listRemoteTags({ url, cwd = process.cwd() }) {
  const res = git(["ls-remote", "--tags", "--refs", url], cwd, {
    GIT_TERMINAL_PROMPT: "0",
  });
  if (res.status !== 0) {
    throw new Error(
      `Impossible de lister les versions de ${url} : ${res.stderr?.trim() || "git ls-remote a échoué"}`
    );
  }
  return res.stdout ?? "";
}

export function initBareRepo(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const res = git(["init", "--bare", "-q"], dir);
  if (res.status !== 0) {
    throw new Error(
      `Impossible d'initialiser le dépôt temporaire : ${res.stderr?.trim() || "git init a échoué"}`
    );
  }
}

export function fetchRef({ repoDir, url, ref }) {
  const res = git(
    ["fetch", "--no-tags", "--no-recurse-submodules", url, ref],
    repoDir,
    { GIT_TERMINAL_PROMPT: "0" }
  );
  if (res.status !== 0) {
    throw new Error(
      `Échec de récupération de '${ref}' depuis ${url} : ${res.stderr?.trim() || "référence introuvable ou réseau inaccessible"}`
    );
  }
  const sha = git(["rev-parse", "FETCH_HEAD"], repoDir);
  if (sha.status !== 0 || !sha.stdout.trim()) {
    throw new Error(`Impossible de résoudre FETCH_HEAD pour '${ref}'.`);
  }
  return sha.stdout.trim();
}

export function exportWorktree({ repoDir, sha, destDir }) {
  fs.rmSync(destDir, { recursive: true, force: true });
  const res = git(
    ["--git-dir", repoDir, "worktree", "add", "--detach", destDir, sha],
    path.dirname(destDir)
  );
  if (res.status !== 0) {
    throw new Error(
      `Impossible d'extraire ${sha.slice(0, 12)} : ${res.stderr?.trim() || "git worktree a échoué"}`
    );
  }
  // Le codemod ne doit jamais voir les métadonnées Git. Le nettoyage final
  // appelle `git worktree prune` pour retirer l'entrée devenue orpheline.
  fs.rmSync(path.join(destDir, ".git"), { recursive: true, force: true });
  return destDir;
}

export function pruneWorktrees(repoDir) {
  git(["--git-dir", repoDir, "worktree", "prune"], path.dirname(repoDir));
}

export function checkoutUpstreamRef(sourceRepo, ref, destDir) {
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  const initRes = git(["init", "-q"], destDir);
  if (initRes.status !== 0) {
    throw new Error(
      `Impossible d'initialiser le dossier temporaire upstream : ${initRes.stderr}`
    );
  }
  const fetchRes = git(
    ["fetch", "--depth", "1", "--no-tags", sourceRepo, ref],
    destDir,
    { GIT_TERMINAL_PROMPT: "0" }
  );
  if (fetchRes.status !== 0) {
    throw new Error(
      `Échec de récupération de la référence upstream '${ref}' depuis ${sourceRepo} : ${fetchRes.stderr?.trim() || "référence introuvable ou réseau inaccessible"}`
    );
  }
  const shaRes = git(["rev-parse", "FETCH_HEAD"], destDir);
  if (shaRes.status !== 0) {
    throw new Error(`Impossible de résoudre FETCH_HEAD pour '${ref}'.`);
  }
  const checkoutRes = git(["checkout", "-q", "FETCH_HEAD"], destDir);
  if (checkoutRes.status !== 0) {
    throw new Error(
      `Impossible d'extraire FETCH_HEAD (${shaRes.stdout.trim()}) : ${checkoutRes.stderr}`
    );
  }
  fs.rmSync(path.join(destDir, ".git"), { recursive: true, force: true });
  return shaRes.stdout.trim();
}

export function materializeTree({ repoDir, url, ref, destDir }) {
  try {
    const sha = fetchRef({ repoDir, url, ref });
    exportWorktree({ repoDir, sha, destDir });
    return { sha, mode: "worktree" };
  } catch (error) {
    const sha = checkoutUpstreamRef(url, ref, destDir);
    return {
      sha,
      mode: "shallow",
      warning: error instanceof Error ? error.message : String(error),
    };
  }
}

export function resolveRepoRoot(appDir) {
  const probe = fs.existsSync(appDir) ? appDir : path.dirname(appDir);
  const res = git(["rev-parse", "--show-toplevel"], probe);
  if (res.status === 0 && res.stdout.trim()) {
    return res.stdout.trim();
  }
  return null;
}

export function currentBranch(cwd) {
  const res = git(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
  return res.status === 0 ? res.stdout.trim() : "unknown";
}

export function isPathClean({ cwd, targetPath }) {
  const res = git(["status", "--porcelain", "--", targetPath], cwd);
  if (res.status !== 0) {
    throw new Error(`Impossible de lire l'état Git de ${targetPath}.`);
  }
  return res.stdout.trim().length === 0;
}

export function createBackupPatch({ cwd, targetPath }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-upstream-backup-"));
  const patchPath = path.join(dir, "apps-code.patch");
  const untrackedPath = path.join(dir, "untracked.txt");
  const untrackedDir = path.join(dir, "untracked");

  // `HEAD` inclut les modifications INDEXÉES et non indexées. Un simple
  // `git diff` laissait les changements déjà stagés hors de la sauvegarde.
  const diff = git(["diff", "--binary", "HEAD", "--", targetPath], cwd);
  fs.writeFileSync(patchPath, diff.stdout ?? "", "utf8");

  const untracked = git(
    ["ls-files", "--others", "--exclude-standard", "--", targetPath],
    cwd
  );
  const files = (untracked.stdout ?? "")
    .split("\n")
    .map((file) => file.trim())
    .filter(Boolean);
  fs.writeFileSync(untrackedPath, files.join("\n"), "utf8");

  // Les fichiers non suivis n'existent dans aucun patch Git : on copie leur
  // contenu pour qu'une écriture du script ne puisse pas les perdre.
  for (const rel of files) {
    const src = path.join(cwd, rel);
    const dst = path.join(untrackedDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }

  return { dir, patchPath, untrackedDir, untrackedPath };
}
