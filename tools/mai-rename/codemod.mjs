#!/usr/bin/env node

/**
 * Codemod idempotent OpenCode -> mAI Code.
 *
 * Lit la table de correspondance versionnée (`mapping.json`) et la liste
 * d'exclusion (`denylist.json`) pour transformer déterministement un arbre
 * upstream OpenCode en code source mAI Code.
 *
 * Usage :
 *   node tools/mai-rename/codemod.mjs --dir apps/code [--apply-denylist] [--check] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MAPPING_PATH = path.join(HERE, "mapping.json");
export const DEFAULT_DENYLIST_PATH = path.join(HERE, "denylist.json");

/**
 * Convertit un motif glob simplifié (`**`, `*`) en expression régulière ancrée.
 * @param {string} pattern
 * @returns {RegExp}
 */
export function globToRegExp(pattern) {
  const normalized = pattern
    .replace(/\\/g, "/")
    .replace(/\/+$/, "")
    .replace(/\/\*\*$/, "");
  let regex = "^";
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (ch === "*" && normalized[i + 1] === "*") {
      if (normalized[i + 2] === "/") {
        regex += "(?:.*/)?";
        i += 3;
        continue;
      }
      regex += ".*";
      i += 2;
      continue;
    }
    if (ch === "*") {
      regex += "[^/]*";
      i += 1;
      continue;
    }
    regex += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    i += 1;
  }
  regex += "(?:/.*)?$";
  return new RegExp(regex);
}

/**
 * Vérifie si un chemin relatif POSIX correspond à un glob de denylist.
 * @param {string} relPath
 * @param {string[]} globs
 */
export function matchesDenylist(relPath, globs) {
  const posix = relPath.replace(/\\/g, "/");
  for (const glob of globs) {
    if (globToRegExp(glob).test(posix)) return glob;
  }
  return null;
}

/**
 * Charge mapping.json et denylist.json.
 */
export function loadConfig({
  mappingPath = DEFAULT_MAPPING_PATH,
  denylistPath = DEFAULT_DENYLIST_PATH,
} = {}) {
  const mapping = JSON.parse(fs.readFileSync(mappingPath, "utf8"));
  const denylist = JSON.parse(fs.readFileSync(denylistPath, "utf8"));
  return { mapping, denylist };
}

/**
 * Masque temporairement les littéraux externes protégés, applique les règles
 * ordonnées, puis restaure les littéraux à l'identique.
 * @param {string} input
 * @param {Array<{type: "literal"|"regex", from: string, to: string, flags?: string}>} rules
 * @param {string[]} preserveLiterals
 */
export function applyRulesWithPreserve(input, rules, preserveLiterals = []) {
  if (!input) return input;
  let working = input;
  const tokens = [];

  // Trier par longueur décroissante pour protéger les URL/noms complets avant leurs sous-chaînes
  const orderedPreserves = [...preserveLiterals].sort(
    (a, b) => b.length - a.length
  );

  for (let idx = 0; idx < orderedPreserves.length; idx += 1) {
    const literal = orderedPreserves[idx];
    if (!literal || !working.includes(literal)) continue;
    let token = `\uE000MAI_KEEP_${idx}\uE001`;
    while (working.includes(token) || input.includes(token)) {
      token = `\uE000MAI_KEEP_${idx}_${tokens.length}\uE001`;
    }
    tokens.push({ token, literal });
    working = working.split(literal).join(token);
  }

  for (const rule of rules) {
    if (rule.type === "literal") {
      if (working.includes(rule.from)) {
        working = working.split(rule.from).join(rule.to);
      }
    } else if (rule.type === "regex") {
      const re = new RegExp(rule.from, rule.flags ?? "g");
      working = working.replace(re, rule.to);
    } else {
      throw new Error(`Type de règle inconnu : ${String(rule.type)}`);
    }
  }

  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const { token, literal } = tokens[i];
    working = working.split(token).join(literal);
  }

  return working;
}

/**
 * Transforme le contenu texte d'un fichier selon mapping.json.
 */
export function transformContent(content, mapping) {
  return applyRulesWithPreserve(
    content,
    mapping.contentReplacements ?? [],
    mapping.preserveLiterals ?? []
  );
}

/**
 * Transforme un nom de fichier ou de dossier selon mapping.json.
 */
export function transformSegment(segment, mapping) {
  return applyRulesWithPreserve(
    segment,
    mapping.pathReplacements ?? [],
    mapping.preserveLiterals ?? []
  );
}

function isBinaryFile(filePath, mapping) {
  const ext = path.extname(filePath).toLowerCase();
  return (mapping.binaryExtensions ?? []).includes(ext);
}

function isSkippedFile(relPath, baseName, mapping) {
  const skipRelPaths = new Set(mapping.skipRelPaths ?? []);
  if (skipRelPaths.has(relPath)) return true;
  const skipFiles = new Set(mapping.skipFiles ?? []);
  return skipFiles.has(relPath) || skipFiles.has(baseName);
}

function isSkippedDir(dirName, mapping) {
  return new Set(mapping.skipDirectories ?? []).has(dirName);
}

function walkTree(rootDir, mapping) {
  const dirs = [];
  const files = [];

  function visit(currentDir, currentRel) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const absPath = path.join(currentDir, entry.name);
      const relPath = currentRel ? `${currentRel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) {
        files.push({ absPath, relPath, name: entry.name, isSymlink: true });
        continue;
      }
      if (entry.isDirectory()) {
        if (isSkippedDir(entry.name, mapping)) continue;
        visit(absPath, relPath);
        dirs.push({ absPath, relPath, name: entry.name });
      } else if (entry.isFile()) {
        files.push({ absPath, relPath, name: entry.name, isSymlink: false });
      }
    }
  }

  visit(rootDir, "");
  return { dirs, files };
}

/**
 * Supprime les chemins correspondant à la denylist (stage1_import + stage2_purge).
 */
export function applyDenylist({
  dir,
  denylist,
  mapping,
  dryRun = false,
  includeStage2 = true,
}) {
  const globs = [
    ...(denylist.stage1_import ?? []),
    ...(includeStage2 ? (denylist.stage2_purge ?? []) : []),
  ];
  const removedPaths = [];
  if (globs.length === 0 || !fs.existsSync(dir)) return removedPaths;

  // Parcours complet des entrées (y compris dossiers ignorés normalement sauf .git/node_modules)
  function visit(currentDir, currentRel) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const absPath = path.join(currentDir, entry.name);
      const relPath = currentRel ? `${currentRel}/${entry.name}` : entry.name;
      const matched = matchesDenylist(relPath, globs);
      if (matched) {
        removedPaths.push(relPath);
        if (!dryRun) {
          fs.rmSync(absPath, { recursive: true, force: true });
        }
        continue;
      }
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        if (!isSkippedDir(entry.name, mapping)) {
          visit(absPath, relPath);
        }
      }
    }
  }

  visit(dir, "");
  return removedPaths;
}

function pruneEmptyDirs(rootDir, mapping, dryRun) {
  function visit(currentDir, currentRel) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        if (isSkippedDir(entry.name, mapping)) continue;
        visit(
          path.join(currentDir, entry.name),
          currentRel ? `${currentRel}/${entry.name}` : entry.name
        );
      }
    }
    if (currentRel && !dryRun) {
      const remaining = fs.readdirSync(currentDir);
      if (remaining.length === 0) {
        fs.rmdirSync(currentDir);
      }
    }
  }
  visit(rootDir, "");
}

/**
 * Exécute la denylist optionnelle puis le renommage contenu + chemins sur un dossier.
 * @param {object} [options]
 * @param {string} [options.dir]
 * @param {string} [options.mappingPath]
 * @param {string} [options.denylistPath]
 * @param {boolean} [options.applyDenylistFlag]
 * @param {boolean} [options.includeStage2]
 * @param {boolean} [options.check]
 */
export function runCodemod({
  dir = "",
  mappingPath = DEFAULT_MAPPING_PATH,
  denylistPath = DEFAULT_DENYLIST_PATH,
  applyDenylistFlag = false,
  includeStage2 = true,
  check = false,
} = {}) {
  const targetDir = path.resolve(dir);
  if (!fs.existsSync(targetDir)) {
    throw new Error(`Répertoire cible introuvable : ${targetDir}`);
  }

  const { mapping, denylist } = loadConfig({ mappingPath, denylistPath });
  const removedPaths = applyDenylistFlag
    ? applyDenylist({
        dir: targetDir,
        denylist,
        mapping,
        dryRun: check,
        includeStage2,
      })
    : [];

  if (applyDenylistFlag && !check && removedPaths.length > 0) {
    pruneEmptyDirs(targetDir, mapping, false);
  }

  const { dirs, files } = walkTree(targetDir, mapping);
  const updatedFiles = [];
  const renamedPaths = [];

  // Phase 1 : contenu des fichiers texte
  for (const file of files) {
    if (file.isSymlink) continue;
    if (isSkippedFile(file.relPath, file.name, mapping)) continue;
    if (isBinaryFile(file.absPath, mapping)) continue;

    const raw = fs.readFileSync(file.absPath);
    // Ignorer tout binaire contenant des octets nuls
    if (raw.includes(0)) continue;

    const original = raw.toString("utf8");
    const transformed = transformContent(original, mapping);
    if (transformed !== original) {
      updatedFiles.push(file.relPath);
      if (!check) {
        fs.writeFileSync(file.absPath, transformed, "utf8");
      }
    }
  }

  // Phase 2 : renommage des fichiers puis des répertoires (du plus profond au plus proche)
  for (const file of files) {
    if (isSkippedFile(file.relPath, file.name, mapping)) continue;
    const nextName = transformSegment(file.name, mapping);
    if (nextName === file.name) continue;
    const nextAbs = path.join(path.dirname(file.absPath), nextName);
    const nextRel = path.posix.join(
      path.posix.dirname(file.relPath) === "."
        ? ""
        : path.posix.dirname(file.relPath),
      nextName
    );
    renamedPaths.push({ from: file.relPath, to: nextRel, type: "file" });
    if (!check) {
      if (fs.existsSync(nextAbs)) {
        throw new Error(
          `Collision de renommage fichier : ${file.relPath} -> ${nextRel} existe déjà`
        );
      }
      fs.renameSync(file.absPath, nextAbs);
    }
  }

  // Tri décroissant de profondeur pour les répertoires
  const sortedDirs = [...dirs].sort(
    (a, b) => b.relPath.split("/").length - a.relPath.split("/").length
  );
  for (const entry of sortedDirs) {
    if (isSkippedFile(entry.relPath, entry.name, mapping)) continue;
    const nextName = transformSegment(entry.name, mapping);
    if (nextName === entry.name) continue;
    const nextAbs = path.join(path.dirname(entry.absPath), nextName);
    const parentRel = path.posix.dirname(entry.relPath);
    const nextRel = parentRel === "." ? nextName : `${parentRel}/${nextName}`;
    renamedPaths.push({ from: entry.relPath, to: nextRel, type: "dir" });
    if (!check) {
      if (fs.existsSync(nextAbs)) {
        throw new Error(
          `Collision de renommage dossier : ${entry.relPath} -> ${nextRel} existe déjà`
        );
      }
      fs.renameSync(entry.absPath, nextAbs);
    }
  }

  const changed =
    removedPaths.length > 0 ||
    updatedFiles.length > 0 ||
    renamedPaths.length > 0;

  return {
    ok: check ? !changed : true,
    dir: targetDir,
    check,
    changed,
    removedPaths,
    updatedFiles,
    renamedPaths,
  };
}

function parseCliArgs(argv) {
  const args = {
    dir: "apps/code",
    mappingPath: DEFAULT_MAPPING_PATH,
    denylistPath: DEFAULT_DENYLIST_PATH,
    applyDenylistFlag: false,
    includeStage2: true,
    check: false,
    json: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dir" && argv[i + 1]) {
      args.dir = argv[++i];
    } else if (arg === "--mapping" && argv[i + 1]) {
      args.mappingPath = argv[++i];
    } else if (arg === "--denylist" && argv[i + 1]) {
      args.denylistPath = argv[++i];
    } else if (arg === "--apply-denylist") {
      args.applyDenylistFlag = true;
    } else if (arg === "--stage1-only") {
      args.includeStage2 = false;
    } else if (arg === "--check") {
      args.check = true;
    } else if (arg === "--json") {
      args.json = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Usage : node tools/mai-rename/codemod.mjs --dir <chemin> [options]",
          "",
          "Options :",
          "  --dir <chemin>       Répertoire cible (défaut : apps/code)",
          "  --mapping <chemin>   Chemin vers mapping.json",
          "  --denylist <chemin>  Chemin vers denylist.json",
          "  --apply-denylist     Supprime aussi les fichiers listés dans denylist.json",
          "  --stage1-only        N'applique que stage1_import lors de --apply-denylist",
          "  --check              Vérifie sans écrire ; code retour 1 si des changements restent",
          "  --json               Sortie structurée JSON",
        ].join("\n")
      );
      process.exit(0);
    } else {
      throw new Error(`Argument non reconnu : ${arg}`);
    }
  }

  return args;
}

const isEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  try {
    const cli = parseCliArgs(process.argv.slice(2));
    const result = runCodemod(cli);
    if (cli.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(
        [
          `[mai-rename] Répertoire : ${result.dir}`,
          `[mai-rename] Mode : ${result.check ? "vérification (--check)" : "application"}`,
          `[mai-rename] Fichiers denylist : ${result.removedPaths.length}`,
          `[mai-rename] Fichiers réécrits : ${result.updatedFiles.length}`,
          `[mai-rename] Chemins renommés : ${result.renamedPaths.length}`,
        ].join("\n")
      );
    }
    if (cli.check && !result.ok) {
      process.exit(1);
    }
  } catch (error) {
    console.error(
      `[mai-rename] Erreur : ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
  }
}
