// @ts-nocheck
/**
 * Limites de débit Vibe (mémoire bornée et limiteur partagé Redis) et
 * résolution de l'adresse cliente. Extrait de `config.ts`.
 */
import { getClientIp } from "@/lib/net/client-ip";
import { checkKeyedRateLimit } from "@/lib/ratelimit";

// ─────────────────────────────────────────────
// Rate limiting en mémoire (par clé : ip ou user) — borné contre les fuites RAM
// ─────────────────────────────────────────────
const MAX_RATE_BUCKETS = 10_000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function pruneRateBuckets(now: number): void {
  for (const [entryKey, entry] of rateBuckets) {
    if (now >= entry.resetAt) {
      rateBuckets.delete(entryKey);
    }
  }
  while (rateBuckets.size >= MAX_RATE_BUCKETS) {
    const oldestKey = rateBuckets.keys().next().value;
    if (oldestKey === undefined) break;
    rateBuckets.delete(oldestKey);
  }
}

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  // `>=` et non `>` : à l'instant exact d'expiration la fenêtre est close, et
  // la fenêtre annoncée vaut `windowMs`, pas `windowMs + 1`.
  if (!bucket || now >= bucket.resetAt) {
    if (!bucket && rateBuckets.size >= MAX_RATE_BUCKETS) {
      pruneRateBuckets(now);
    }
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

/**
 * Limiteur PARTAGÉ pour les parcours de sécurité Vibe qui doivent couvrir
 * plusieurs isolates : connexion, inscription, vérification de code, messages
 * mAI, jetons SSE, indicateur de frappe.
 *
 * Le compteur vit dans Redis (`lib/ratelimit.ts`), pas dans un stub qui
 * répondait toujours zéro ligne — ce qui rendait `hits` toujours égal à 1 et
 * neutralisait chaque limite. Quand Redis est indisponible, le moteur applique
 * son repli borné et journalisé (5 essais en production) : la requête n'est
 * jamais « autorisée sans limite » par silence.
 */
export async function rateLimitShared(
  key: string,
  limit: number,
  windowMs: number
): Promise<boolean> {
  try {
    const result = await checkKeyedRateLimit({
      key: `vibe:${key}`,
      limit,
      windowSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
    });
    return result.allowed;
  } catch (error) {
    // Le moteur ne lève que si son propre repli est cassé : refuser est le
    // seul choix qui ne transforme pas une panne en absence de limite.
    console.error(
      "[ratelimit] Limiteur partagé Vibe indisponible:",
      error instanceof Error ? error.message : String(error)
    );
    return false;
  }
}

/**
 * Adresse cliente pour les limites de sécurité.
 *
 * L'extraction est déléguée au helper canonique `getClientIp` : la k-ième
 * entrée de X-Forwarded-For en partant de la FIN, avec `TRUSTED_PROXY_COUNT`
 * pour la topologie. Une copie locale (première ou dernière entrée) était
 * soit falsifiable par le client, soit fausse derrière plusieurs proxys.
 */
export function clientIp(c: any): string {
  return getClientIp({
    get: (name: string) => c.req.header(name) ?? null,
  });
}
