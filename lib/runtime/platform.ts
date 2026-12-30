/**
 * Détection pure et centralisée de la plateforme d'exécution (Vercel,
 * Cloudflare Workers ou Node.js classique).
 *
 * Module volontairement sans `server-only` afin d'être utilisable dans
 * `proxy.ts`, les utilitaires partagés et les tests unitaires.
 */

export type DeployTarget = "cloudflare" | "node" | "vercel";

type EnvMap = Record<string, string | undefined>;

function isTruthyFlag(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

/**
 * Indique si un marqueur d'environnement Cloudflare est présent (Workers
 * runtime, Workers Builds CI ou Cloudflare Pages).
 */
export function hasCloudflareEnvMarker(env: EnvMap = process.env): boolean {
  return Boolean(
    isTruthyFlag(env.CLOUDFLARE) ||
      isTruthyFlag(env.WORKERS_CI) ||
      isTruthyFlag(env.CF_PAGES) ||
      env.BUILD_TARGET?.trim().toLowerCase() === "cloudflare"
  );
}

/**
 * Indique si le code s'exécute dans Cloudflare Workers (détection par
 * variables d'environnement ou par `navigator.userAgent === "Cloudflare-Workers"`).
 */
export function isCloudflareRuntime(
  env?: EnvMap,
  userAgent?: string | null
): boolean {
  const effectiveEnv = env ?? process.env;
  if (hasCloudflareEnvMarker(effectiveEnv)) {
    return true;
  }
  const ua =
    userAgent === undefined
      ? env === undefined && typeof navigator !== "undefined"
        ? navigator.userAgent
        : null
      : userAgent;
  return ua === "Cloudflare-Workers";
}

/**
 * Indique si le code s'exécute sur Vercel (runtime serveur ou build Vercel).
 */
export function isVercelRuntime(env: EnvMap = process.env): boolean {
  return isTruthyFlag(env.VERCEL) || Boolean(env.VERCEL_ENV?.trim());
}

/**
 * Indique si le déploiement courant correspond à un environnement de preview
 * Cloudflare (Workers Builds sur branche non-production ou `MAI_DEPLOY_ENV=preview`).
 */
export function isCloudflarePreview(
  env?: EnvMap,
  userAgent?: string | null
): boolean {
  const effectiveEnv = env ?? process.env;
  if (!isCloudflareRuntime(env, userAgent)) {
    return false;
  }
  if (effectiveEnv.MAI_DEPLOY_ENV?.trim().toLowerCase() === "preview") {
    return true;
  }
  const workersBranch = effectiveEnv.WORKERS_CI_BRANCH?.trim();
  if (workersBranch && workersBranch !== "main") {
    return true;
  }
  const pagesBranch = effectiveEnv.CF_PAGES_BRANCH?.trim();
  if (pagesBranch && pagesBranch !== "main") {
    return true;
  }
  return false;
}

/**
 * Résout la cible de déploiement active.
 */
export function resolveDeployTarget(
  env?: EnvMap,
  userAgent?: string | null
): DeployTarget {
  if (isCloudflareRuntime(env, userAgent)) {
    return "cloudflare";
  }
  if (isVercelRuntime(env ?? process.env)) {
    return "vercel";
  }
  return "node";
}
