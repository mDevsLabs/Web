import { spawnSync } from "node:child_process";
import { stdin, stdout } from "node:process";
import { emitKeypressEvents, type Key } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * Primitives d'interface terminal Noir & Blanc structurée pour `scripts/admin.ts`.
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
  cyan: (s: string) => (ansiColorsEnabled() ? `\x1b[36m${s}\x1b[0m` : s),
  dim: (s: string) => (ansiColorsEnabled() ? `\x1b[2m${s}\x1b[0m` : s),
  err: (s: string) => (ansiColorsEnabled() ? `\x1b[31m${s}\x1b[0m` : s),
  invert: (s: string) =>
    ansiColorsEnabled() ? `\x1b[7;1m${s}\x1b[0m` : `> ${s}`,
  ok: (s: string) => (ansiColorsEnabled() ? `\x1b[32m${s}\x1b[0m` : s),
  warn: (s: string) => (ansiColorsEnabled() ? `\x1b[33m${s}\x1b[0m` : s),
  white: (s: string) => (ansiColorsEnabled() ? `\x1b[97;1m${s}\x1b[0m` : s),
};

export function foldText(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

let cachedBranch: string | null = null;
function detectGitBranch(): string {
  if (cachedBranch !== null) return cachedBranch;
  const res = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  cachedBranch = res.status === 0 ? res.stdout.trim() : "";
  return cachedBranch;
}

function getWidth(): number {
  const cols = stdout.columns || 84;
  return Math.max(60, Math.min(104, cols - 2));
}

function truncateText(text: string, max: number): string {
  if (max <= 1) return "";
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

export function renderAdminHeader(subtitle?: string): string {
  const width = getWidth();
  const branch = detectGitBranch();
  const hasDb = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  const title = tui.white("◆ mAI  /  Console d'Administration");
  const sub = subtitle ? `  ${tui.dim("·")}  ${tui.bold(subtitle)}` : "";
  const badges = [
    branch ? tui.cyan(`git:${branch}`) : null,
    hasDb ? tui.ok("db:ok") : tui.warn("db:absente"),
  ]
    .filter(Boolean)
    .join(` ${tui.dim("·")} `);
  const rule = tui.dim("─".repeat(width));
  return `\n${title}${sub}\n${tui.dim("  Env : ")}${badges}\n${rule}`;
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
    await sleep(35);
  }
  stdout.write("\r\x1b[2K");
}

export interface PaletteItem {
  cmd: string;
  confirm?: boolean;
  description?: string;
  flag: string;
  group: string;
  id: string;
  label: string;
  usage?: string;
}

/**
 * Palette interactive filtrable au clavier (`↑↓`, `Tab`/`←→` pour les domaines,
 * frappe directe pour filtrer, `Entrée` exécuter, `Échap` quitter).
 */
export async function selectFromPalette<T extends PaletteItem>(
  items: readonly T[],
  headerNote = "tapez pour filtrer · Tab pour changer de domaine"
): Promise<T | undefined> {
  const groups = ["Tous", ...Array.from(new Set(items.map((i) => i.group)))];
  let groupIndex = 0;
  let query = "";
  let index = 0;

  const matches = () => {
    const selectedGroup = groups[groupIndex];
    const q = foldText(query.trim());
    return items.filter((item) => {
      if (selectedGroup !== "Tous" && item.group !== selectedGroup) {
        return false;
      }
      if (!q) return true;
      return foldText(
        `${item.id} ${item.group} ${item.label} ${item.cmd} ${item.flag} ${item.description ?? ""}`
      ).includes(q);
    });
  };

  function draw() {
    const width = getWidth();
    const list = matches();
    const rows = stdout.rows || 28;
    const height = Math.max(5, Math.min(14, rows - 13));
    const clampedIndex = list.length
      ? Math.max(0, Math.min(index, list.length - 1))
      : 0;
    index = clampedIndex;

    const start = Math.max(
      0,
      Math.min(clampedIndex - Math.floor(height / 2), list.length - height)
    );

    const branch = detectGitBranch();
    const hasDb = Boolean(
      process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
    );
    const statusRight = [
      branch ? `git:${branch}` : "",
      hasDb ? "db:ok" : "db:off",
    ]
      .filter(Boolean)
      .join(" · ");

    const tabsLine = groups
      .map((g, i) =>
        i === groupIndex ? tui.invert(` ${g} `) : tui.dim(` ${g} `)
      )
      .join(" ");

    const lines = [
      `${tui.white("◆ mAI  /  Console d'Administration")}  ${tui.dim(`(${statusRight})`)}`,
      tui.dim("─".repeat(width)),
      tabsLine,
      `${tui.bold("Filtre :")} ${query ? tui.white(query) : tui.dim(headerNote)}`,
      "",
    ];

    const cmdColWidth = 22;
    const groupColWidth = 20;
    const labelColWidth = Math.max(24, width - groupColWidth - cmdColWidth - 8);

    for (const [offset, item] of list.slice(start, start + height).entries()) {
      const idx = start + offset;
      const groupTag = truncateText(`[${item.group}]`, groupColWidth).padEnd(
        groupColWidth
      );
      const label = truncateText(item.label, labelColWidth).padEnd(
        labelColWidth
      );
      const cmdText = truncateText(item.cmd, cmdColWidth);
      const warnMark = item.confirm ? "!" : " ";

      if (idx === clampedIndex) {
        lines.push(
          tui.invert(` › ${groupTag} ${label} ${cmdText} ${warnMark}`)
        );
      } else {
        lines.push(
          `   ${tui.dim(groupTag)} ${label} ${tui.dim(cmdText)} ${item.confirm ? tui.warn("!") : " "}`
        );
      }
    }

    if (list.length === 0) {
      lines.push(
        tui.dim(
          "   Aucun résultat. Changez d'onglet (Tab) ou effacez le filtre."
        )
      );
    }

    const activeItem = list[clampedIndex];
    lines.push("", tui.dim("─".repeat(width)));
    if (activeItem) {
      const desc = activeItem.description || activeItem.label;
      const usagePart = activeItem.usage ? ` ${activeItem.usage}` : "";
      const flagPart = activeItem.flag ? `  (${activeItem.flag})` : "";
      lines.push(
        `${tui.bold("Détail :")} ${truncateText(desc, width - 10)}`,
        `${tui.dim("CLI    :")} bun admin ${activeItem.cmd}${usagePart}${tui.dim(flagPart)}${activeItem.confirm ? `  ${tui.warn("[confirmation requise]")}` : ""}`
      );
    } else {
      lines.push("", "");
    }

    lines.push(
      tui.dim(
        `${list.length ? clampedIndex + 1 : 0}/${list.length} · ↑↓ naviguer · Tab/←→ domaine · Entrée exécuter · Échap quitter`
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
        } else if (
          key.name === "tab" ||
          key.name === "right" ||
          key.name === "left"
        ) {
          const delta =
            key.name === "left" || (key.name === "tab" && key.shift) ? -1 : 1;
          groupIndex = (groupIndex + groups.length + delta) % groups.length;
          index = 0;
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
