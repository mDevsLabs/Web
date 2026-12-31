import { isNetlifyRuntime } from "@/lib/runtime/platform";

/**
 * Résolution de l'URL publique de base pour les endpoints CRON.
 *
 * Module pur sans `"server-only"` afin de rester testable unitairement et
 * partageable entre `lib/cron/schedule.ts` et `lib/security/cron-auth.ts`.
 */
export function getCronBaseUrl(
  env: Record<string, string | undefined> = process.env
): string | null {
  const explicit =
    env.APP_URL?.trim() ||
    env.NEXT_PUBLIC_APP_URL?.trim() ||
    env.AUTH_URL?.trim();
  if (explicit) {
    return explicit.replace(/\/+$/, "");
  }

  const vercelProd = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd) {
    return vercelProd.startsWith("http")
      ? vercelProd.replace(/\/+$/, "")
      : `https://${vercelProd.replace(/\/+$/, "")}`;
  }

  const vercelUrl = env.VERCEL_URL?.trim();
  if (vercelUrl) {
    return vercelUrl.startsWith("http")
      ? vercelUrl.replace(/\/+$/, "")
      : `https://${vercelUrl.replace(/\/+$/, "")}`;
  }

  const cfPagesUrl = env.CF_PAGES_URL?.trim();
  if (cfPagesUrl) {
    return cfPagesUrl.startsWith("http")
      ? cfPagesUrl.replace(/\/+$/, "")
      : `https://${cfPagesUrl.replace(/\/+$/, "")}`;
  }

  const netlifyUrl =
    env.DEPLOY_PRIME_URL?.trim() ||
    (isNetlifyRuntime(env) ? env.URL?.trim() : undefined);
  if (netlifyUrl) {
    return netlifyUrl.startsWith("http")
      ? netlifyUrl.replace(/\/+$/, "")
      : `https://${netlifyUrl.replace(/\/+$/, "")}`;
  }

  return null;
}
