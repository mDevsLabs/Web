/**
 * Source d'affichage des images générées — client-safe, pur.
 *
 * POURQUOI CE MODULE
 *
 * Les modèles FLUX répondent avec `result.sample`, une URL hébergée sur le CDN
 * du fournisseur (CometAPI). Cette origine n'est pas dans l'`img-src` de la
 * CSP : le navigateur refusait l'`<img>` (texte alternatif visible) alors que
 * « Télécharger » fonctionnait, l'ancre ouvrant l'URL directe.
 *
 * Plutôt que d'ouvrir la CSP à un hôte tiers dont les URLs peuvent changer,
 * l'image est servie par notre origine via `/api/images/proxy`, qui
 * n'accepte QUE ces hôtes fournisseurs (liste ci-dessous) et exige une
 * session. Cette fonction ne touche jamais aux `data:`, `blob:` ni aux URLs
 * de notre propre stockage : elle ne réécrit que ce qu'elle connaît.
 */

import { formatImageSrc } from "@/lib/utils";

/** Chemin du proxy same-origin (cf. `app/(chat)/api/images/proxy/route.ts`). */
export const IMAGE_PROXY_PATH = "/api/images/proxy";

/**
 * Suffixes d'hôtes servis par le fournisseur d'images. Volontairement
 * restrictif : le proxy est authentifié mais ne doit jamais devenir un relais
 * ouvert. Ajouter un fournisseur ici ajoute aussi la validation du proxy.
 */
export const PROVIDER_IMAGE_HOSTS = ["cometapi.com"] as const;

/** Vrai si l'hôte appartient à un fournisseur d'images autorisé. */
export function isProviderImageHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  return PROVIDER_IMAGE_HOSTS.some(
    (provider) => host === provider || host.endsWith(`.${provider}`)
  );
}

/** Vrai si l'URL est une URL HTTPS du fournisseur (jamais HTTP). */
export function isProviderImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    return isProviderImageHost(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * URL à mettre dans un `<img src>` ou un aperçu plein écran.
 * Une URL fournisseur passe par le proxy ; tout le reste (data:, blob:,
 * relatif, stockage propre) est rendu tel quel par `formatImageSrc`.
 */
export function toDisplayImageSrc(url?: string | null): string {
  const src = formatImageSrc(url);
  if (!src || !isProviderImageUrl(src)) {
    return src;
  }
  return `${IMAGE_PROXY_PATH}?src=${encodeURIComponent(src)}`;
}
