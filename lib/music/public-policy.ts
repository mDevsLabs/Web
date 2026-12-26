// Politique de partage public pour mAI Music.
// Un lien partagé `/music/share/<jeton>` est consultable sans connexion :
// jeton strict de 16 à 64 caractères base64url, aucun segment supplémentaire.

import { cheminSansBasePath } from "@/lib/security/proxy-policy";

const CHEMIN_PARTAGE_MUSIQUE = /^\/music\/share\/([A-Za-z0-9_-]{16,64})\/?$/;

/** Vrai si le chemin est exactement `/music/share/<jeton>` (basePath compris). */
export function estMusiquePublique(pathname: string, basePath = ""): boolean {
  const chemin = cheminSansBasePath(pathname, basePath);
  return CHEMIN_PARTAGE_MUSIQUE.test(chemin);
}

/** Extrait le jeton de partage Music, ou null s'il n'est pas conforme. */
export function jetonMusiquePublique(
  pathname: string,
  basePath = ""
): string | null {
  const chemin = cheminSansBasePath(pathname, basePath);
  return CHEMIN_PARTAGE_MUSIQUE.exec(chemin)?.[1] ?? null;
}
