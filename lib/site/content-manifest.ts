import { siteContentManifest } from "./content-manifest.generated.mjs";
import type { GeneratedSiteContentManifest } from "./content-manifest-types";

/**
 * Accès typé au manifeste précompilé du Site et du journal des versions.
 *
 * Retourne `null` uniquement si `MAI_SITE_LIVE_FS_SCAN=1` est explicitement
 * posé en développement local, afin de permettre l'édition à chaud des fichiers
 * Markdown sans régénérer le manifeste. En production (Vercel et Cloudflare
 * Workers), la lecture reste 100 % en mémoire (zéro `node:fs`, zéro parsing
 * synchrone).
 */
export function getSiteContentManifest(): GeneratedSiteContentManifest | null {
  if (process.env.MAI_SITE_LIVE_FS_SCAN === "1") {
    return null;
  }
  if (!(siteContentManifest && Array.isArray(siteContentManifest.articles))) {
    return null;
  }
  return siteContentManifest;
}
