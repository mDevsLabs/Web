/**
 * Versions upstream et choix interactif.
 *
 * Le script ne devine jamais « la dernière version » : il lit les tags du
 * remote, garde les versions stables `vX.Y.Z`, les trie numériquement, puis
 * propose la plus récente. Le menu reste dans ce module pour être testable
 * sans lancer Git ni la fusion.
 */

import { createInterface } from "node:readline/promises";

const STABLE_TAG = /^v?(\d+)\.(\d+)\.(\d+)$/;
const SAFE_REF = /^[A-Za-z0-9._/-]+$/;

/**
 * Transforme la sortie de `git ls-remote --tags --refs` en versions stables.
 * Les tags `vscode-v*` et les préversions sont ignorés : ils ne représentent
 * pas une version du moteur OpenCode.
 */
export function parseRemoteTags(output) {
  const byTag = new Map();
  for (const line of String(output ?? "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [commit, ref] = trimmed.split(/\s+/);
    if (!commit || !ref?.startsWith("refs/tags/")) continue;
    const tag = ref.slice("refs/tags/".length);
    const match = STABLE_TAG.exec(tag);
    if (!match) continue;
    byTag.set(tag, {
      commit,
      tag,
      version: [Number(match[1]), Number(match[2]), Number(match[3])],
    });
  }
  return [...byTag.values()];
}

/** Compare deux versions stables, du plus ancien au plus récent. */
export function compareVersions(a, b) {
  for (let index = 0; index < 3; index += 1) {
    if (a.version[index] !== b.version[index]) {
      return a.version[index] - b.version[index];
    }
  }
  return 0;
}

/** Trie une liste de versions de la plus récente à la plus ancienne. */
export function sortVersions(versions) {
  return [...versions].sort((a, b) => compareVersions(b, a));
}

/** Dernière version stable, ou `null` si le remote n'en expose aucune. */
export function latestStable(versions) {
  return sortVersions(versions)[0] ?? null;
}

/** Vrai si le tag ET le commit correspondent déjà à UPSTREAM.json. */
export function isSameImport(entry, meta) {
  if (!entry || !meta) return false;
  if (entry.tag !== meta.tag) return false;
  if (!meta.commit || !entry.commit) return true;
  return entry.commit.toLowerCase() === String(meta.commit).toLowerCase();
}

function noteFor(entry, current) {
  if (isSameImport(entry, current)) return " (déjà importée)";
  if (entry.tag === current?.tag) return " (même tag, commit différent)";
  return "";
}

/**
 * Menu de choix de la cible. Retourne un tag, `main`, une référence saisie,
 * ou `null` si l'utilisateur quitte.
 */
export async function chooseTarget({
  versions,
  current,
  input = process.stdin,
  output = process.stdout,
}) {
  const choices = sortVersions(versions).slice(0, 12);
  if (choices.length === 0) return null;

  const rl = createInterface({ input, output });
  try {
    output.write(
      `\nDernière version stable : ${choices[0].tag}${noteFor(choices[0], current)}\n`
    );
    output.write("Choisir une cible :\n");
    for (let index = 0; index < choices.length; index += 1) {
      const entry = choices[index];
      output.write(`  ${index + 1}. ${entry.tag}${noteFor(entry, current)}\n`);
    }
    output.write(
      "  m. main (développement)\n  s. saisir un tag ou un commit\n  q. quitter\n"
    );

    while (true) {
      const answer = (await rl.question("Cible [1] : ")).trim();
      if (!answer) return choices[0].tag;
      const lower = answer.toLowerCase();
      if (lower === "q" || lower === "quitter") return null;
      if (lower === "m" || lower === "main") return "main";
      if (lower === "s" || lower === "saisir") {
        const custom = (await rl.question("Tag ou commit : ")).trim();
        if (custom) return custom;
        continue;
      }
      const index = Number.parseInt(answer, 10);
      if (Number.isInteger(index) && index >= 1 && index <= choices.length) {
        return choices[index - 1].tag;
      }
      if (SAFE_REF.test(answer)) return answer;
      output.write("Choix invalide.\n");
    }
  } finally {
    rl.close();
  }
}

/**
 * Menu du mode d'application. Le mode écriture n'est proposé que si l'arbre
 * et la branche le permettent ; le défaut reste la simulation.
 */
export async function chooseMode({
  canWrite,
  input = process.stdin,
  output = process.stdout,
}) {
  const rl = createInterface({ input, output });
  try {
    output.write(
      "\nMode :\n  1. Simulation (dry-run, aucune écriture)\n  2. Appliquer sur une branche dédiée\n  3. Quitter\n"
    );
    if (!canWrite) {
      output.write(
        "  (2 indisponible : arbre sale sans --allow-dirty, ou --no-branch sur main/canary)\n"
      );
    }

    while (true) {
      const answer = (await rl.question("Mode [1] : ")).trim().toLowerCase();
      if (!answer || answer === "1" || answer === "d" || answer === "dry-run") {
        return "dry-run";
      }
      if (answer === "2" || answer === "a" || answer === "apply") {
        if (!canWrite) {
          output.write("Écriture indisponible pour cette exécution.\n");
          continue;
        }
        return "apply";
      }
      if (answer === "3" || answer === "q" || answer === "quitter") {
        return "quit";
      }
      output.write("Choix invalide.\n");
    }
  } finally {
    rl.close();
  }
}
