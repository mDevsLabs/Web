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
  // dans chaque handler). Le relais d'appareils en est EXCEPTÉ plus bas : il
  // ne sert aucune donnée publique, seulement la session du porteur.
  "/api/site/v1/",
  // Proxys de lecture des widgets du site vitrine (statistiques, versions et
  // activité GitHub). Publiques par conception : elles ne renvoient aucune donnée
  // de compte, et un visiteur anonyme de /site doit pouvoir les charger. Ce sont
  // des lectures côté serveur précisément pour que le navigateur n'ait pas à
  // déclarer d'origine externe dans la CSP.
  "/api/site/github/",
  // Recherche publique de contenu du site vitrine et du support
  "/api/site/search/",
  "/api/skills/share/",
  // Endpoints dédiés à mAI CLI et mAI Code : authentification par Bearer JWT
  // (ou routes /api/code/auth/* pour la connexion OTP), jamais par cookie.
  "/api/code/",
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
] as const;

/**
 * Sous-chemins de `/api/site/v1/` qui n'ont rien d'autonome.
 *
 * Le relais des appareils ne rend que la session du porteur : il exige le
 * cookie côté handler (`requireUser()`), et le middleware doit donc l'exiger
 * aussi. Sans cette exception, un appel anonyme atteignait le relais alors
 * qu'aucune donnée publique n'y est servie — une couche de moins devant un
 * chemin sensible. La comparaison est exacte ou suivie d'un `/`, jamais un
 * `startsWith` nu (`devicesevil` ne doit pas hériter de l'exclusion).
 */
export const PREFIXES_EXCLUS_API_SITE_V1 = ["/api/site/v1/devices"] as const;

function estSousCheminDe(pathname: string, prefixe: string): boolean {
  return pathname === prefixe || pathname.startsWith(`${prefixe}/`);
}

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
  if (
    PREFIXES_EXCLUS_API_SITE_V1.some((prefixe) =>
      estSousCheminDe(pathname, prefixe)
    )
  ) {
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
  "/blackline/assets/",
  "/blackline/fonts/",
  "/api/auth/",
] as const;

export const CHEMINS_STATIQUES_PUBLICS = [
  "/api/auth",
  "/favicon.ico",
  "/favicon.png",
  "/install.sh",
  "/logo.png",
  "/manifest.webmanifest",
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
