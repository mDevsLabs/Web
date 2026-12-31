/**
 * Détection pure et centralisée de la plateforme d'exécution (Vercel,
 * Netlify, Cloudflare Workers ou Node.js classique).
 *
 * Module volontairement sans `server-only` afin d'être utilisable dans
 * `proxy.ts`, les utilitaires partagés et les tests unitaires.
 */

export type DeployTarget = "cloudflare" | "netlify" | "node" | "vercel";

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
 * Indique si un marqueur d'environnement Netlify est présent (build CI,
 * runtime Functions/Edge ou cible compilée `NEXT_PUBLIC_DEPLOY_TARGET=netlify`).
 */
export function hasNetlifyEnvMarker(env: EnvMap = process.env): boolean {
  return Boolean(
    isTruthyFlag(env.NETLIFY) ||
      isTruthyFlag(env.NETLIFY_LOCAL) ||
      env.BUILD_TARGET?.trim().toLowerCase() === "netlify" ||
      env.NEXT_PUBLIC_DEPLOY_TARGET?.trim().toLowerCase() === "netlify" ||
      Boolean(env.NETLIFY_IMAGES_CDN_DOMAIN?.trim())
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
 * Indique si le code s'exécute sur Netlify (build ou runtime Functions/Edge).
 */
export function isNetlifyRuntime(env: EnvMap = process.env): boolean {
  return hasNetlifyEnvMarker(env);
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
 * Indique si le déploiement courant correspond à une prévisualisation ou à un
 * déploiement de branche Netlify (`deploy-preview`, `branch-deploy`, branche
 * hors `main` ou `MAI_DEPLOY_ENV=preview`).
 *
 * Prend en charge les variables runtime Netlify (`CONTEXT`, `BRANCH`) ainsi
 * que leur repli inliné au build (`NEXT_PUBLIC_NETLIFY_CONTEXT`,
 * `NEXT_PUBLIC_NETLIFY_BRANCH`) lorsque les Functions ne reçoivent pas les
 * variables build-only.
 */
export function isNetlifyPreview(env: EnvMap = process.env): boolean {
  if (!isNetlifyRuntime(env)) {
    return false;
  }
  if (env.MAI_DEPLOY_ENV?.trim().toLowerCase() === "preview") {
    return true;
  }
  const context = (env.CONTEXT || env.NEXT_PUBLIC_NETLIFY_CONTEXT)
    ?.trim()
    .toLowerCase();
  if (context === "deploy-preview" || context === "branch-deploy") {
    return true;
  }
  const branch = (env.BRANCH || env.NEXT_PUBLIC_NETLIFY_BRANCH)?.trim();
  if (branch && branch !== "main") {
    return true;
  }
  return false;
}

/**
 * Indique si le déploiement courant correspond à une preview serverless
 * (Cloudflare Preview ou Netlify Preview/Branch Deploy), où Redis TCP peut ne
 * pas être provisionné et où un repli local borné / cookie scellé est autorisé.
 */
export function isServerlessPreview(
  env?: EnvMap,
  userAgent?: string | null
): boolean {
  const effectiveEnv = env ?? process.env;
  return isCloudflarePreview(env, userAgent) || isNetlifyPreview(effectiveEnv);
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
  const effectiveEnv = env ?? process.env;
  if (isNetlifyRuntime(effectiveEnv)) {
    return "netlify";
  }
  if (isVercelRuntime(effectiveEnv)) {
    return "vercel";
  }
  return "node";
}
