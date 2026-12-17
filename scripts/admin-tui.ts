import { stdin, stdout } from "node:process";
import { emitKeypressEvents, type Key } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * Primitives d'interface terminal Noir & Blanc minimaliste pour `scripts/admin.ts`.
 * Respecte `NO_COLOR`, `TERM=dumb`, `MAI_NO_ANIMATION=1` et `MAI_REDUCE_MOTION=1`.
 */

export function isTtyInteractive(): boolean {
  return Boolean(
    stdin.isTTY &&
      stdout.isTTY &&
      process.env.TERM !== "dumb" &&
      process.env.NO_COLOR === undefined
  );
}

export function ansiColorsEnabled(): boolean {
  return Boolean(
    stdout.isTTY &&
      process.env.TERM !== "dumb" &&
      process.env.NO_COLOR === undefined
  );
}

export const tui = {
  bold: (s: string) => (ansiColorsEnabled() ? `\x1b[1m${s}\x1b[0m` : s),
  dim: (s: string) => (ansiColorsEnabled() ? `\x1b[2m${s}\x1b[0m` : s),
  invert: (s: string) =>
    ansiColorsEnabled() ? `\x1b[7;1m${s}\x1b[0m` : `> ${s}`,
  ok: (s: string) => (ansiColorsEnabled() ? `\x1b[32m${s}\x1b[0m` : s),
  warn: (s: string) => (ansiColorsEnabled() ? `\x1b[33m${s}\x1b[0m` : s),
  err: (s: string) => (ansiColorsEnabled() ? `\x1b[31m${s}\x1b[0m` : s),
  white: (s: string) => (ansiColorsEnabled() ? `\x1b[97;1m${s}\x1b[0m` : s),
};

export function foldText(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function renderAdminHeader(subtitle?: string): string {
  const title = tui.white("◆ mAI  /  Administration");
  const sub = subtitle ? `  ${tui.dim(subtitle)}` : "";
  const rule = tui.dim("─".repeat(58));
  return `\n${title}${sub}\n${rule}`;
}

export async function withActivity<T>(
  label: string,
  work: () => Promise<T>
): Promise<T> {
  if (
    !ansiColorsEnabled() ||
    process.env.MAI_NO_ANIMATION === "1" ||
    process.env.MAI_REDUCE_MOTION === "1"
  ) {
    return work();
  }
  const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
  let frame = 0;
  const draw = () => {
    stdout.write(`\r${tui.bold(frames[frame++ % frames.length])} ${label}`);
  };
  draw();
  const timer = setInterval(draw, 90);
  try {
    return await work();
  } finally {
    clearInterval(timer);
    stdout.write("\r\x1b[2K");
  }
}

export async function shortTransition(label: string): Promise<void> {
  if (
    !ansiColorsEnabled() ||
    process.env.MAI_NO_ANIMATION === "1" ||
    process.env.MAI_REDUCE_MOTION === "1"
  ) {
    return;
  }
  for (const frame of ["⠋", "⠙", "⠹"]) {
    stdout.write(`\r${frame} ${label}`);
    await sleep(40);
  }
  stdout.write("\r\x1b[2K");
}

export interface PaletteItem {
  cmd: string;
  description?: string;
  flag: string;
  group: string;
  id: string;
  label: string;
}

/**
 * Palette interactive filtrable au clavier (`↑↓`, frappe directe, `Entrée`, `Échap`).
 */
export async function selectFromPalette<T extends PaletteItem>(
  items: readonly T[],
  headerNote = "Recherche : tapez pour filtrer"
): Promise<T | undefined> {
  let query = "";
  let index = 0;

  const matches = () => {
    const q = foldText(query.trim());
    if (!q) return [...items];
    return items.filter((item) =>
      foldText(
        `${item.id} ${item.group} ${item.label} ${item.cmd} ${item.flag} ${item.description ?? ""}`
      ).includes(q)
    );
  };

  function draw() {
    const list = matches();
    const rows = stdout.rows || 24;
    const height = Math.max(4, Math.min(12, rows - 9));
    const clampedIndex = list.length
      ? Math.max(0, Math.min(index, list.length - 1))
      : 0;
    index = clampedIndex;

    const start = Math.max(
      0,
      Math.min(clampedIndex - Math.floor(height / 2), list.length - height)
    );

    const lines = [
      tui.white("◆ mAI  /  Console d'Administration"),
      tui.dim("─".repeat(58)),
      `${tui.bold("Filtre :")} ${query ? tui.white(query) : tui.dim(headerNote)}`,
      "",
    ];

    for (const [offset, item] of list.slice(start, start + height).entries()) {
      const idx = start + offset;
      const groupTag = `[${item.group}]`.padEnd(19);
      const label = `${groupTag} ${item.label}`.padEnd(56);
      const lineText = `${label} ${item.cmd}`;
      if (idx === clampedIndex) {
        lines.push(tui.invert(` › ${lineText} `));
      } else {
        lines.push(
          `   ${tui.dim(groupTag)} ${item.label.padEnd(36)} ${tui.dim(item.cmd)}`
        );
      }
    }

    if (list.length === 0) {
      lines.push(tui.dim("   Aucun résultat. Effacez quelques caractères."));
    }

    lines.push(
      "",
      tui.dim("─".repeat(58)),
      tui.dim(
        `${list.length ? clampedIndex + 1 : 0}/${list.length} · ↑↓ naviguer · Entrée exécuter · Échap quitter`
      )
    );

    stdout.write(`\x1b[H\x1b[2J${lines.join("\n")}`);
  }

  const previousRaw = Boolean(stdin.isRaw);
  emitKeypressEvents(stdin);
  let listener: ((text: string | undefined, key: Key) => void) | undefined;

  try {
    stdin.setRawMode(true);
    stdout.write("\x1b[?1049h\x1b[?25l");
    draw();
    stdout.on("resize", draw);

    return await new Promise<T | undefined>((resolve) => {
      listener = (text, key) => {
        const list = matches();
        if (
          key.name === "escape" ||
          (key.ctrl && ["c", "d"].includes(key.name ?? ""))
        ) {
          resolve(undefined);
          return;
        }
        if (key.name === "return") {
          if (list[index]) {
            resolve(list[index]);
          }
          return;
        }
        if (key.name === "up" || key.name === "down") {
          index = list.length
            ? (index + list.length + (key.name === "up" ? -1 : 1)) % list.length
            : 0;
        } else if (key.name === "backspace") {
          query = [...query].slice(0, -1).join("");
          index = 0;
        } else if (
          text &&
          !key.ctrl &&
          !key.meta &&
          !/[\x00-\x1f\x7f]/.test(text)
        ) {
          query += text;
          index = 0;
        } else {
          return;
        }
        draw();
      };

      stdin.on("keypress", listener);
      stdin.resume();
    });
  } finally {
    if (listener) stdin.off("keypress", listener);
    stdout.off("resize", draw);
    if (stdin.isTTY) {
      stdin.setRawMode(previousRaw);
    }
    stdin.pause();
    stdout.write("\x1b[?25h\x1b[?1049l");
  }
}
