#!/usr/bin/env node

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Familles de couleurs Tailwind brutes interdites dans le code hôte afin de
 * garantir l'interface achromatique par défaut et les 4 tokens sémantiques
 * (`success`, `warning`, `info`, `destructive`) + tokens dédiés (`ghost`,
 * `tier-*`, `studio-cta-*`, `chart-*`) définis dans `app/globals.css`.
 */
export const FORBIDDEN_COLOR_PATTERN =
  /\b(?:bg|text|border|ring|from|to|via|stroke|fill|accent|decoration|outline|shadow|divide|caret|placeholder)-(?:emerald|amber|sky|violet|purple|rose|indigo|teal|cyan|pink)-(?:[0-9]{2,3})/g;

/** Dossiers racine inspectés par le garde-fou design system. */
export const AUDIT_ROOT_DIRS = ["app", "components", "lib", "hooks"];

/**
 * Sous-arborescences autonomes (possédant leur propre thème racine ou étant des
 * primitives UI vendored) exclues de l'audit hôte mAI.
 */
export const EXCLUDED_DIR_NAMES = new Set([
  "vibe",
  "site",
  "blackline",
  "quizzly",
  "ui",
  "ai-elements",
  "elements",
  "node_modules",
  ".next",
  ".git",
]);

/** Exceptions explicitement autorisées par l'architecture I-13. */
export const WHITELISTED_COLOR_FILES = new Set([
  "app/globals.css",
  "components/chat/weather.tsx",
  "components/agents/agent-presets.ts",
  "components/agents/agent-icon.tsx",
  // Variante `variant="site"` portée exclusivement sur `.site-root` (sans jetons hôte).
  "lib/ai/model-selector/recommended-badge.tsx",
]);

function walkSourceFiles(dirPath, collected = []) {
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIR_NAMES.has(entry.name)) {
        walkSourceFiles(join(dirPath, entry.name), collected);
      }
      continue;
    }
    if (/\.(ts|tsx|css)$/.test(entry.name)) {
      collected.push(join(dirPath, entry.name));
    }
  }
  return collected;
}

export function isWhitelistedColorFile(relPath) {
  const normalized = relPath.replaceAll("\\", "/");
  if (WHITELISTED_COLOR_FILES.has(normalized)) {
    return true;
  }
  // Logos de marques des connecteurs / plugins.
  if (
    normalized.startsWith("lib/plugins/") &&
    normalized.includes("logo")
  ) {
    return true;
  }
  return false;
}

export function auditDesignColors(repoRoot = process.cwd()) {
  const root = resolve(repoRoot);
  const files = AUDIT_ROOT_DIRS.flatMap((dir) => {
    try {
      return walkSourceFiles(join(root, dir));
    } catch {
      return [];
    }
  }).sort();

  const violations = [];
  const whitelisted = [];

  for (const absPath of files) {
    const relPath = relative(root, absPath).replaceAll("\\", "/");
    const content = readFileSync(absPath, "utf8");
    const lines = content.split("\n");
    const matches = [];

    for (let index = 0; index < lines.length; index += 1) {
      const lineMatches = lines[index].match(FORBIDDEN_COLOR_PATTERN);
      if (lineMatches && lineMatches.length > 0) {
        for (const token of lineMatches) {
          matches.push({ line: index + 1, token });
        }
      }
    }

    if (matches.length === 0) {
      continue;
    }

    if (isWhitelistedColorFile(relPath)) {
      whitelisted.push({ count: matches.length, file: relPath, matches });
    } else {
      violations.push({ count: matches.length, file: relPath, matches });
    }
  }

  return {
    scannedFiles: files.length,
    totalWhitelisted: whitelisted.reduce((acc, item) => acc + item.count, 0),
    totalViolations: violations.reduce((acc, item) => acc + item.count, 0),
    violations,
    whitelisted,
  };
}

const isDirectExecution =
  typeof process.argv[1] === "string" &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const report = auditDesignColors();
  for (const item of report.whitelisted) {
    console.log(
      `[WHITELIST] ${String(item.count).padStart(3)} ${item.file}`
    );
  }
  for (const item of report.violations) {
    console.log(
      `[VIOLATION] ${String(item.count).padStart(3)} ${item.file}`
    );
  }
  console.log(
    `Analysés : ${report.scannedFiles} fichiers | Whitelistés : ${report.totalWhitelisted} | Violations : ${report.totalViolations} (${report.violations.length} fichiers)`
  );
  if (report.totalViolations > 0) {
    process.exitCode = 1;
  }
}
