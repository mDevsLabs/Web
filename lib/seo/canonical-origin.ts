/**
 * ORIGINE CANONIQUE DE L'APPLICATION.
 *
 * `metadataBase` pointait sur `https://mai.val.run`, l'ancien hôte API historique.
 * Toutes les URL absolues des métadonnées (Open Graph, Twitter, icônes) étaient
 * donc construites sur une origine qui n'héberge pas les pages : les
 * prévisualiseurs de partage recevaient des liens vers un service en
 * décommissionnement.
 *
 * L'ordre de résolution suit celui de `lib/cron/schedule.ts` et de
 * `lib/site/app-url.ts` : la variable explicite d'abord, puis l'URL de
 * déploiement Vercel, puis le repli. L'hôte du backend historique est REFUSÉ
 * même s'il est configuré par erreur — c'est une origine d'API, pas une origine
 * de site.
 */

import { isNetlifyRuntime } from "@/lib/runtime/platform";

export const CANONICAL_ORIGIN_FALLBACK = "https://mai-officiel.vercel.app";

const LEGACY_API_HOSTS = new Set(["mai.val.run", "www.mai.val.run"]);

type Env = Record<string, string | undefined>;

function originOf(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return null;
    }
    if (LEGACY_API_HOSTS.has(url.hostname.toLowerCase())) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function vercelOrigin(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }
  return originOf(
    trimmed.startsWith("http://") || trimmed.startsWith("https://")
      ? trimmed
      : `https://${trimmed}`
  );
}

export function resolveCanonicalOrigin(env: Env = process.env): string {
  const candidates = [
    originOf(env.NEXT_PUBLIC_APP_URL),
    originOf(env.APP_URL),
    originOf(env.AUTH_URL),
    vercelOrigin(env.VERCEL_PROJECT_PRODUCTION_URL),
    vercelOrigin(env.VERCEL_URL),
    originOf(env.CF_PAGES_URL),
    originOf(env.DEPLOY_PRIME_URL),
    originOf(env.NEXT_PUBLIC_NETLIFY_DEPLOY_PRIME_URL),
    originOf(env.DEPLOY_URL),
    originOf(env.NEXT_PUBLIC_NETLIFY_DEPLOY_URL),
    isNetlifyRuntime(env) ? originOf(env.URL) : null,
  ];
  for (const candidate of candidates) {
    if (candidate) {
      return candidate;
    }
  }
  return CANONICAL_ORIGIN_FALLBACK;
}
