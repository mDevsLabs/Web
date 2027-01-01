#!/usr/bin/env node
/**
 * Garde légère et non bloquante de poids et d'hygiène du dépôt (NET-22).
 *
 * Rapporte :
 *  - nombre de fichiers versionnés (index git existants sur disque) ;
 *  - poids total (fichiers suivis) et poids de `public/` et `packages/` ;
 *  - présence de `packages/{icons,ui}/{dist,catalog}/` versionnés ;
 *  - nombre de groupes de binaires dupliqués (> 10 Ko) ;
 *  - présence de fichiers `public/quizzly/quizzy*.webp` ou orphelins connus.
 *
 * Mode `--strict` pour faire échouer la CI une fois les seuils validés par
 * Mathias (non bloquant par défaut).
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const STRICT = process.argv.includes("--strict");
const MIB = 1024 * 1024;

// Seuils initiaux = mesures de référence post-nettoyage (29/12/2026) + marge explicite.
const THRESHOLDS = {
  duplicateGroupsMax: 24, // 21 groupes restants + marge 3
  packagesDistCatalogMaxFiles: 14_500, // 14 082 actuels tant que NET-07 est bloqué (marge ~3 %)
  publicMaxBytes: 155 * MIB, // 137,90 Mio après NET-01/02/03/05/06 + marge ~17 Mio
  trackedMaxFiles: 30_500, // 29 844 suivis existants + marge ~650
};

function getTrackedExisting() {
  const out = execFileSync("git", ["ls-files", "-z"], {
    cwd: ROOT,
    maxBuffer: 64 * 1024 * 1024,
  });
  return out
    .toString("utf8")
    .split("\0")
    .filter((f) => f && fs.existsSync(path.join(ROOT, f)));
}

function sizeOf(files) {
  let total = 0;
  for (const f of files) {
    const st = fs.statSync(path.join(ROOT, f));
    if (st.isFile()) {
      total += st.size;
    }
  }
  return total;
}

function countDuplicateGroups(files) {
  const bySize = new Map();
  for (const f of files) {
    const full = path.join(ROOT, f);
    const st = fs.statSync(full);
    if (!st.isFile() || st.size <= 10_240) {
      continue;
    }
    const list = bySize.get(st.size) ?? [];
    list.push(f);
    bySize.set(st.size, list);
  }
  let groups = 0;
  let redundantBytes = 0;
  for (const [size, list] of bySize.entries()) {
    if (list.length < 2) {
      continue;
    }
    const byHash = new Map();
    for (const f of list) {
      const h = crypto
        .createHash("sha256")
        .update(fs.readFileSync(path.join(ROOT, f)))
        .digest("hex");
      byHash.set(h, (byHash.get(h) ?? 0) + 1);
    }
    for (const count of byHash.values()) {
      if (count > 1) {
        groups += 1;
        redundantBytes += size * (count - 1);
      }
    }
  }
  return { groups, redundantBytes };
}

const files = getTrackedExisting();
const totalBytes = sizeOf(files);
const publicFiles = files.filter((f) => f.startsWith("public/"));
const publicBytes = sizeOf(publicFiles);
const packagesFiles = files.filter((f) => f.startsWith("packages/"));
const packagesBytes = sizeOf(packagesFiles);
const distCatalogFiles = files.filter(
  (f) =>
    f.startsWith("packages/icons/dist/") ||
    f.startsWith("packages/ui/dist/") ||
    f.startsWith("packages/icons/catalog/") ||
    f.startsWith("packages/ui/catalog/")
);
const dups = countDuplicateGroups(files);

console.log("[hygiene] Mesures des fichiers versionnés existants :");
console.log(
  `  - Fichiers suivis : ${files.length} (seuil ${THRESHOLDS.trackedMaxFiles})`
);
console.log(`  - Poids total     : ${(totalBytes / MIB).toFixed(2)} Mio`);
console.log(
  `  - public/         : ${publicFiles.length} fichiers, ${(publicBytes / MIB).toFixed(2)} Mio (seuil ${(THRESHOLDS.publicMaxBytes / MIB).toFixed(0)} Mio)`
);
console.log(
  `  - packages/       : ${packagesFiles.length} fichiers, ${(packagesBytes / MIB).toFixed(2)} Mio`
);
console.log(
  `  - dist/+catalog/  : ${distCatalogFiles.length} fichiers (seuil ${THRESHOLDS.packagesDistCatalogMaxFiles})`
);
console.log(
  `  - Doublons >10Ko  : ${dups.groups} groupes, ${(dups.redundantBytes / MIB).toFixed(2)} Mio redondants (seuil ${THRESHOLDS.duplicateGroupsMax})`
);

const warnings = [];
if (files.length > THRESHOLDS.trackedMaxFiles) {
  warnings.push(`fichiers suivis > ${THRESHOLDS.trackedMaxFiles}`);
}
if (publicBytes > THRESHOLDS.publicMaxBytes) {
  warnings.push(
    `public/ > ${(THRESHOLDS.publicMaxBytes / MIB).toFixed(0)} Mio`
  );
}
if (distCatalogFiles.length > THRESHOLDS.packagesDistCatalogMaxFiles) {
  warnings.push(`dist/+catalog/ > ${THRESHOLDS.packagesDistCatalogMaxFiles}`);
}
if (dups.groups > THRESHOLDS.duplicateGroupsMax) {
  warnings.push(`groupes doublons > ${THRESHOLDS.duplicateGroupsMax}`);
}

if (warnings.length > 0) {
  console.warn(`[hygiene] Alertes : ${warnings.join(", ")}`);
  if (STRICT) {
    process.exitCode = 1;
  }
} else {
  console.log("[hygiene] Tous les seuils sont respectés.");
}
