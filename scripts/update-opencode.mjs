#!/usr/bin/env node

/**
 * Synchronisation upstream OpenCode → mAI Code.
 *
 * Le script reste le point d'entrée stable. Il délègue l'analyse des options,
 * la récupération Git, la fusion, la résolution des conflits et les rapports
 * aux modules de `scripts/update-opencode/`.
 *
 * Comportement :
 *  - Sans `--target`, choisit la dernière version stable ; menu si terminal.
 *  - `--target latest` et `--target stable` sont acceptés.
 *  - Aucun commit, aucun push, `--no-commit` toujours vrai.
 *  - En conflit non résolu : échec propre, aucune écriture du dépôt.
 *  - `--dry-run` ne modifie jamais le dépôt.
 */

import path from "node:path";
import { pathToFileURL } from "node:url";
import { formatHelp, parseCliArgs } from "./update-opencode/args.mjs";
import { runUpstreamSync } from "./update-opencode/index.mjs";
import { formatFrenchReport } from "./update-opencode/report.mjs";

export { parseCliArgs, runUpstreamSync };

const isEntrypoint =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(formatHelp());
      process.exit(0);
    }
    const report = await runUpstreamSync(opts);
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatFrenchReport(report));
    }

    if (report.cancelled) {
      process.exit(0);
    }
    if (report.aborted || (report.unresolved.length > 0 && !report.dryRun)) {
      process.exit(2);
    }
    if (report.checks && report.checks.typecheckPassed === false) {
      process.exit(1);
    }
    if (!report.ok && !report.dryRun) {
      process.exit(1);
    }
  } catch (error) {
    console.error(
      `[update-opencode] ERREUR : ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
  }
}
