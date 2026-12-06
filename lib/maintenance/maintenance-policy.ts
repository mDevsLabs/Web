import { cheminSansBasePath } from "@/lib/security/proxy-policy";

/**
 * Préfixe fixe utilisé par Vercel BotID pour servir son script de vérification
 * client via les rewrites `beforeFiles` de `withBotId`.
 */
export const BOTID_CLIENT_PREFIX = "/149e9513-01fa-4fb0-aad4-566afd725d1b/";

/**
 * Routes et préfixes autorisés pendant la période de maintenance.
 * Tout ce qui n'est pas dans cette liste est strictement bloqué.
 */
export const PREFIXES_EXEMPTES_MAINTENANCE = [
  "/maintenance",
  "/api/maintenance/status",
  "/api/maintenance/bypass",
  "/api/app-version",
  "/ping",
  "/_next/",
] as const;

/**
 * Routes exemptées AVANT toute lecture d'état de maintenance dans `proxy.ts`.
 *
 * Pourquoi en amont : si le fallback base de données est actif, un appel
 * anonyme sur `/api/cron/*`, `/api/app-version`, `/api/health`, `/ping` ou le
 * script BotID ne doit jamais interroger ni réveiller Neon avant que la route
 * vérifie son secret ou rende sa réponse statique.
 */
export function estExempteLectureMaintenance(
  pathname: string,
  basePath = ""
): boolean {
  const normalise = cheminSansBasePath(pathname, basePath);
  if (normalise.includes("..") || normalise.includes("%")) {
    return false;
  }

  if (
    normalise.startsWith("/ping") ||
    normalise.startsWith(BOTID_CLIENT_PREFIX) ||
    normalise.startsWith("/api/cron/") ||
    normalise === "/api/app-version" ||
    normalise === "/api/health" ||
    normalise.startsWith("/api/health/")
  ) {
    return true;
  }

  return (
    !normalise.startsWith("/api/") &&
    /\.(?:png|jpg|jpeg|gif|webp|svg|ico|woff2?|ttf|eot)$/i.test(normalise)
  );
}

/**
 * Détermine si un chemin d'URL est exempté du blocage de maintenance.
 */
export function estExempteDeMaintenance(
  pathname: string,
  basePath = ""
): boolean {
  const normalise = cheminSansBasePath(pathname, basePath);

  // Fichiers statiques indispensables au rendu visuel
  const isStatic =
    !normalise.startsWith("/api/") &&
    /\.(?:png|jpg|jpeg|gif|webp|svg|ico|woff2?|ttf|eot)$/i.test(normalise);

  if (isStatic) {
    return true;
  }

  return PREFIXES_EXEMPTES_MAINTENANCE.some(
    (prefix) => normalise === prefix || normalise.startsWith(prefix)
  );
}

/**
 * Vrai si le chemin désigne la page de maintenance (avec ou sans basePath).
 * Utilisé par le proxy pour rendre cette page de façon TERMINALE pendant une
 * maintenance active : sans ce court-circuit, un visiteur non connecté serait
 * redirigé vers /site (non exempté) qui le renverrait vers /maintenance — boucle.
 */
export function estPageMaintenance(pathname: string, basePath = ""): boolean {
  return (
    pathname === "/maintenance" ||
    (basePath !== "" && pathname === `${basePath}/maintenance`)
  );
}

export const MESSAGE_MAINTENANCE_API =
  "Une maintenance de nos serveurs est en cours. Nous faisons tout notre possible pour rétablir les services au plus vite.";
