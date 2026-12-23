export interface AdminCommandDef {
  aliases: string[];
  cmd: string;
  confirm?: boolean;
  description?: string;
  flag: string;
  flagAliases?: string[];
  group:
    | "Interface Web"
    | "Accès"
    | "Quotas"
    | "Communication"
    | "Modèles"
    | "Boutiques"
    | "Quizzly"
    | "Infrastructure"
    | "Système";
  id: string;
  label: string;
  optionalUsage?: boolean;
  usage?: string;
}

export const ADMIN_COMMANDS: readonly AdminCommandDef[] = [
  {
    id: "16",
    group: "Interface Web",
    cmd: "web html",
    flag: "--html",
    aliases: ["html", "browser", "web", "dashboard", "panneau"],
    label: "Panneau Admin HTML (localhost)",
    description: "Ouvre la console d'administration Noir & Blanc en HTTP local",
  },
  {
    id: "6",
    group: "Accès",
    cmd: "acces codes",
    flag: "--codes",
    aliases: ["codes", "code", "promo", "forfaits", "abonnements"],
    label: "Codes d’abonnement (Plus / Pro / Max)",
    description: "Générer, activer ou révoquer des codes de paiement",
  },
  {
    id: "7",
    group: "Accès",
    cmd: "acces clients",
    flag: "--customers",
    aliases: ["users", "clients", "comptes", "customers"],
    label: "Comptes clients",
    description: "Consulter et gérer les comptes utilisateurs",
  },
  {
    id: "1",
    group: "Quotas",
    cmd: "quotas api",
    flag: "--reset-api",
    aliases: ["api", "reset-api"],
    label: "Réinitialiser les quotas API",
    confirm: true,
  },
  {
    id: "2",
    group: "Quotas",
    cmd: "quotas mai",
    flag: "--reset-mai",
    aliases: ["mai", "tokens", "weekly", "reset-mai"],
    label: "Réinitialiser les quotas mAI",
    confirm: true,
  },
  {
    id: "3",
    group: "Quotas",
    cmd: "quotas images",
    flag: "--reset-images",
    aliases: ["img", "image", "images", "reset-images"],
    label: "Réinitialiser les quotas images",
    confirm: true,
  },
  {
    id: "4",
    group: "Quotas",
    cmd: "quotas audio",
    flag: "--reset-audio",
    aliases: ["audio", "speech", "voix", "reset-audio"],
    label: "Réinitialiser les quotas audio",
    confirm: true,
  },
  {
    id: "5",
    group: "Quotas",
    cmd: "quotas all",
    flag: "--reset-all",
    aliases: ["all", "tout", "reset-all"],
    label: "Réinitialiser tous les quotas",
    confirm: true,
  },
  {
    id: "8",
    group: "Communication",
    cmd: "com newsletter",
    flag: "--newsletter",
    aliases: ["news", "newsletter", "mail"],
    label: "Studio newsletter (CLI + éditeur localhost)",
  },
  {
    id: "9",
    group: "Communication",
    cmd: "com notifications",
    flag: "--notifications",
    aliases: ["notif", "notifications", "broadcast"],
    label: "Notifications et actualités",
  },
  {
    id: "19",
    group: "Communication",
    cmd: "com publier",
    flag: "--notify-news",
    aliases: ["publier", "notify-news"],
    label: "Envoyer une actualité",
    usage: '"Titre" ["Message"] ["Lien"]',
  },
  {
    id: "10",
    group: "Communication",
    cmd: "com formulaires",
    flag: "--forms",
    aliases: ["forms", "form", "sondages"],
    label: "Formulaires et sondages",
  },
  {
    id: "11",
    group: "Modèles",
    cmd: "modeles catalogue",
    flag: "--models",
    aliases: ["models", "modeles", "catalogue", "modeles liste"],
    label: "Catalogue des modèles",
  },
  {
    id: "12",
    group: "Modèles",
    cmd: "modeles sync",
    flag: "--update-models",
    flagAliases: ["--models-cron"],
    aliases: ["sync", "cron", "update-models", "modeles sync"],
    label: "Synchroniser les modèles (OpenRouter / CometAPI)",
  },
  {
    id: "13",
    group: "Boutiques",
    cmd: "boutiques ouvrir",
    flag: "--shops",
    flagAliases: ["--boutiques"],
    aliases: ["shop", "shops", "boutique", "boutiques"],
    label: "Boutiques & récompenses (Quizzly / BlackWorld)",
  },
  {
    id: "20",
    group: "Boutiques",
    cmd: "boutiques quizzly",
    flag: "--quizzly-shop",
    aliases: ["quizzly-shop"],
    label: "Boutique Quizzly (direct)",
  },
  {
    id: "17",
    group: "Boutiques",
    cmd: "boutiques blackworld",
    flag: "--blackworld-shop",
    flagAliases: ["--bw-shop"],
    aliases: ["blackworld", "bw", "pass", "blackline"],
    label: "Boutique & Pass BlackWorld (direct)",
  },
  {
    id: "14",
    group: "Quizzly",
    cmd: "quizzly credit",
    flag: "--quizzly-credit",
    aliases: ["credit", "gemmes", "xp"],
    label: "Créditer des gemmes et de l’XP",
    usage: "<pseudo|email|id> <gemmes> <xp>",
  },
  {
    id: "15",
    group: "Infrastructure",
    cmd: "site maintenance",
    flag: "--maintenance",
    flagAliases: ["--maint"],
    aliases: ["maint", "maintenance", "lock"],
    label: "Maintenance du site",
  },
  {
    id: "18",
    group: "Infrastructure",
    cmd: "site versions",
    flag: "--versions",
    aliases: ["versions"],
    label: "Versions des paquets",
  },
  {
    id: "21",
    group: "Infrastructure",
    cmd: "site version",
    flag: "--set-version",
    aliases: ["set-version"],
    label: "Appliquer une version globale",
    usage: "<x.y.z>",
  },
  {
    id: "22",
    group: "Accès",
    cmd: "may-flags",
    flag: "--may-flags",
    aliases: ["may", "may-flag"],
    label: "Feature flags May (dogfooding & plans)",
    description:
      "Gérer l'accès May par compte ou par forfait sans accès aux fils",
  },
  {
    id: "23",
    group: "Système",
    cmd: "may-computer",
    flag: "--may-computer",
    aliases: ["may-vm", "computer"],
    label: "Ordinateur cloud de May (VM Instabox 20 Go)",
    description:
      "Superviser la VM partagée, l'occupation disque, la file et les incidents",
  },
  {
    id: "24",
    group: "Modèles",
    cmd: "modeles internes",
    flag: "--internal-models",
    flagAliases: ["--hidden-models"],
    aliases: ["internes", "modeles-caches", "hidden-models", "internal-models"],
    label: "Modèles internes masqués (Search / May / Pages / Site)",
    description:
      "Configurer les ID OpenRouter stockés en base pour les IA sans sélecteur",
    usage: "[set <cle> <openrouter_id> | reset <cle>]",
  },
  {
    id: "25",
    group: "Infrastructure",
    cmd: "code api",
    flag: "--code-api",
    flagAliases: ["--dev-api"],
    aliases: ["code-api", "dev-api", "api-code", "api-url"],
    label: "URL d’API de apps/code (bun dev)",
    description:
      "Sélectionner l’API utilisée par apps/code en bun dev (prod, local ou URL personnalisée)",
    usage: "[prod | local | reset | status | <url>]",
    optionalUsage: true,
  },
];

function normalize(value: string): string {
  return value.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

export function resolveCommand(value: string): string | undefined {
  const key = normalize(value);
  return ADMIN_COMMANDS.find(
    ({ id, aliases, cmd, flag }) =>
      id === key ||
      normalize(cmd) === key ||
      flag.toLowerCase() === key ||
      aliases.includes(key)
  )?.id;
}

export function findCommandByFlagOrCmd(
  args: readonly string[]
): { command: AdminCommandDef; params: string[] } | null {
  if (args.length === 0) return null;
  const first = args[0];

  if (first.startsWith("--")) {
    const command = ADMIN_COMMANDS.find(
      (c) => c.flag === first || c.flagAliases?.includes(first)
    );
    return command ? { command, params: args.slice(1) } : null;
  }

  // Deux mots : ex. "modeles sync", "acces codes"
  if (args.length >= 2) {
    const pair = normalize(`${args[0]} ${args[1]}`);
    const exactCmd = ADMIN_COMMANDS.find((c) => normalize(c.cmd) === pair);
    if (exactCmd) {
      return { command: exactCmd, params: args.slice(2) };
    }
  }

  // Alias court ou ID sur 1 mot : ex. "html", "clients", "sync"
  const single = normalize(first);
  const byAlias = ADMIN_COMMANDS.find(
    (c) =>
      c.id === single ||
      c.aliases.includes(single) ||
      normalize(c.cmd) === single
  );
  if (byAlias) {
    return { command: byAlias, params: args.slice(1) };
  }

  return null;
}

export function renderMenu(filter = ""): string {
  const key = normalize(filter);
  const lines = ["◆ mAI  /  Administration"];
  let section = "";

  for (const item of ADMIN_COMMANDS) {
    const haystack = normalize(
      [
        item.id,
        item.label,
        item.group,
        item.cmd,
        item.flag,
        ...item.aliases,
      ].join(" ")
    );
    if (!haystack.includes(key)) {
      continue;
    }
    if (section !== item.group) {
      section = item.group;
      lines.push(`\n${item.group}`);
    }
    const argHint = item.usage ? ` ${item.usage}` : "";
    lines.push(
      `  ${item.id.padStart(2)}  ${item.label}${argHint}  ·  ${item.aliases[0]} (${item.flag})`
    );
  }

  if (!section) {
    lines.push("\nAucune commande correspondante.");
  }

  lines.push(
    "\nNuméro, alias ou flag · /mot : filtrer · palette : mode clavier · ? : tout afficher · q : quitter"
  );
  return lines.join("\n");
}

export function renderHelp(): string {
  const lines = [
    "◆ mAI  /  Administration (scripts/admin.ts)",
    "",
    "Usage :",
    "  bun admin                        Palette interactive N&B",
    "  bun admin menu                   Menu classé par domaines",
    "  bun admin <groupe> <action>      Commande directe",
    "  bun admin --<flag> [args]        Exécution par flag",
    "  bun admin --html                 Ouvre le panneau Admin HTML en localhost",
    "",
    "Commandes disponibles :",
  ];

  let currentGroup = "";
  for (const item of ADMIN_COMMANDS) {
    if (item.group !== currentGroup) {
      currentGroup = item.group;
      lines.push(`\n  [${currentGroup}]`);
    }
    const cmdSpec = `${item.cmd}${item.usage ? ` ${item.usage}` : ""}`;
    lines.push(`    ${cmdSpec.padEnd(42)} ${item.label}  (${item.flag})`);
  }

  lines.push(
    "",
    "Options d'affichage :",
    "  NO_COLOR=1 / MAI_NO_ANIMATION=1 / MAI_REDUCE_MOTION=1",
    "  Note : les flags directs --reset-* s'exécutent sans confirmation interactive."
  );

  return lines.join("\n");
}
