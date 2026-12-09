#!/usr/bin/env node
/**
 * AUDIT DE SÉCURITÉ DES SOUS-APPLICATIONS.
 *
 * `pnpm audit` à la racine ne regarde QUE le lockfile racine. Les six
 * sous-applications (`apps/blackline`, `apps/coder`, `apps/desktop`,
 * `apps/mobile`, `apps/site`, `apps/vibe`) ont chacune leur `pnpm-lock.yaml` :
 * une vulnérabilité haute dans l'une d'elles n'apparaissait nulle part dans
 * l'audit hebdomadaire.
 *
 * Le script découvre les lockfiles au lieu de les coder en dur — une septième
 * sous-application sera couverte sans modification du workflow.
 *
 *   node scripts/audit-sub-apps.mjs            # audite chaque sous-application
 *   node scripts/audit-sub-apps.mjs --dry-run  # liste les applications couvertes
 *
 * `pnpm audit` lit le lockfile : aucun `pnpm install` par sous-application
 * n'est nécessaire.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";

/** Dossiers `apps/*` portant leur propre lockfile. */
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
    console.log("Aucune sous-application avec pnpm-lock.yaml.");
  } else {
    console.log(`${apps.length} sous-application(s) couverte(s) :`);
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
    // Un code non nul signifie « vulnérabilités hautes trouvées » ou une
    // erreur réseau : dans les deux cas l'audit ne doit pas être silencieux.
    failed = true;
  }
}

process.exit(failed ? 1 : 0);
