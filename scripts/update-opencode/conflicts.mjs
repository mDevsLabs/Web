/**
 * Résolution des conflits : choix par fichier, diff visible et écriture.
 *
 * Le prompt est volontairement sans dépendance externe. Les décisions peuvent
 * venir d'un fichier JSON, d'une option globale ou du terminal, ce qui permet
 * d'utiliser le même code en CI et en local.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { runCommand } from "./git.mjs";

const ALIASES = new Map([
  ["ours", "ours"],
  ["o", "ours"],
  ["moi", "ours"],
  ["theirs", "theirs"],
  ["e", "theirs"],
  ["eux", "theirs"],
  ["both", "both"],
  ["b", "both"],
  ["deux", "both"],
  ["les-deux", "both"],
  ["lesdeux", "both"],
  ["two", "both"],
]);

export function normalizeChoice(value) {
  if (typeof value !== "string") return null;
  const key = value
    .trim()
    .toLowerCase()
    .replaceAll("_", "-")
    .replace(/\s+/g, "-");
  return ALIASES.get(key) ?? null;
}

function normalizeRelPath(value) {
  return value.replaceAll("\\", "/").replace(/^\.\//, "");
}

export function parseChoicesFile(filePath) {
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(
      'Le fichier --choices doit contenir un objet { "chemin": "ours|theirs|both" }.'
    );
  }
  const choices = new Map();
  for (const [file, value] of Object.entries(raw)) {
    const choice = normalizeChoice(value);
    if (!choice) {
      throw new Error(
        `Choix invalide pour '${file}' : ${String(value)}. Valeurs acceptées : ours, theirs, both.`
      );
    }
    choices.set(normalizeRelPath(file), choice);
  }
  return choices;
}

export function validateChoices(choices, conflicts) {
  if (!choices) return;
  const known = new Set(conflicts.map((conflict) => conflict.file));
  for (const file of choices.keys()) {
    if (!known.has(file)) {
      throw new Error(
        `Choix fourni pour un fichier sans conflit : ${file}. Retirez-le du fichier --choices.`
      );
    }
  }
}

function ensureTrailingNewline(value) {
  if (value.length === 0) return "";
  return value.endsWith("\n") ? value : `${value}\n`;
}

export function buildConflictMarkers({
  file,
  oursBuf,
  theirsBuf,
  targetLabel,
}) {
  const ours = ensureTrailingNewline(oursBuf?.toString("utf8") ?? "");
  const theirs = ensureTrailingNewline(theirsBuf?.toString("utf8") ?? "");
  const upstream = targetLabel ? ` (upstream ${targetLabel})` : "";
  // Les contenus sont conservés OCTET POUR OCTET, espaces de fin compris :
  // `trimEnd()` retirait ces espaces et la dernière ligne vide de la version.
  return Buffer.from(
    `<<<<<<< moi (mAI) — ${file}\n${ours}=======\n${theirs}>>>>>>> eux${upstream}\n`,
    "utf8"
  );
}

function writeTemp(buffer, dir, name) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, buffer ?? Buffer.alloc(0));
  return file;
}

export function renderDiff(conflict, { color = false, maxLines = 400 } = {}) {
  if (conflict.isBinary) {
    const oursSize = conflict.oursBuf?.length ?? 0;
    const theirsSize = conflict.theirsBuf?.length ?? 0;
    return [
      `[binaire] moi : ${oursSize} octets ; eux : ${theirsSize} octets`,
      "Le diff textuel n'est pas disponible pour ce fichier.",
    ].join("\n");
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mai-conflict-diff-"));
  try {
    const oursPath = writeTemp(
      conflict.hasOurs ? conflict.oursBuf : Buffer.alloc(0),
      tmp,
      "ours"
    );
    const theirsPath = writeTemp(
      conflict.hasTheirs ? conflict.theirsBuf : Buffer.alloc(0),
      tmp,
      "theirs"
    );
    const oursLabel = `moi/${conflict.file}${conflict.hasOurs ? "" : " (absent)"}`;
    const theirsLabel = `eux/${conflict.file}${conflict.hasTheirs ? "" : " (absent)"}`;
    const res = runCommand(
      "git",
      [
        "diff",
        "--no-index",
        `--color=${color ? "always" : "never"}`,
        "--label",
        oursLabel,
        "--label",
        theirsLabel,
        oursPath,
        theirsPath,
      ],
      tmp
    );
    let text = res.stdout || res.stderr || "";
    if (!text.trim()) text = "(aucune différence textuelle)";
    if (Number.isFinite(maxLines) && maxLines > 0) {
      const lines = text.split("\n");
      if (lines.length > maxLines) {
        text = `${lines.slice(0, maxLines).join("\n")}\n… ${lines.length - maxLines} lignes masquées (d pour tout voir)`;
      }
    }
    return text.trimEnd();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export function applyResolution({ conflict, choice, stageOutDir }) {
  const dst = path.join(stageOutDir, conflict.file);
  if (choice === "ours") {
    if (conflict.hasOurs) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, conflict.oursBuf);
      return { deleted: false };
    }
    fs.rmSync(dst, { force: true });
    return { deleted: true };
  }
  if (choice === "theirs") {
    if (conflict.hasTheirs) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, conflict.theirsBuf);
      return { deleted: false };
    }
    fs.rmSync(dst, { force: true });
    return { deleted: true };
  }
  if (choice === "both") {
    if (!conflict.canTakeBoth) {
      throw new Error(
        `« Les deux » n'est pas disponible pour ${conflict.file} : une des deux versions n'a pas de contenu texte.`
      );
    }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(
      dst,
      buildConflictMarkers({
        file: conflict.file,
        oursBuf: conflict.oursBuf,
        theirsBuf: conflict.theirsBuf,
        targetLabel: conflict.targetLabel,
      })
    );
    return { deleted: false };
  }
  throw new Error(`Choix inconnu : ${choice}`);
}

export async function askConflict({
  conflict,
  input = process.stdin,
  output = process.stderr,
  diffLines = 400,
}) {
  const rl = createInterface({ input, output, terminal: true });
  const color = Boolean(output.isTTY) && !process.env.NO_COLOR;
  const both = conflict.canTakeBoth;
  try {
    output.write(
      `\n=== ${conflict.file} — ${conflict.kind} ===\n${conflict.reason}\n`
    );
    output.write(`${renderDiff(conflict, { color, maxLines: diffLines })}\n`);
    while (true) {
      const choices = both
        ? "[o] moi, [e] eux, [b] les deux, [d] revoir, [s] sauter, [q] quitter"
        : "[o] moi, [e] eux, [d] revoir, [s] sauter, [q] quitter";
      const answer = (await rl.question(`Choix ${choices} : `))
        .trim()
        .toLowerCase();
      if (!answer) continue;
      const choice = normalizeChoice(answer);
      if (choice) {
        if (choice === "both" && !both) {
          output.write("« Les deux » n'est pas disponible pour ce conflit.\n");
          continue;
        }
        return choice;
      }
      if (answer === "d" || answer === "diff" || answer === "revoir") {
        output.write(
          `${renderDiff(conflict, { color, maxLines: Number.POSITIVE_INFINITY })}\n`
        );
        continue;
      }
      if (answer === "s" || answer === "skip" || answer === "sauter") {
        return "skip";
      }
      if (answer === "q" || answer === "quit" || answer === "quitter") {
        return "quit";
      }
      output.write("Réponse inconnue.\n");
    }
  } catch {
    // Ctrl-C ou fin de flux : on quitte sans écrire le dépôt.
    return "quit";
  } finally {
    rl.close();
  }
}

export async function resolveConflicts({
  conflicts,
  choices,
  choose,
  interactive,
  stageOutDir,
  input = process.stdin,
  output = process.stderr,
  diffLines = 400,
}) {
  validateChoices(choices, conflicts);
  const globalChoice = choose ? normalizeChoice(choose) : "";
  if (choose && !globalChoice) {
    throw new Error(
      `Choix global invalide : ${choose}. Valeurs acceptées : ours, theirs, both.`
    );
  }

  const resolutions = [];
  const unresolved = [];

  for (let index = 0; index < conflicts.length; index += 1) {
    const conflict = conflicts[index];
    const fromFile = choices?.get(conflict.file);
    let source = fromFile ? "file" : globalChoice ? "cli" : "";
    let choice = fromFile || globalChoice;

    if (!choice) {
      if (!interactive) {
        unresolved.push(conflict.file);
        continue;
      }
      const answer = await askConflict({
        conflict,
        input,
        output,
        diffLines,
      });
      if (answer === "quit") {
        for (const remaining of conflicts.slice(index)) {
          unresolved.push(remaining.file);
        }
        return { resolutions, unresolved, quit: true };
      }
      if (answer === "skip") {
        unresolved.push(conflict.file);
        continue;
      }
      choice = answer;
      source = "interactive";
    }

    if (choice === "both" && !conflict.canTakeBoth) {
      throw new Error(
        `« Les deux » n'est pas disponible pour ${conflict.file} : une des deux versions n'a pas de contenu texte.`
      );
    }

    const applied = applyResolution({
      conflict,
      choice,
      stageOutDir,
    });
    resolutions.push({
      file: conflict.file,
      kind: conflict.kind,
      choice,
      source,
      deleted: applied.deleted,
    });
  }

  return { resolutions, unresolved, quit: false };
}
