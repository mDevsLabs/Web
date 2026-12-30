export type AdminCommandGroup =
  | "Qualité & Dev"
  | "Interface Web"
  | "Utilisateurs & Accès"
  | "Quotas"
  | "Modèles IA"
  | "Applications"
  | "Communication"
  | "Infrastructure";

export interface AdminCommandDef {
  aliases: string[];
  cmd: string;
  confirm?: boolean;
  description: string;
  flag: string;
  flagAliases?: string[];
  group: AdminCommandGroup;
  id: string;
  label: string;
  optionalUsage?: boolean;
  usage?: string;
}

export const ADMIN_COMMANDS: readonly AdminCommandDef[] = [
  // ── Qualité & Dev ──────────────────────────────────────────────────────────
  {
    aliases: ["verify", "verif", "qualite", "check"],
    cmd: "verify",
    description:
      "Lance bun verify (pipeline complet ou profil ciblé : lint, typecheck, tests, db) sous plafond RAM 2,5 Go",
    flag: "--verify",
    flagAliases: ["--check"],
    group: "Qualité & Dev",
    id: "27",
    label: "Vérification qualité du dépôt (bun verify)",
    optionalUsage: true,
    usage: "[all | lint | typecheck | tests | db] [--dry-run]",
  },
  {
    aliases: ["diag", "diagnostic", "health", "sante", "status"],
    cmd: "dev diagnostic",
    description:
      "Affiche la branche Git, l'état local, la RAM disponible et la présence des variables d'environnement clés",
    flag: "--diagnostic",
    flagAliases: ["--health"],
    group: "Qualité & Dev",
    id: "28",
    label: "Diagnostic dépôt & environnement",
  },
  {
    aliases: ["code-api", "dev-api", "api-code", "api-url"],
    cmd: "code api",
    description:
      "Sélectionner l’API utilisée par apps/code en bun dev (prod, local ou URL personnalisée)",
    flag: "--code-api",
    flagAliases: ["--dev-api"],
    group: "Qualité & Dev",
    id: "25",
    label: "URL d’API de apps/code (bun dev)",
    optionalUsage: true,
    usage: "[prod | local | reset | status | <url>]",
  },

  // ── Interface Web ──────────────────────────────────────────────────────────
  {
    aliases: ["html", "browser", "web", "dashboard", "panneau"],
    cmd: "web html",
    description: "Ouvre la console d'administration Noir & Blanc en HTTP local",
    flag: "--html",
    group: "Interface Web",
    id: "16",
    label: "Panneau Admin HTML (localhost)",
  },

  // ── Utilisateurs & Accès ───────────────────────────────────────────────────
  {
    aliases: ["users", "clients", "comptes", "customers"],
    cmd: "acces clients",
    description: "Consulter, rechercher et gérer les comptes utilisateurs",
    flag: "--customers",
    group: "Utilisateurs & Accès",
    id: "7",
    label: "Comptes clients",
  },
  {
    aliases: ["codes", "code", "promo", "forfaits", "abonnements"],
    cmd: "acces codes",
    description: "Générer, activer ou révoquer des codes d'abonnement",
    flag: "--codes",
    group: "Utilisateurs & Accès",
    id: "6",
    label: "Codes d’abonnement (Plus / Pro / Max)",
  },
  {
    aliases: ["may", "may-flag"],
    cmd: "may-flags",
    description:
      "Gérer l'accès May par compte ou par forfait sans accès aux fils",
    flag: "--may-flags",
    group: "Utilisateurs & Accès",
    id: "22",
    label: "Feature flags May (dogfooding & plans)",
  },

  // ── Quotas ─────────────────────────────────────────────────────────────────
  {
    aliases: ["api", "reset-api"],
    cmd: "quotas api",
    confirm: true,
    description: "Remet à zéro les compteurs d'utilisation API pour tous",
    flag: "--reset-api",
    group: "Quotas",
    id: "1",
    label: "Réinitialiser les quotas API",
  },
  {
    aliases: ["mai", "tokens", "weekly", "reset-mai"],
    cmd: "quotas mai",
    confirm: true,
    description:
      "Remet à zéro les jetons hebdomadaires (weekly_usage) pour tous",
    flag: "--reset-mai",
    group: "Quotas",
    id: "2",
    label: "Réinitialiser les quotas mAI",
  },
  {
    aliases: ["img", "image", "images", "reset-images"],
    cmd: "quotas images",
    confirm: true,
    description: "Remet à zéro les quotas de génération d'images",
    flag: "--reset-images",
    group: "Quotas",
    id: "3",
    label: "Réinitialiser les quotas images",
  },
  {
    aliases: ["audio", "speech", "voix", "reset-audio"],
    cmd: "quotas audio",
    confirm: true,
    description:
      "Remet à zéro les quotas de génération audio / synthèse vocale",
    flag: "--reset-audio",
    group: "Quotas",
    id: "4",
    label: "Réinitialiser les quotas audio",
  },
  {
    aliases: ["all", "tout", "reset-all"],
    cmd: "quotas all",
    confirm: true,
    description:
      "Réinitialise globalement tous les quotas (API, mAI, images, audio)",
    flag: "--reset-all",
    group: "Quotas",
    id: "5",
    label: "Réinitialiser tous les quotas",
  },

  // ── Modèles IA ─────────────────────────────────────────────────────────────
  {
    aliases: ["models", "modeles", "catalogue", "modeles liste"],
    cmd: "modeles catalogue",
    description:
      "Consulter, activer/désactiver et surcharger les modèles IA en base",
    flag: "--models",
    group: "Modèles IA",
    id: "11",
    label: "Catalogue des modèles",
  },
  {
    aliases: ["sync", "cron", "update-models", "modeles sync"],
    cmd: "modeles sync",
    description:
      "Synchronise le catalogue amont (OpenRouter / CometAPI / Instabox) avec arbitrage des conflits",
    flag: "--update-models",
    flagAliases: ["--models-cron"],
    group: "Modèles IA",
    id: "12",
    label: "Synchroniser les modèles (OpenRouter / CometAPI)",
  },
  {
    aliases: ["internes", "modeles-caches", "hidden-models", "internal-models"],
    cmd: "modeles internes",
    description:
      "Configurer les ID OpenRouter stockés en base pour les IA sans sélecteur",
    flag: "--internal-models",
    flagAliases: ["--hidden-models"],
    group: "Modèles IA",
    id: "24",
    label: "Modèles internes masqués (Search / May / Pages / Site)",
    optionalUsage: true,
    usage: "[set <cle> <openrouter_id> | reset <cle>]",
  },
  {
    aliases: [
      "promos",
      "api-promo",
      "modeles-promo",
      "promo-models",
      "temporaires",
    ],
    cmd: "modeles promo",
    description:
      "Gérer des fournisseurs API OpenAI-compatibles, découvrir leurs modèles (/models) et publier des modèles temporaires / promotionnels",
    flag: "--promo-models",
    flagAliases: ["--promo"],
    group: "Modèles IA",
    id: "29",
    label: "Modèles promotionnels & APIs tierces",
    optionalUsage: true,
    usage:
      "[list | discover <slug> [filtre] | test <id> | extend <id> <durée> | toggle <id> | delete <id>]",
  },

  // ── Applications ───────────────────────────────────────────────────────────
  {
    aliases: ["music", "musique", "tracks", "playlists"],
    cmd: "music",
    description:
      "Ajouter, modifier, associer un GIF animé, importer ou supprimer les pistes mAI Music et playlists officielles",
    flag: "--music",
    flagAliases: ["--musique"],
    group: "Applications",
    id: "26",
    label: "Catalogue mAI Music (pistes .mp3, pochettes, GIF & playlists)",
    optionalUsage: true,
    usage:
      "[list | add | set-gif <id|slug> <url|clear> | import <json> | delete <id|slug>]",
  },
  {
    aliases: ["shop", "shops", "boutique", "boutiques"],
    cmd: "boutiques ouvrir",
    description: "Gérer les articles et récompenses de la boutique Quizzly",
    flag: "--shops",
    flagAliases: ["--boutiques"],
    group: "Applications",
    id: "13",
    label: "Boutique et récompenses Quizzly",
  },
  {
    aliases: ["quizzly-shop"],
    cmd: "boutiques quizzly",
    description: "Accès direct à la gestion de la boutique Quizzly",
    flag: "--quizzly-shop",
    group: "Applications",
    id: "20",
    label: "Boutique Quizzly (direct)",
  },
  {
    aliases: ["credit", "gemmes", "xp"],
    cmd: "quizzly credit",
    description: "Créditer des gemmes et de l'XP sur un profil Quizzly",
    flag: "--quizzly-credit",
    group: "Applications",
    id: "14",
    label: "Créditer des gemmes et de l’XP",
    usage: "<pseudo|email|id> <gemmes> <xp>",
  },
  {
    aliases: ["may-vm", "computer"],
    cmd: "may-computer",
    description:
      "Superviser la VM partagée May, l'occupation disque, la file et les incidents",
    flag: "--may-computer",
    group: "Applications",
    id: "23",
    label: "Ordinateur cloud de May (VM Instabox 20 Go)",
  },

  // ── Communication ──────────────────────────────────────────────────────────
  {
    aliases: ["news", "newsletter", "mail"],
    cmd: "com newsletter",
    description: "Composer et diffuser des newsletters (CLI + éditeur local)",
    flag: "--newsletter",
    group: "Communication",
    id: "8",
    label: "Studio newsletter (CLI + éditeur localhost)",
  },
  {
    aliases: ["notif", "notifications", "broadcast"],
    cmd: "com notifications",
    description: "Diffuser et superviser les notifications in-app",
    flag: "--notifications",
    group: "Communication",
    id: "9",
    label: "Notifications et actualités",
  },
  {
    aliases: ["publier", "notify-news"],
    cmd: "com publier",
    description: "Envoyer directement une notification d'actualité ciblée",
    flag: "--notify-news",
    group: "Communication",
    id: "19",
    label: "Envoyer une actualité",
    usage: '"Titre" ["Message"] ["Lien"]',
  },
  {
    aliases: ["forms", "form", "sondages"],
    cmd: "com formulaires",
    description: "Créer, consulter et exporter les formulaires et sondages",
    flag: "--forms",
    group: "Communication",
    id: "10",
    label: "Formulaires et sondages",
  },

  // ── Infrastructure ─────────────────────────────────────────────────────────
  {
    aliases: ["maint", "maintenance", "lock"],
    cmd: "site maintenance",
    description:
      "Activer, programmer ou lever la fenêtre de maintenance et ses codes d'accès",
    flag: "--maintenance",
    flagAliases: ["--maint"],
    group: "Infrastructure",
    id: "15",
    label: "Maintenance du site",
  },
  {
    aliases: ["versions"],
    cmd: "site versions",
    description:
      "Consulter et synchroniser les versions des paquets du monorepo",
    flag: "--versions",
    group: "Infrastructure",
    id: "18",
    label: "Versions des paquets",
  },
  {
    aliases: ["set-version"],
    cmd: "site version",
    description: "Appliquer une version semver globale sur tous les paquets",
    flag: "--set-version",
    group: "Infrastructure",
    id: "21",
    label: "Appliquer une version globale",
    usage: "<x.y.z>",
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

  // Deux mots : ex. "modeles sync", "acces codes", "dev diagnostic"
  if (args.length >= 2) {
    const pair = normalize(`${args[0]} ${args[1]}`);
    const exactCmd = ADMIN_COMMANDS.find((c) => normalize(c.cmd) === pair);
    if (exactCmd) {
      return { command: exactCmd, params: args.slice(2) };
    }
  }

  // Alias court ou ID sur 1 mot : ex. "verify", "html", "clients", "sync"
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
  const lines: string[] = [];
  let section = "";

  for (const item of ADMIN_COMMANDS) {
    const haystack = normalize(
      [
        item.id,
        item.label,
        item.description,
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
      lines.push(`\n▸ ${item.group}`);
    }
    const argHint = item.usage ? ` ${item.usage}` : "";
    const confirmTag = item.confirm ? " [!]" : "";
    lines.push(
      `  ${item.id.padStart(2)}  ${item.label}${confirmTag}  ·  ${item.cmd}${argHint}`
    );
  }

  if (!section) {
    lines.push("\nAucune commande correspondante.");
  }

  lines.push(
    "\nNuméro, commande, alias ou flag · /mot : filtrer · palette : mode clavier · ? : tout afficher · q : quitter"
  );
  return lines.join("\n");
}

export function renderHelp(): string {
  const lines = [
    "◆ mAI  /  Administration (scripts/admin.ts)",
    "",
    "Usage :",
    "  bun admin                        Palette interactive par domaines (↑↓, Tab, recherche)",
    "  bun admin menu                   Menu classique classé par domaines",
    "  bun admin verify [profil]        Lance bun verify (all | lint | typecheck | tests | db)",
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
    lines.push(`    ${cmdSpec.padEnd(46)} ${item.label}  (${item.flag})`);
  }

  lines.push(
    "",
    "Options d'affichage :",
    "  NO_COLOR=1 / MAI_NO_ANIMATION=1 / MAI_REDUCE_MOTION=1",
    "  Note : les flags directs --reset-* s'exécutent sans confirmation interactive."
  );

  return lines.join("\n");
}
