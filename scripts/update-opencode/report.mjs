/**
 * Rapports de synchronisation, en français et en JSON.
 */

import fs from "node:fs";
import path from "node:path";

function shortSha(sha) {
  return typeof sha === "string" ? sha.slice(0, 12) : "inconnu";
}

export function formatFrenchReport(report) {
  if (report.cancelled) {
    return "Synchronisation annulée. Aucune écriture.";
  }
  if (report.upToDate) {
    return [
      `=== Synchronisation upstream OpenCode → mAI Code (${report.dryRun ? "DRY-RUN" : "ÉCRITURE"}) ===`,
      `Source            : ${report.source}`,
      `Version départ    : ${report.from.tag ?? "?"} (${shortSha(report.from.commit)})`,
      `Version cible     : ${report.to.tag} (${shortSha(report.to.commit)})`,
      "Résultat          : DÉJÀ À JOUR, aucune écriture.",
    ].join("\n");
  }

  const lines = [
    `=== Rapport de synchronisation upstream OpenCode → mAI Code (${report.dryRun ? "DRY-RUN" : "ÉCRITURE"}) ===`,
    `Source            : ${report.source}`,
    `Remote            : ${report.remote ?? "upstream"}`,
    `Version départ    : ${report.from.tag ?? "?"} (${shortSha(report.from.commit)})`,
    `Version cible     : ${report.to.tag} (${shortSha(report.to.commit)})`,
    `Branche prévue    : ${report.branch}`,
    `Branche utilisée  : ${report.branchUsed || "aucune (dry-run, --no-branch ou arbre sale)"}`,
    `Codemod idempotent: ${report.codemodIdempotent ? "OUI" : "NON"}`,
    `Fichiers ajoutés  : ${report.summary.addedCount}`,
    `Fichiers modifiés : ${report.summary.modifiedCount} (dont ${report.summary.autoResolvedCount} résolus automatiquement)`,
    `Fichiers supprimés: ${report.summary.deletedCount}`,
    `Conflits          : ${report.summary.conflictCount}`,
    `Résolus           : ${report.summary.resolvedCount}`,
    `Non résolus       : ${report.summary.unresolvedCount}`,
  ];

  if (report.backupPatch) {
    lines.push(`Sauvegarde locale : ${report.backupPatch}`);
  }
  if (report.installCommand) {
    lines.push(`Installation      : ${report.installCommand}`);
  }

  if (report.resolutions.length > 0) {
    lines.push("", "--- Choix appliqués ---");
    for (const resolution of report.resolutions) {
      lines.push(
        `- ${resolution.file} : ${resolution.choice} (${resolution.source}, ${resolution.kind})`
      );
    }
  }

  if (report.conflicts.length > 0) {
    lines.push("", "--- Conflits à trancher ---");
    for (const conflict of report.conflicts) {
      lines.push(
        `- ${conflict.file} [${conflict.kind}] : ${conflict.reason} → ${conflict.resolution}`
      );
    }
  }

  if (report.unresolved.length > 0) {
    lines.push("", "--- Conflits non résolus ---");
    for (const file of report.unresolved) lines.push(`- ${file}`);
    lines.push(
      "",
      "Aucune écriture n'a été faite. Relance avec --interactive, --choose ou --choices."
    );
  }

  if (report.warnings?.length > 0) {
    lines.push("", "--- Avertissements ---");
    for (const warning of report.warnings) lines.push(`- ${warning}`);
  }

  return lines.join("\n");
}

export function writeReportFile(filePath, report) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}
