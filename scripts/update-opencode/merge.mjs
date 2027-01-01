/**
 * Fusion à trois voies des arbres upstream normalisés.
 *
 * Le module ne décide jamais à la place de l'utilisateur : il classe chaque
 * chemin, applique les résolutions automatiques et renvoie les conflits avec
 * leurs deux contenus. L'écriture des choix appartient à `conflicts.mjs`.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runCommand } from "./git.mjs";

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

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  ".turbo",
  "dist",
  "dist-node",
  "out",
  ".vite",
]);

const METADATA_FILES = new Set(["UPSTREAM.json", "LICENSE", "NOTICE.md"]);

export function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function isLikelyText(filePath, buf) {
  const ext = path.extname(filePath).toLowerCase();
  if (!TEXT_EXTENSIONS.has(ext) && buf.includes(0)) return false;
  return !buf.subarray(0, 4096).includes(0);
}

export function listFilesRecursive(rootDir, baseDir = rootDir, acc = []) {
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

function readIfExists(rootDir, rel) {
  const full = path.join(rootDir, rel);
  return fs.existsSync(full) ? fs.readFileSync(full) : null;
}

export function isPreservedPath(rel, preservePrefixes = []) {
  for (const raw of preservePrefixes) {
    const normalized = String(raw ?? "").replaceAll("\\", "/");
    if (!normalized) continue;
    if (normalized.endsWith("/")) {
      const bare = normalized.slice(0, -1);
      if (rel === bare || rel.startsWith(normalized)) return true;
    } else if (rel === normalized || rel.startsWith(`${normalized}/`)) {
      return true;
    }
  }
  return false;
}

/**
 * Fusion à 3 voies entre base, version locale et amont.
 *
 * @param {{ baseDir: string; oursDir: string; theirsDir: string; stageOutDir: string; targetLabel: string; preservePrefixes?: string[] }} options
 */
export function mergeThreeWay({
  baseDir,
  oursDir,
  theirsDir,
  stageOutDir,
  targetLabel,
  preservePrefixes = [],
}) {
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
  let identicalCount = 0;

  fs.mkdirSync(stageOutDir, { recursive: true });

  const writeStaged = (rel, buf) => {
    if (buf === null) return;
    const dst = path.join(stageOutDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, buf);
  };

  const addConflict = (conflict) => {
    conflicts.push({
      targetLabel,
      ...conflict,
    });
  };

  for (const rel of allPaths) {
    if (METADATA_FILES.has(rel)) continue;

    if (isPreservedPath(rel, preservePrefixes)) {
      const oursPreserved = oursFiles.has(rel)
        ? readIfExists(oursDir, rel)
        : null;
      if (oursPreserved !== null) {
        writeStaged(rel, oursPreserved);
        identicalCount += 1;
      }
      continue;
    }

    const baseBuf = baseFiles.has(rel) ? readIfExists(baseDir, rel) : null;
    const oursBuf = oursFiles.has(rel) ? readIfExists(oursDir, rel) : null;
    const theirsBuf = theirsFiles.has(rel)
      ? readIfExists(theirsDir, rel)
      : null;

    const inBase = baseBuf !== null;
    const inOurs = oursBuf !== null;
    const inTheirs = theirsBuf !== null;

    if (!inBase && !inOurs && inTheirs) {
      added.push(rel);
      writeStaged(rel, theirsBuf);
      continue;
    }

    if (!inBase && inOurs && !inTheirs) {
      // Ajout propre au fork mAI : conservé intact.
      writeStaged(rel, oursBuf);
      continue;
    }

    if (!inBase && inOurs && inTheirs) {
      if (sha256(oursBuf) === sha256(theirsBuf)) {
        identicalCount += 1;
        writeStaged(rel, oursBuf);
      } else {
        const text = isLikelyText(rel, oursBuf) && isLikelyText(rel, theirsBuf);
        addConflict({
          file: rel,
          kind: "add-add",
          reason: "Ajouté des deux côtés avec un contenu différent.",
          resolution:
            "Choisir la version mAI, la version upstream, ou conserver les deux avec marqueurs.",
          canTakeBoth: text,
          isBinary: !text,
          hasOurs: true,
          hasTheirs: true,
          baseBuf: null,
          oursBuf,
          theirsBuf,
        });
      }
      continue;
    }

    if (inBase && inOurs && !inTheirs) {
      if (sha256(baseBuf) === sha256(oursBuf)) {
        deleted.push(rel);
      } else {
        addConflict({
          file: rel,
          kind: "modify-delete",
          reason: "Supprimé côté upstream mais modifié côté mAI.",
          resolution:
            "Choisir « moi » pour garder l'adaptation mAI, ou « eux » pour accepter la suppression upstream.",
          canTakeBoth: false,
          isBinary: !isLikelyText(rel, oursBuf),
          hasOurs: true,
          hasTheirs: false,
          baseBuf,
          oursBuf,
          theirsBuf: null,
        });
      }
      continue;
    }

    if (inBase && !inOurs && inTheirs) {
      if (sha256(baseBuf) === sha256(theirsBuf)) {
        autoResolved.push(`${rel} (ignoré : purgé côté mAI)`);
      } else {
        addConflict({
          file: rel,
          kind: "delete-modify",
          reason:
            "Supprimé côté mAI (ou déjà purgé) mais modifié côté upstream.",
          resolution:
            "Choisir « moi » pour garder le fichier absent, ou « eux » pour restaurer la version upstream.",
          canTakeBoth: false,
          isBinary: !isLikelyText(rel, theirsBuf),
          hasOurs: false,
          hasTheirs: true,
          baseBuf,
          oursBuf: null,
          theirsBuf,
        });
      }
      continue;
    }

    if (!inOurs && !inTheirs) continue;

    const hBase = sha256(baseBuf);
    const hOurs = sha256(oursBuf);
    const hTheirs = sha256(theirsBuf);

    if (hBase === hTheirs) {
      // Upstream inchangé : préserver mAI.
      writeStaged(rel, oursBuf);
      identicalCount += 1;
      continue;
    }

    if (hBase === hOurs) {
      // Non modifié localement : prendre l'amont.
      modified.push(rel);
      autoResolved.push(rel);
      writeStaged(rel, theirsBuf);
      continue;
    }

    if (hOurs === hTheirs) {
      identicalCount += 1;
      writeStaged(rel, oursBuf);
      continue;
    }

    const text =
      isLikelyText(rel, oursBuf) &&
      isLikelyText(rel, theirsBuf) &&
      isLikelyText(rel, baseBuf);
    if (!text) {
      addConflict({
        file: rel,
        kind: "binary",
        reason: "Fichier binaire modifié des deux côtés.",
        resolution:
          "Choisir la version mAI ou la version upstream. « Les deux » n'est pas disponible.",
        canTakeBoth: false,
        isBinary: true,
        hasOurs: true,
        hasTheirs: true,
        baseBuf,
        oursBuf,
        theirsBuf,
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
        writeStaged(rel, Buffer.from(mergeRes.stdout, "utf8"));
      } else {
        addConflict({
          file: rel,
          kind: "modify-modify",
          reason: "Conflit de fusion 3-voies non résoluble automatiquement.",
          resolution:
            "Choisir « moi », « eux », ou « les deux » pour écrire les deux versions avec marqueurs.",
          canTakeBoth: true,
          isBinary: false,
          hasOurs: true,
          hasTheirs: true,
          baseBuf,
          oursBuf,
          theirsBuf,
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
    identicalCount,
  };
}
