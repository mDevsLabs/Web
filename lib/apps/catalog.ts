// Catalogue des applications de la suite mAI.
//
// Pourquoi ce module : le menu du logo, la barre latérale, le réglage
// « Menu favori » des paramètres et la redirection post-login décrivent tous
// les quatre mêmes applications. Sans source unique, chaque écran réécrivait
// ses chemins et ses libellés, et un renommage ferait diverger l'affichage de
// la préférence persistée.
//
// Client-safe volontairement : ce module est importé par des composants
// « use client » (menu du logo, paramètres, login) comme par des tests
// unitaires. Aucun import server-only ici — la logique est pure, les chemins
// sont des constantes statiques.

export const APP_KEYS = [
  "mai",
  "site",
  "vibe",
  "code",
  "cli",
  "blackline",
  "quizzly",
] as const;
export type AppKey = (typeof APP_KEYS)[number];

export type AppCatalogEntry = {
  key: AppKey;
  /** Nom affiché dans le menu du logo et le réglage des paramètres. */
  label: string;
  /** Description affichée sous le nom, comme dans le menu du logo. */
  description: string;
  /** Chemin d'entrée de l'application dans l'hôte Next. */
  path: string;
  /** Préfixe d'URL qui identifie l'application dans location.pathname. */
  pathPrefix: string;
  /**
   * Préfixes d'URL supplémentaires appartenant à la même application.
   * Sert aux alias produits : `/code` est réécrit vers `/coder` par
   * next.config.ts et RESTE VISIBLE dans l'URL (une rewrite, pas une
   * redirection) — sans ces alias, l'application courante serait prise pour
   * mAI sur cette page.
   */
  pathAliases?: string[];
};

export const APP_CATALOG: Record<AppKey, AppCatalogEntry> = {
  blackline: {
    description: "Détendez-vous en attendant votre agent !",
    key: "blackline",
    label: "BlackWorld",
    // Jeu 3D embarqué : la page hôte monte le bundle statique du jeu.
    path: "/blackline",
    pathPrefix: "/blackline",
  },
  cli: {
    description: "Terminal CLI agentique mAICLI",
    key: "cli",
    label: "mAICLI",
    path: "/coder#cli",
    pathPrefix: "/cli",
  },
  code: {
    description: "Capacités locales intégrées à Agent et Plan sur Desktop",
    key: "code",
    label: "mAICLI",
    // Redirigé vers Agent (mode local sur Desktop, encart explicatif sur Web).
    path: "/?mode=agent&source=code",
    pathAliases: ["/code", "/coder"],
    pathPrefix: "/coder",
  },
  mai: {
    description: "L'application de conversations et travail",
    key: "mai",
    label: "mAI",
    path: "/",
    pathPrefix: "/",
  },
  quizzly: {
    description: "Révisez le collège et le lycée, un quiz à la fois",
    key: "quizzly",
    label: "Quizzly",
    path: "/quizzly",
    pathPrefix: "/quizzly",
  },
  site: {
    description: "Site web d'mAI avec la plateforme mAI et modèles",
    key: "site",
    label: "Site",
    path: "/site",
    pathPrefix: "/site",
  },
  vibe: {
    description: "Votre plateforme de divertissement",
    key: "vibe",
    label: "Vibe",
    path: "/vibe",
    pathPrefix: "/vibe",
  },
};

/** Espaces principaux du sélecteur d'espaces mAI 1.0.0. */
export const PRIMARY_SPACE_KEYS = [
  "mai",
  "vibe",
  "blackline",
  "quizzly",
] as const;

export type PrimarySpaceKey = (typeof PRIMARY_SPACE_KEYS)[number];

/** Accès dédié au système central d'applications mAI Tools. */
export const MAI_TOOLS_NAV_ENTRY = {
  description:
    "Catalogue d'applications natives, communautaires, MCP et Skills",
  label: "mAI Tools",
  path: "/tools",
} as const;

/** Ordre d'affichage canonique des espaces principaux. */
export const APP_ORDER: AppCatalogEntry[] = [
  APP_CATALOG.mai,
  APP_CATALOG.vibe,
  APP_CATALOG.blackline,
  APP_CATALOG.quizzly,
  APP_CATALOG.site,
];

/**
 * Entrée du menu des espaces.
 */
export type AppMenuEntry = { entry: AppCatalogEntry; kind: "app" };

/**
 * Ordre d'affichage du sélecteur d'espaces principal : mAI, Vibe, BlackWorld, Quizzly.
 * mAI Code et mAI CLI ne sont plus présentés comme espaces indépendants.
 */
export const APP_MENU_ORDER: AppMenuEntry[] = [
  { entry: APP_CATALOG.mai, kind: "app" },
  { entry: APP_CATALOG.vibe, kind: "app" },
  { entry: APP_CATALOG.blackline, kind: "app" },
  { entry: APP_CATALOG.quizzly, kind: "app" },
];

// Fail-safe maison : un tier illisible vaut « free » — une préférence d'app
// illisible vaut « mAI ». Jamais de valeur inconnue persistée puis rejouée.
export const DEFAULT_APP_KEY: AppKey = "mai";

export function isAppKey(value: unknown): value is AppKey {
  return (
    typeof value === "string" && (APP_KEYS as readonly string[]).includes(value)
  );
}

export function normalizeAppKey(value: unknown): AppKey {
  if (value === "coder") {
    return "code";
  }
  return isAppKey(value) ? value : DEFAULT_APP_KEY;
}

/** Chemin d'entrée de l'application favorite, préfixe base path compris. */
export function favoriteAppToPath(key: unknown): string {
  const entry = APP_CATALOG[normalizeAppKey(key)];
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  return `${base}${entry.path}`;
}

/**
 * Application identifiée par un chemin d'URL. Le plus long préfixe gagne :
 * /site/… et /vibe/… sont sans ambiguïté, tout le reste (/, /chat/…,
 * /settings…) appartient à mAI.
 */
export function appKeyFromPath(pathname: string | null | undefined): AppKey {
  if (!pathname) {
    return DEFAULT_APP_KEY;
  }
  const prefixed = APP_ORDER.filter((entry) => entry.pathPrefix !== "/");
  const candidates = prefixed
    .flatMap((entry) =>
      [entry.pathPrefix, ...(entry.pathAliases ?? [])].map((prefix) => ({
        entry,
        prefix,
      }))
    )
    .filter(({ prefix }) => pathname.startsWith(prefix))
    .sort((a, b) => b.prefix.length - a.prefix.length);
  return candidates[0]?.entry.key ?? DEFAULT_APP_KEY;
}

/** Clé de cache localStorage du « menu favori » (miroir de la base). */
export const FAVORITE_APP_STORAGE_KEY = "mai.favorite-app";
