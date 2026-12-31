/**
 * Lecture UNIQUE du secret de signature des JWT de session.
 *
 * Trois modules lisaient l'environnement chacun à leur manière
 * (`lib/auth/session.ts`, `lib/auth/server-auth.ts`, `lib/site/session-auth.ts`),
 * avec deux défauts : aucune longueur minimale, et un repli silencieux sur
 * `JWT_SECRET` même en production. Un secret court se casse hors ligne, et un
 * secret générique partagé avec un autre service permettait de signer des
 * jetons de session depuis ce service.
 *
 * Règles (fail-closed) :
 *  • `MAI_JWT_SECRET` est le seul nom accepté en production ;
 *  • le secret doit faire au moins 32 octets ;
 *  • en développement, `JWT_SECRET` reste toléré (un seul secret local), mais
 *    la longueur minimale s'applique aussi.
 */
import {
  hasCloudflareEnvMarker,
  isNetlifyRuntime,
} from "@/lib/runtime/platform";

export const MIN_JWT_SECRET_BYTES = 32;

const DEV_FALLBACK = "JWT_SECRET";
const DEV_EPHEMERAL_ENV = "MAI_DEV_EPHEMERAL_JWT_SECRET";
const DEV_EPHEMERAL_GLOBAL_KEY = "__maiDevEphemeralJwtSecretBytes";
const DEV_EPHEMERAL_WARN_KEY = "__maiDevEphemeralJwtSecretWarned";

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * Indique si le processus tourne en développement local interactif (jamais en
 * production, preview cloud, CI, conteneur ni suite de tests).
 */
export function isLocalDevFallbackAllowed(): boolean {
  if (process.env.NODE_ENV !== "development") {
    return false;
  }
  return !(
    process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    hasCloudflareEnvMarker() ||
    isNetlifyRuntime() ||
    process.env.CI ||
    process.env.STAGING ||
    process.env.RAILWAY_ENVIRONMENT ||
    process.env.FLY_APP_NAME ||
    process.env.RENDER ||
    process.env.HEROKU_APP_NAME ||
    process.env.K_SERVICE ||
    process.env.KUBERNETES_SERVICE_HOST ||
    process.env.ECS_CONTAINER_METADATA_URI ||
    process.env.ECS_CONTAINER_METADATA_URI_V4 ||
    process.env.VITEST ||
    process.env.PLAYWRIGHT ||
    process.env.PLAYWRIGHT_TEST_BASE_URL ||
    process.env.CI_PLAYWRIGHT
  );
}

function getOrCreateLocalDevEphemeralSecret(): Uint8Array | null {
  if (!isLocalDevFallbackAllowed()) {
    return null;
  }

  const g = globalThis as Record<string, unknown>;
  if (!g[DEV_EPHEMERAL_WARN_KEY]) {
    g[DEV_EPHEMERAL_WARN_KEY] = true;
    console.warn(
      "[auth] MAI_JWT_SECRET absent en développement local : utilisation d'un secret éphémère de session (ajoutez MAI_JWT_SECRET dans .env.local pour persister vos sessions entre redémarrages)."
    );
  }

  const fromDevLauncher = process.env[DEV_EPHEMERAL_ENV]?.trim();
  if (fromDevLauncher) {
    const encoded = new TextEncoder().encode(fromDevLauncher);
    if (encoded.byteLength >= MIN_JWT_SECRET_BYTES) {
      return encoded;
    }
  }

  const existing = g[DEV_EPHEMERAL_GLOBAL_KEY];
  if (
    existing instanceof Uint8Array &&
    existing.byteLength >= MIN_JWT_SECRET_BYTES
  ) {
    return existing;
  }

  const generated = new Uint8Array(MIN_JWT_SECRET_BYTES);
  globalThis.crypto.getRandomValues(generated);
  g[DEV_EPHEMERAL_GLOBAL_KEY] = generated;
  return generated;
}

/**
 * Secret utilisable, ou `null` si absent / invalide.
 *
 * Le `null` n'est pas un refus : `lib/auth/session.ts` s'en sert pour déléguer
 * la vérification à l'API émettrice (elle seule est autorité). La signature,
 * elle, passe par `requireMaiJwtSecret` et échoue explicitement.
 *
 * En développement local uniquement (hors prod/CI/Vercel/tests) et si aucune
 * variable `MAI_JWT_SECRET` ni `JWT_SECRET` n'est renseignée, un secret
 * éphémère de 32 octets est généré pour permettre la connexion locale sans
 * affaiblir la posture fail-closed en production.
 */
const jwtTextEncoder = new TextEncoder();
let cachedSecretRaw: string | null = null;
let cachedSecretBytes: Uint8Array | null = null;

export function readMaiJwtSecret(): Uint8Array | null {
  const primary = process.env.MAI_JWT_SECRET?.trim();
  const fallback = process.env.JWT_SECRET?.trim();
  if (isProduction() && !primary) {
    return null;
  }
  const secret = primary || fallback;
  if (!secret) {
    return getOrCreateLocalDevEphemeralSecret();
  }
  if (cachedSecretRaw === secret && cachedSecretBytes) {
    return cachedSecretBytes;
  }
  const encoded = jwtTextEncoder.encode(secret);
  if (encoded.byteLength < MIN_JWT_SECRET_BYTES) {
    return null;
  }
  cachedSecretRaw = secret;
  cachedSecretBytes = encoded;
  return encoded;
}

/** Variante stricte pour les chemins qui SIGNENT (l'absence est une erreur). */
export function requireMaiJwtSecret(): Uint8Array {
  const secret = readMaiJwtSecret();
  if (secret) {
    return secret;
  }
  const present =
    process.env.MAI_JWT_SECRET?.trim() || process.env.JWT_SECRET?.trim();
  if (!present) {
    throw new Error(
      isProduction()
        ? "MAI_JWT_SECRET manquant : la signature de session est indisponible en production."
        : "MAI_JWT_SECRET manquant : configurez un secret d'au moins 32 octets."
    );
  }
  if (isProduction() && !process.env.MAI_JWT_SECRET?.trim()) {
    throw new Error(
      `MAI_JWT_SECRET est obligatoire en production : le repli ${DEV_FALLBACK} n'est pas accepté.`
    );
  }
  throw new Error(
    `MAI_JWT_SECRET doit faire au moins ${MIN_JWT_SECRET_BYTES} octets.`
  );
}
