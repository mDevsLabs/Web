// Point d’entrée de « pnpm admin ». Conserver scripts/admin.ts et ses gestionnaires.
// Exemples : pnpm admin · pnpm admin modeles sync · pnpm admin --help

import { stdin, stdout } from "node:process";
import { emitKeypressEvents, type Key } from "node:readline";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";

type Action = {
  cmd: string;
  label: string;
  flag: string;
  icon: string;
  usage?: string;
  confirm?: boolean;
};
const actions: Action[] = [
  {
    cmd: "modeles catalogue",
    label: "Explorer le catalogue",
    flag: "--models",
    icon: "🧠",
  },
  {
    cmd: "modeles sync",
    label: "Synchroniser les modèles",
    flag: "--update-models",
    icon: "🔄",
  },
  {
    cmd: "acces clients",
    label: "Gérer les comptes clients",
    flag: "--customers",
    icon: "👥",
  },
  {
    cmd: "acces codes",
    label: "Gérer les codes d’abonnement",
    flag: "--codes",
    icon: "🔑",
  },
  {
    cmd: "com newsletter",
    label: "Ouvrir le studio newsletter",
    flag: "--newsletter",
    icon: "✉️",
  },
  {
    cmd: "com notifications",
    label: "Gérer les notifications",
    flag: "--notifications",
    icon: "🔔",
  },
  {
    cmd: "com publier",
    label: "Envoyer une actualité",
    flag: "--notify-news",
    icon: "📣",
    usage: '"Titre" ["Message"] ["Lien"]',
  },
  {
    cmd: "com formulaires",
    label: "Gérer les formulaires",
    flag: "--forms",
    icon: "📋",
  },
  {
    cmd: "boutiques ouvrir",
    label: "Gérer les boutiques",
    flag: "--shops",
    icon: "🏪",
  },
  {
    cmd: "boutiques quizzly",
    label: "Ouvrir la boutique Quizzly",
    flag: "--quizzly-shop",
    icon: "💎",
  },
  {
    cmd: "boutiques blackworld",
    label: "Ouvrir la boutique BlackWorld",
    flag: "--blackworld-shop",
    icon: "🌍",
  },
  {
    cmd: "quizzly credit",
    label: "Créditer un compte",
    flag: "--quizzly-credit",
    icon: "💎",
    usage: "<pseudo|email|id> <gemmes> <xp>",
  },
  {
    cmd: "site maintenance",
    label: "Gérer la maintenance",
    flag: "--maintenance",
    icon: "🛠️",
  },
  {
    cmd: "site versions",
    label: "Gérer les versions",
    flag: "--versions",
    icon: "🏷️",
  },
  {
    cmd: "site version",
    label: "Appliquer une version",
    flag: "--set-version",
    icon: "📦",
    usage: "<x.y.z>",
  },
  ...["api", "mai", "images", "audio", "all"].map((name) => ({
    cmd: `quotas ${name}`,
    label:
      name === "all"
        ? "Réinitialiser tous les quotas"
        : `Réinitialiser les quotas ${name}`,
    icon: "⚠️",
    flag: `--reset-${name}`,
    confirm: true,
  })),
];
const classic: Action = {
  cmd: "menu",
  label: "Menu classique · numéros, navigateur et outils interactifs",
  flag: "",
  icon: "🧰",
};
const aliases: Record<string, string> = {
  "--models-cron": "--update-models",
  "--boutiques": "--shops",
  "--bw-shop": "--blackworld-shop",
  "--maint": "--maintenance",
};
const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const effects = Boolean(stdout.isTTY && process.env.TERM !== "dumb");
const color = (s: string) =>
  effects && process.env.NO_COLOR === undefined ? `\x1b[96;1m${s}\x1b[0m` : s;

function help() {
  console.log(
    color("◆ mAI  /  Administration") +
      "\n\npnpm admin                       Palette interactive\npnpm admin menu                  Menu classique (0–18)\npnpm admin <groupe> <action>     Commande directe\n"
  );
  for (const a of actions)
    console.log(
      `  ${a.icon}  ${(`${a.cmd} ${a.usage ?? ""}`).padEnd(43)} ${a.label}  (${a.flag})`
    );
  console.log(
    "\nLes commandes directes de quotas s’exécutent sans confirmation."
  );
}

async function select(): Promise<Action | undefined> {
  // Les actions qui exigent des arguments sont documentées dans --help ; leurs
  // gestionnaires interactifs restent disponibles depuis la palette ou le menu.
  const items = [...actions.filter((a) => !a.usage), classic];
  let query = "",
    index = 0;
  const matches = () =>
    items.filter((a) =>
      fold(`${a.cmd} ${a.label} ${a.flag}`).includes(fold(query))
    );
  function draw() {
    const list = matches();
    const height = Math.max(1, Math.min(9, (stdout.rows || 24) - 7));
    const start = Math.max(
      0,
      Math.min(index - Math.floor(height / 2), list.length - height)
    );
    const lines = [
      color("◆ mAI  /  Administration"),
      `Recherche : ${query || "…"}`,
      "",
    ];
    for (const [j, a] of list.slice(start, start + height).entries()) {
      const text = `${a.icon}  ${a.label}`;
      lines.push(start + j === index ? color(` › ${text}`) : `   ${text}`);
    }
    if (!list.length)
      lines.push("Aucun résultat. Effacez quelques caractères.");
    lines.push(
      "",
      `${list.length ? index + 1 : 0}/${list.length}  ·  ↑↓ naviguer  ·  Entrée ouvrir  ·  Échap quitter`
    );
    stdout.write(`\x1b[H\x1b[2J${lines.join("\n")}`);
  }
  const previousRaw = Boolean(stdin.isRaw);
  emitKeypressEvents(stdin);
  let listener: ((text: string | undefined, key: Key) => void) | undefined;
  try {
    stdin.setRawMode(true);
    stdout.write("\x1b[?1049h\x1b[?25l"); // écran temporaire : conserve l’historique du terminal
    draw();
    stdout.on("resize", draw);
    return await new Promise<Action | undefined>((resolve) => {
      listener = (text, key) => {
        const list = matches();
        if (
          key.name === "escape" ||
          (key.ctrl && ["c", "d"].includes(key.name ?? ""))
        )
          return resolve(undefined);
        if (key.name === "return") {
          if (list[index]) resolve(list[index]);
          return;
        }
        if (key.name === "up" || key.name === "down")
          index = list.length
            ? (index + list.length + (key.name === "up" ? -1 : 1)) % list.length
            : 0;
        else if (key.name === "backspace") {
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
        } else return;
        draw();
      };
      stdin.on("keypress", listener);
      stdin.resume();
    });
  } finally {
    if (listener) stdin.off("keypress", listener);
    stdout.off("resize", draw);
    stdin.setRawMode(previousRaw);
    stdin.pause();
    stdout.write("\x1b[?25h\x1b[?1049l");
  }
}

async function launch(action: Action, params: string[]) {
  // L’import différé laisse --help et la recherche fonctionner sans DATABASE_URL.
  // Le lanceur est un processus CLI dédié ; le gestionnaire historique lit argv.
  const original = process.argv;
  try {
    const { runAdminCli } = await import("./admin.ts");
    process.argv = [
      ...original.slice(0, 2),
      ...(action.flag ? [action.flag] : []),
      ...params,
    ];
    await runAdminCli();
  } finally {
    process.argv = original;
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (["--help", "-h", "aide"].includes(args[0])) return help();
  if (args.length) {
    const flag = args[0].startsWith("--");
    const action =
      args[0] === "menu"
        ? classic
        : actions.find((a) =>
            flag
              ? a.flag === (aliases[args[0]] ?? args[0])
              : a.cmd === fold(args.slice(0, 2).join(" "))
          );
    if (!action)
      throw new Error("Commande inconnue. Utilisez « pnpm admin --help ».");
    const params = args.slice(flag || action === classic ? 1 : 2);
    const valid =
      action.flag === "--notify-news"
        ? params.length >= 1 && params.length <= 3 && Boolean(params[0].trim())
        : action.flag === "--quizzly-credit"
          ? params.length === 3 &&
            params
              .slice(1)
              .every((s) => /^\d+$/.test(s) && Number.isSafeInteger(Number(s)))
          : params.length === (action.flag === "--set-version" ? 1 : 0);
    // Le dispatcher historique examine tout argv : refuser un second flag évite
    // qu’un argument de message soit interprété comme une commande de gestion.
    if (!valid || params.some((s) => s.startsWith("--")))
      throw new Error(`Usage : pnpm admin ${action.cmd} ${action.usage ?? ""}`);
    return launch(action, params);
  }
  if (!stdin.isTTY || !effects) {
    help();
    return;
  }
  const action = await select();
  if (!action) return;
  if (action.confirm) {
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      const answer = await rl.question(
        `${action.label} pour tous les utilisateurs ? Tapez « oui » : `
      );
      if (answer.trim().toLowerCase() !== "oui") {
        console.log("Annulé. Aucun quota modifié.");
        return;
      }
    } finally {
      rl.close();
    }
  }
  // Transition courte, sans faux pourcentage ni animation pendant les saisies.
  if (process.env.MAI_REDUCE_MOTION !== "1") {
    for (const frame of ["⠋", "⠙", "⠹"]) {
      stdout.write(`\r${frame} Ouverture…`);
      await sleep(45);
    }
    stdout.write("\r\x1b[2K");
  }
  console.log(color(`› ${action.icon}  ${action.label}`));
  await launch(action, []);
}

main().catch((error: unknown) => {
  console.error(
    `✖ ${error instanceof Error ? error.message : "Échec de la commande."}`
  );
  process.exitCode = 1;
});
