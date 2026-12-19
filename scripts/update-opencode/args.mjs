/**
 * Analyse des arguments de la synchronisation upstream.
 *
 * Le script garde une interface en ligne de commande stable, mais sépare
 * l'analyse des options de la fusion elle-même. Les valeurs restent en
 * anglais (`ours`, `theirs`, `both`) pour être utilisables en CI ; les alias
 * français sont acceptés par le prompt interactif.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = path.resolve(HERE, "../..");
export const DEFAULT_APP_DIR = path.join(REPO_ROOT, "apps", "code");
export const DEFAULT_UPSTREAM_JSON = path.join(
  DEFAULT_APP_DIR,
  "UPSTREAM.json"
);
export const DEFAULT_DENYLIST = path.join(
  REPO_ROOT,
  "tools",
  "mai-rename",
  "denylist.json"
);
export const DEFAULT_MAPPING = path.join(
  REPO_ROOT,
  "tools",
  "mai-rename",
  "mapping.json"
);

export const DEFAULT_DIFF_LINES = 400;

function readValue(argv, index, prefix) {
  const arg = argv[index];
  if (arg === prefix) {
    if (!argv[index + 1]) {
      throw new Error(`Valeur manquante après ${prefix}.`);
    }
    return { value: argv[index + 1].trim(), next: index + 2 };
  }
  if (arg.startsWith(`${prefix}=`)) {
    return { value: arg.slice(prefix.length + 1).trim(), next: index + 1 };
  }
  return null;
}

function readPositiveInteger(value, option) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 20) {
    throw new Error(`${option} attend un entier supérieur ou égal à 20.`);
  }
  return parsed;
}

export function parseCliArgs(argv) {
  const opts = {
    appDir: DEFAULT_APP_DIR,
    allowDirty: true,
    baseSource: "",
    baseTag: "",
    branch: "",
    checks: false,
    choicesFile: "",
    choose: "",
    diffLines: DEFAULT_DIFF_LINES,
    dryRun: false,
    help: false,
    install: false,
    interactive: null,
    json: false,
    noBranch: false,
    noCommit: true,
    remote: "upstream",
    reportFile: "",
    source: "",
    stage: false,
    target: "",
  };

  for (let i = 0; i < argv.length; ) {
    const arg = argv[i];

    if (arg === "--help" || arg === "-h") {
      opts.help = true;
      i += 1;
      continue;
    }
    if (arg === "--dry-run") {
      opts.dryRun = true;
      i += 1;
      continue;
    }
    if (arg === "--json") {
      opts.json = true;
      i += 1;
      continue;
    }
    if (arg === "--allow-dirty") {
      opts.allowDirty = true;
      i += 1;
      continue;
    }
    if (arg === "--require-clean" || arg === "--no-allow-dirty") {
      opts.allowDirty = false;
      i += 1;
      continue;
    }
    if (arg === "--interactive") {
      opts.interactive = true;
      i += 1;
      continue;
    }
    if (arg === "--no-interactive") {
      opts.interactive = false;
      i += 1;
      continue;
    }
    if (arg === "--no-commit") {
      opts.noCommit = true;
      i += 1;
      continue;
    }
    if (arg === "--no-branch") {
      opts.noBranch = true;
      i += 1;
      continue;
    }
    if (arg === "--checks") {
      opts.checks = true;
      i += 1;
      continue;
    }
    if (arg === "--skip-checks") {
      opts.checks = false;
      i += 1;
      continue;
    }
    if (arg === "--install") {
      opts.install = true;
      i += 1;
      continue;
    }
    if (arg === "--stage") {
      opts.stage = true;
      i += 1;
      continue;
    }

    const target = readValue(argv, i, "--target");
    if (target) {
      opts.target = target.value;
      i = target.next;
      continue;
    }
    const source = readValue(argv, i, "--source");
    if (source) {
      opts.source = source.value;
      i = source.next;
      continue;
    }
    const baseTag = readValue(argv, i, "--base-tag");
    if (baseTag) {
      opts.baseTag = baseTag.value;
      i = baseTag.next;
      continue;
    }
    const baseSource = readValue(argv, i, "--base-source");
    if (baseSource) {
      opts.baseSource = baseSource.value;
      i = baseSource.next;
      continue;
    }
    const branch = readValue(argv, i, "--branch");
    if (branch) {
      opts.branch = branch.value;
      i = branch.next;
      continue;
    }
    const appDir = readValue(argv, i, "--app-dir");
    if (appDir) {
      opts.appDir = path.resolve(appDir.value);
      i = appDir.next;
      continue;
    }
    const reportFile = readValue(argv, i, "--report-file");
    if (reportFile) {
      opts.reportFile = path.resolve(reportFile.value);
      i = reportFile.next;
      continue;
    }
    const remote = readValue(argv, i, "--remote");
    if (remote) {
      opts.remote = remote.value;
      i = remote.next;
      continue;
    }
    const choose = readValue(argv, i, "--choose");
    if (choose) {
      opts.choose = choose.value;
      i = choose.next;
      continue;
    }
    const choices = readValue(argv, i, "--choices");
    if (choices) {
      opts.choicesFile = path.resolve(choices.value);
      i = choices.next;
      continue;
    }
    const diffLines = readValue(argv, i, "--diff-lines");
    if (diffLines) {
      opts.diffLines = readPositiveInteger(diffLines.value, "--diff-lines");
      i = diffLines.next;
      continue;
    }

    throw new Error(`Argument non reconnu : ${arg}`);
  }

  return opts;
}

export function formatHelp() {
  return [
    "Usage : node scripts/update-opencode.mjs [options]",
    "",
    "Options :",
    "  --target <tag|commit>    Cible. Défaut : dernière version stable, avec menu si terminal.",
    "                           `latest` et `stable` sélectionnent cette dernière version.",
    "  --remote <nom>           Remote Git amont (défaut : upstream).",
    "  --source <url|chemin>    Surcharge l'URL du remote, pour les tests.",
    "  --base-tag <tag>         Version de départ (défaut : UPSTREAM.json).",
    "  --base-source <url>      Source de la version de départ.",
    "  --branch <nom>           Branche cible (défaut : chore/mai-upstream-<version>, créée si l'arbre est propre).",
    "  --no-branch              Ne pas créer ni changer de branche.",
    "  --allow-dirty            Autorise l'écriture sur un arbre sale (actif par défaut, crée une sauvegarde).",
    "  --require-clean          Refuse l'écriture si l'arbre cible contient des modifications locales.",
    "  --dry-run                Simule sans modifier le dépôt.",
    "  --json                   Sortie JSON structurée pour la CI.",
    "  --report-file <chemin>   Écrit le rapport JSON dans un fichier.",
    "  --choose <choix>         ours|theirs|both pour tous les conflits.",
    '  --choices <fichier>      JSON { "chemin": "ours|theirs|both" } par fichier.',
    "  --interactive            Force le menu de version (si --target absent) et le prompt par conflit.",
    "  --no-interactive         Aucun prompt : choisit la dernière version stable et échoue sur conflit non résolu.",
    "  --diff-lines <n>         Nombre de lignes de diff affichées (défaut : 400).",
    "  --checks                 Lance pnpm --dir apps/code run typecheck après écriture (désactivé par défaut).",
    "  --skip-checks            Ignore le typecheck final (comportement par défaut).",
    "  --install                Lance pnpm install si package.json change (désactivé par défaut).",
    "  --stage                  git add des fichiers écrits, sans commit.",
    "  --no-commit              Accepté et toujours vrai : le script ne commit jamais.",
    "  --app-dir <chemin>       Dossier du fork (défaut : apps/code).",
    "  --help                   Affiche cette aide.",
  ].join("\n");
}
