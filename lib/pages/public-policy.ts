// Politique du partage public.
//
// Le proxy redirige tout visiteur non connecté vers /site. Une page partagée
// doit au contraire rester lisible sans session : cette exemption est donc
// volontairement étroite — un seul segment de jeton, 20 à 64 caractères
// base64url, aucun pourcent-encodage, aucun segment supplémentaire.

import { cheminSansBasePath } from "@/lib/security/proxy-policy";

const CHEMIN_PARTAGE = /^\/p\/([A-Za-z0-9_-]{20,64})\/?$/;

export const PUBLIC_PAGE_SEGMENT_MIN = 20;
export const PUBLIC_PAGE_SEGMENT_MAX = 64;

/** Vrai si le chemin est exactement `/p/<jeton>` (basePath compris). */
export function estPagePublique(pathname: string, basePath = ""): boolean {
  const chemin = cheminSansBasePath(pathname, basePath);
  return CHEMIN_PARTAGE.test(chemin);
}

/** Extrait le jeton d'un chemin public, ou null s'il n'a pas la bonne forme. */
export function jetonPagePublique(
  pathname: string,
  basePath = ""
): string | null {
  const chemin = cheminSansBasePath(pathname, basePath);
  return CHEMIN_PARTAGE.exec(chemin)?.[1] ?? null;
}
