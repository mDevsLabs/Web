import "server-only";

import {
  isAllowedVibeMediaUrl,
  resolveVibeMediaHosts,
} from "@/lib/vibe/media-url";

/**
 * Hôtes de stockage média autorisés, côté serveur.
 *
 * Toutes les URLs publiques possibles sont dérivées de la configuration S3/R2 :
 * `S3_PUBLIC_URL` peut désigner un CDN, et chaque nœud `_1..10` peut avoir le
 * sien. `S3_ENDPOINT`/`Z1_ENDPOINT` sont inclus car `storage.ts` compose une URL
 * publique avec l'endpoint quand aucun `PUBLIC_URL` n'est défini. La liste est
 * relue à chaque appel : une variable ajoutée au déploiement s'applique sans
 * redémarrage du module.
 */
function serverMediaHosts(): string[] {
  const entries: string[] = [
    process.env.VIBE_MEDIA_ALLOWED_HOSTS ?? "",
    process.env.VIBE_CDN_URL ?? "",
    process.env.S3_PUBLIC_URL ?? "",
    process.env.Z1_PUBLIC_URL ?? "",
    process.env.S3_ENDPOINT ?? "",
    process.env.Z1_ENDPOINT ?? "",
  ];
  for (let index = 1; index <= 10; index += 1) {
    entries.push(
      process.env[`S3_PUBLIC_URL_${index}`] ?? "",
      process.env[`S3_PUBLIC_URL${index}`] ?? "",
      process.env[`Z1_PUBLIC_URL_${index}`] ?? "",
      process.env[`Z1_PUBLIC_URL${index}`] ?? ""
    );
  }
  return resolveVibeMediaHosts(entries.join(","));
}

export const VIBE_MEDIA_URL_REJECTED_MESSAGE =
  "URL média refusée : seuls les fichiers du stockage Vibe sont autorisés.";

/** Validation serveur, à appliquer à toute écriture dans `media_assets`. */
export function isAllowedVibeMediaUrlServer(url: unknown): boolean {
  return isAllowedVibeMediaUrl(url, serverMediaHosts());
}
