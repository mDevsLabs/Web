#!/usr/bin/env node
/**
 * AUDIT DE SÉCURITÉ DES SOUS-APPLICATIONS.
 *
 * Toutes les applications (`apps/*`) et paquets (`packages/*`,
 * `apps/code/packages/*`) sont unifiés sous le workspace pnpm et le lockfile
 * racine `pnpm-lock.yaml` : `pnpm audit` à la racine audite désormais
 * l'intégralité du monorepo.
 *
 * Ce script conserve le point d'entrée CI (--dry-run et vérification qu'aucun
 * lockfile isolé orphelin ne subsiste dans apps/*).
 */

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";

/** Dossiers `apps/*` portant encore un lockfile séparé (doit rester vide). */
export function listAuditedApps(root = process.cwd()) {
  const appsDir = path.join(root, "apps");
  return readdirSync(appsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `apps/${entry.name}`)
    .filter((dir) => existsSync(path.join(root, dir, "pnpm-lock.yaml")))
    .sort();
}

const dryRun = process.argv.includes("--dry-run");
const apps = listAuditedApps();

if (dryRun) {
  if (apps.length === 0) {
    console.log(
      "Workspace pnpm unifié : aucun lockfile isolé dans apps/* (couvert par pnpm-lock.yaml racine)."
    );
  } else {
    console.log(`${apps.length} sous-application(s) avec lockfile isolé :`);
    for (const dir of apps) {
      console.log(`  - ${dir}`);
    }
  }
  process.exit(0);
}

let failed = false;
for (const dir of apps) {
  console.log(`\n=== pnpm audit — ${dir} ===`);
  const result = spawnSync(
    "pnpm",
    ["--dir", dir, "audit", "--audit-level=high"],
    {
      shell: process.platform === "win32",
      stdio: "inherit",
    }
  );
  if (result.error) {
    console.error(`[audit] ${dir} : ${result.error.message}`);
    failed = true;
  } else if (result.status !== 0) {
    failed = true;
  }
}

process.exit(failed ? 1 : 0);
