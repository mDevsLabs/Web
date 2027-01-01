/**
 * Politique d'exemption du middleware (`proxy.ts`).
 *
 * Le middleware exige un cookie de session valide sur toute route non publique.
 * Certaines routes API portent cependant LEUR PROPRE authentification : secret de
 * cron par en-tête, clé API en `Bearer` pour l'API publique, ou publicité assumée.
 * Un client non-navigateur (SDK, curl, agent externe) n'envoie jamais de cookie :
 * si on le lui exige, il reçoit un 401 du middleware sans que le handler ait pu
 * valider sa clé — l'API devient injoignable alors qu'elle est correcte.
 *
 * L'exemption retire UNIQUEMENT l'exigence du cookie. Elle ne désactive jamais
 * l'authentification réelle : la requête atteint son endpoint, qui applique ses
 * propres contrôles, et l'amont tranche la clé, le quota et la facturation.
 *
 * Ce module est volontairement pur (aucune dépendance à `next/server`, aux
 * `cookies()` ni à `server-only`) : c'est la seule façon de tester la frontière
 * d'authentification sans monter un runtime Next. La fabrication de la `Response`
 * reste dans `proxy.ts` (AGENTS.md §7).
 */

/**
 * Préfixes exemptés. Le `/` final fait partie de la clé : `/api/site/v1evil`
 * ne correspond pas à `/api/site/v1/`. Un préfixe approximatif serait une
 * porte de contournement vers des routes privées.
 */
export const PREFIXES_API_AUTONOMES = [
  "/api/cron/",
  // Statut public Instatus et routes `/api/site/v1/` (contrôle de session géré
  // dans chaque handler).
  "/api/site/v1/",
  // Proxys de lecture des widgets du site vitrine (statistiques, versions et
  // activité GitHub). Publiques par conception : elles ne renvoient aucune donnée
  // de compte, et un visiteur anonyme de /site doit pouvoir les charger. Ce sont
  // des lectures côté serveur précisément pour que le navigateur n'ait pas à
  // déclarer d'origine externe dans la CSP.
  "/api/site/github/",
  // Commentaires d'articles publics (/site/news/[slug]) : lecture anonyme
  // autorisée ; mutations gardées par CSRF dans le proxy + requireUser côté handler.
  "/api/site/news/",
  "/api/skills/share/",
  // Partages publics et proxy média mAI Music (chaque handler contrôle
  // en base que la piste/playlist est publiée ou autorisée par jeton).
  "/api/music/share/",
  "/api/music/media/",
  // Endpoints dédiés à mAI CLI et mAI Code : authentification par Bearer JWT
  // (ou routes /api/code/auth/* pour la connexion OTP), jamais par cookie.
  "/api/code/",
  // Webhooks externes signés (GitHub, Vercel) : authentifiés par signature HMAC
  // côté handler, sans cookie de session navigateur.
  "/api/webhooks/",
] as const;

/**
 * Chemins exacts exemptés (pas de préfixe : un chemin voisin ne doit pas
 * hériter de l'exemption).
 *
 * `/api/maintenance/bypass` : un visiteur non connecté doit pouvoir saisir le
 * code de contournement PENDANT une maintenance. Sans cette exemption, le proxy
 * lui répondait 401 avant que le handler n'ait lu le code (le handler est déjà
 * exempté du blocage de maintenance, et rate-limité).
 */
export const CHEMINS_API_AUTONOMES = [
  "/api/maintenance/bypass",
  "/api/notifications/digest/unsubscribe",
  // Recherche publique de contenu du site vitrine (sans slash final).
  "/api/site/search",
  "/api/site/search/",
  // Assistant IA public du site vitrine (/site).
  "/api/site/assistant",
  "/api/site/assistant/",
  // Cron de purge Support (authentifié par CRON_SECRET / QStash, sans cookie).
  "/api/site/cron/purge-support",
  "/api/site/cron/purge-support/",
] as const;

/**
 * Le chemin porte-t-il l'un des préfixes autonomes ?
 *
 * Un chemin contenant une traversée (`..`) ou une séquence d'échappement (`%`)
 * n'est JAMAIS exempté : on ne peut pas savoir ce que le routeur en fera après
 * décodage, et exempter à tort ouvrirait éventuellement une route privée. Le
 * refus est sûr — le client est alors traité comme un navigateur et doit
 * présenter son cookie.
 */
export function estPrefixeApiAutonome(pathname: string): boolean {
  if (pathname.includes("..") || pathname.includes("%")) {
    return false;
  }
  if (CHEMINS_API_AUTONOMES.some((chemin) => pathname === chemin)) {
    return true;
  }
  return PREFIXES_API_AUTONOMES.some((prefixe) => pathname.startsWith(prefixe));
}

/**
 * Préfixes de fichiers statiques réellement publics.
 *
 * L'exemption précédente reposait sur l'EXTENSION du chemin (`.png`, `.mp4`…)
 * et s'appliquait hors `/api/` : `/chat/mon-id.png` — route dynamique sans
 * fichier correspondant — traversait le proxy sans session. Un asset ne se
 * reconnaît pas à son suffixe mais à son répertoire de publication.
 */
export const PREFIXES_STATIQUES_PUBLICS = [
  "/_next/",
  "/images/",
  "/icons/",
  "/demo-assets/",
  // Catalogue de modèles téléchargés par le client (exclu du matcher avant
  // cette refonte : le retirer casserait leur chargement hors session).
  "/models/",
  // Pochettes pré-extraites de mAI Music (répertoire d'assets statiques).
  "/music/covers/",
  "/api/auth/",
] as const;

export const CHEMINS_STATIQUES_PUBLICS = [
  "/api/auth",
  "/favicon.ico",
  "/favicon.png",
  "/install.sh",
  "/logo.png",
  "/manifest.webmanifest",
  // Logo public de mAI Music (illustre l'actualité /site/news/introducing-mai-music
  // et sert de pochette par défaut pour les pistes/playlists sans couverture).
  "/music.png",
  "/offline",
  // Vidéo d'illustration de /login et /register : asset public, pas une route
  // applicative. Sans cette entrée exacte, le proxy redirigeait la requête
  // <video> vers /site?connexion=1 — le navigateur recevait du HTML au lieu
  // d'un video/mp4. Chemin EXACT, jamais une extension (BUG-M33).
  "/preview.mp4",
  "/robots.txt",
  // Repli de la vidéo d'authentification (public/site/logo.png).
  "/site/logo.png",
  "/sitemap.xml",
  "/sw.js",
  "/theme-init.js",
  // Assets statiques exacts de May (évite d'invoquer le proxy sans jamais
  // exempter les routes applicatives /may ni /may/s/[token]).
  "/may/avatar-32.png",
  "/may/avatar-32.webp",
  "/may/avatar-64.png",
  "/may/avatar-64.webp",
  "/may/avatar-192.png",
  "/may/avatar-192.webp",
  "/may/avatar-512.png",
  "/may/avatar-512.webp",
  "/may/may-contente.gif",
  "/may/may-coucou.gif",
  "/may/may-idee.gif",
  "/may/may-pc.gif",
  "/may/may-recherche.gif",
] as const;

/**
 * Le chemin désigne-t-il un asset statique servi par l'application ?
 * Aucune exemption par extension : seuls les répertoires dédiés comptent.
 */
export function estCheminStatiquePublic(pathname: string): boolean {
  if (pathname.includes("..") || pathname.includes("%")) {
    return false;
  }
  if (CHEMINS_STATIQUES_PUBLICS.some((chemin) => pathname === chemin)) {
    return true;
  }
  return PREFIXES_STATIQUES_PUBLICS.some((prefixe) =>
    pathname.startsWith(prefixe)
  );
}

/**
 * Retire le `basePath` (mode démo : `/demo`) lorsque le pathname le porte.
 *
 * Next le conserve ou le retire selon le point d'entrée, et le dépôt hésite déjà
 * (`proxy.ts` teste les deux formes pour BotID). Cette normalisation rend
 * l'exemption correcte dans les deux cas. Elle ne s'applique qu'à la comparaison
 * de préfixe : l'URL de retour après connexion doit rester construite sur le
 * pathname d'origine, sinon on produit un `/demo/demo/login`.
 */
export function cheminSansBasePath(pathname: string, base: string): string {
  if (base && (pathname === base || pathname.startsWith(`${base}/`))) {
    return pathname.slice(base.length) || "/";
  }
  return pathname;
}

/**
 * Deuxième juge : la route est-elle exemptée, `basePath` pris en compte ?
 * Garder les deux questions séparées laisse `proxy.ts` intact sur le reste de sa
 * logique (redirect de connexion, assets statiques, routes d'authentification).
 */
export function estRouteApiAutonome(pathname: string, base: string): boolean {
  return estPrefixeApiAutonome(cheminSansBasePath(pathname, base));
}

const METHODES_LECTURE = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Préfixes de routes API exemptés de la garde CSRF du proxy :
 * - crons (secret `CRON_SECRET` / signature QStash),
 * - webhooks signés (HMAC côté handler),
 * - connexion CLI OTP (`/api/code/auth/*`, jamais de cookie navigateur).
 */
export const PREFIXES_EXEMPTION_CSRF_API = [
  "/api/cron/",
  "/api/webhooks/",
  "/api/code/auth/",
] as const;

/** Chemins exacts exemptés de la garde CSRF du proxy. */
export const CHEMINS_EXEMPTION_CSRF_API = [
  "/api/security/csp-report",
  "/api/security/csp-report/",
  "/api/site/cron/purge-support",
  "/api/site/cron/purge-support/",
  "/api/notifications/digest/unsubscribe",
] as const;

/** Préfixes/chemins où un appel Bearer sans cookie contourne le CSRF navigateur. */
const PREFIXES_BEARER_SANS_COOKIE = ["/api/code/"] as const;
const CHEMINS_BEARER_SANS_COOKIE = ["/api/admin/cache/revalidate"] as const;

/**
 * Indique si `proxy.ts` doit imposer la garde d'origine CSRF sur une requête
 * API mutante (`POST`, `PUT`, `PATCH`, `DELETE`).
 *
 * Fail-closed par défaut : toute mutation `/api/*` est vérifiée, sauf les
 * endpoints explicitement non-navigateurs (crons, webhooks signés, rapports
 * CSP, ou appels machine-à-machine `Authorization: Bearer ...` sans cookie de
 * session sur `/api/code/*` et `/api/admin/cache/revalidate`).
 */
export function doitAppliquerGardeCsrfProxy(params: {
  hasBearerAuthorization: boolean;
  hasSessionCookie: boolean;
  method: string;
  normalizedPath: string;
}): boolean {
  const { hasBearerAuthorization, hasSessionCookie, method, normalizedPath } =
    params;

  if (METHODES_LECTURE.has(method.toUpperCase())) {
    return false;
  }

  if (normalizedPath !== "/api" && !normalizedPath.startsWith("/api/")) {
    return false;
  }

  // Chemin traversé/encodé : jamais exempté.
  if (normalizedPath.includes("..") || normalizedPath.includes("%")) {
    return true;
  }

  if (CHEMINS_EXEMPTION_CSRF_API.some((chemin) => normalizedPath === chemin)) {
    return false;
  }

  if (
    PREFIXES_EXEMPTION_CSRF_API.some((prefixe) =>
      normalizedPath.startsWith(prefixe)
    )
  ) {
    return false;
  }

  // Appel CLI / automation en Bearer explicite sans cookie navigateur : le
  // navigateur n'injecte jamais `Authorization: Bearer` automatiquement.
  if (hasBearerAuthorization && !hasSessionCookie) {
    if (
      CHEMINS_BEARER_SANS_COOKIE.some((chemin) => normalizedPath === chemin) ||
      PREFIXES_BEARER_SANS_COOKIE.some((prefixe) =>
        normalizedPath.startsWith(prefixe)
      )
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Seules les routes qui montent `CommunityAppSandbox` (`/tools/**`) ont besoin
 * d'autoriser les iframes HTTPS tierces sandboxées dans `frame-src`. Toutes
 * les autres pages gardent une liste stricte sans wildcard `https:`.
 */
export function routeAutoriseFramesAppsCommunaute(
  normalizedPath: string
): boolean {
  return normalizedPath === "/tools" || normalizedPath.startsWith("/tools/");
}
