/**
 * Source unique de vérité pour les quotas par forfait.
 * Backend (Val Town) et frontend (Next.js) doivent importer depuis ce fichier.
 * Toute modification des limites doit se faire ici uniquement.
 */

import { legacyIdentityMatchEnabled } from "@/lib/auth/legacy-identity";

// Limites de tokens hebdomadaires (Input + Output) — utilisées pour weekly_usage
export const TIER_TOKEN_LIMITS: Record<string, number> = {
  Free: 20_000_000,
  Max: 100_000_000,
  Plus: 40_000_000,
  Pro: 60_000_000,
};

/**
 * Normalise un nom de forfait vers la casse des tables de quotas.
 * Accepte les variantes historiques françaises (« Gratuit », « gratuit »).
 */
function normalizeTierKey(tier?: string | null): string {
  const raw = (tier || "Free").trim();
  const lower = raw.toLowerCase();
  if (lower === "max") return "Max";
  if (lower === "pro") return "Pro";
  if (lower === "plus") return "Plus";
  return "Free";
}

/**
 * Limite de tokens d'un forfait, ou `null` si le forfait est inconnu.
 * Utilisée quand l'absence de limite antérieure doit rester distinguable du forfait
 * gratuit (affichage d'un écart avant/après).
 */
export function resolveTierTokenLimit(tier?: string | null): number | null {
  if (!tier || !tier.trim()) return null;
  const key = normalizeTierKey(tier);
  return TIER_TOKEN_LIMITS[key] ?? null;
}

/**
 * Résout la limite de tokens d'un forfait en normalisant la casse.
 *
 * Cette table ne portait historiquement aucun alias minuscule, alors que toutes les
 * autres familles de quotas en ont un et sont résolues via un accesseur
 * case-insensitive. Un `tier` reçu en minuscules ("pro") retombait donc sur le
 * forfait Free et l'interface annonçait 20 M au lieu de 60 M.
 */
export function getTierTokenLimit(tier?: string | null): number {
  return resolveTierTokenLimit(tier) ?? TIER_TOKEN_LIMITS.Free;
}

// Compat: ancien nom utilisé dans config.ts / models.ts
export const TIER_LIMITS = TIER_TOKEN_LIMITS;

// Limites de tokens Speech hebdomadaires — utilisées pour weekly_speech_usage
export const TIER_SPEECH_LIMITS: Record<string, number> = {
  Free: 30_000_000,
  free: 30_000_000,
  Gratuit: 30_000_000,
  gratuit: 30_000_000,
  Max: 300_000_000,
  max: 300_000_000,
  Plus: 75_000_000,
  Pro: 150_000_000,
  plus: 75_000_000,
  pro: 150_000_000,
};

// Alias pour compatibilité : getTierSpeechLimit reste l'accesseur principal
export function getTierSpeechLimit(tier?: string | null): number {
  const t = (tier || "Free").toLowerCase().trim();
  if (t === "max") return 300_000_000;
  if (t === "pro") return 150_000_000;
  if (t === "plus") return 75_000_000;
  return 30_000_000;
}

// Limites quotidiennes de génération d'images — utilisées pour mprojects_daily_image_usage
export const TIER_DAILY_IMAGE_LIMITS: Record<string, number> = {
  Free: 5,
  free: 5,
  Gratuit: 5,
  gratuit: 5,
  Max: 35,
  max: 35,
  Plus: 10,
  Pro: 20,
  plus: 10,
  pro: 20,
};

export function getTierDailyImageLimit(tier?: string | null): number {
  const t = (tier || "Free").toLowerCase().trim();
  if (t === "max") return 35;
  if (t === "pro") return 20;
  if (t === "plus") return 10;
  return 5;
}

// Limites de stockage Cloud par tier (en bytes) — SSOT: Free 10GiB / Plus 20GiB / Pro 40GiB / Max 60GiB
const GIB = 1024 * 1024 * 1024;

export const STORAGE_LIMITS_BYTES: Record<string, number> = {
  Free: 10 * GIB,
  // Aliases
  free: 10 * GIB,
  Gratuit: 10 * GIB,
  gratuit: 10 * GIB,
  Max: 60 * GIB,
  max: 60 * GIB,
  Plus: 20 * GIB,
  Pro: 40 * GIB,
  plus: 20 * GIB,
  pro: 40 * GIB,
};
// Alias pour compat frontend (ancien CLOUD_STORAGE_LIMITS de mai-api.ts)
export const CLOUD_STORAGE_LIMITS = STORAGE_LIMITS_BYTES;

export function getTierStorageLimit(tier?: string | null): number {
  const t = (tier || "Free").toLowerCase().trim();
  if (t === "max") return 60 * GIB;
  if (t === "pro") return 40 * GIB;
  if (t === "plus") return 20 * GIB;
  return 10 * GIB;
}

export function formatStorageBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 Mo";
  const gb = 1024 * 1024 * 1024;
  const mb = 1024 * 1024;
  if (bytes >= gb) {
    const val = bytes / gb;
    return `${val % 1 === 0 ? val.toFixed(0) : val.toFixed(1)} Go`;
  }
  const val = bytes / mb;
  return `${val % 1 === 0 ? val.toFixed(0) : val.toFixed(1)} Mo`;
}

/**
 * Calcule l'augmentation temporaire de quota active pour un utilisateur et un type de service.
 * Seul l'ID canonique (et la cible globale `'all'`) est accepté par défaut ;
 * les variantes héritées ne sont admises qu'avec `CHAT_OWNER_LEGACY_MATCH=true`.
 */
export async function getUserQuotaBoost(
  sql: any,
  userId: string | null | undefined,
  quotaType: "mai" | "images" | "audio"
): Promise<number> {
  if (!sql || !userId) return 0;
  try {
    const ownerIds = new Set<string>([String(userId)]);
    if (legacyIdentityMatchEnabled()) {
      const identities = await sql`
        SELECT id::text AS id, email, username
        FROM users
        WHERE id::text = ${userId}::text
           OR (email IS NOT NULL AND LOWER(email) = LOWER(${userId}::text))
           OR (username IS NOT NULL AND LOWER(username) = LOWER(${userId}::text))
        ORDER BY (id::text = ${userId}::text) DESC, id
        LIMIT 1
      `;
      const identity = identities[0];
      if (identity) {
        for (const value of [identity.id, identity.email, identity.username]) {
          if (value) ownerIds.add(String(value));
        }
      }
    }
    const rows = await sql`
      SELECT COALESCE(SUM(boost_amount), 0) as total_boost
      FROM user_quota_boosts
      WHERE (
        user_id = 'all'
        OR user_id = ANY(${[...ownerIds]}::text[])
      )
        AND quota_type = ${quotaType}
        AND is_active = TRUE
        AND starts_at <= NOW()
        AND expires_at >= NOW()
    `;
    return Number(rows[0]?.total_boost || 0);
  } catch {
    return 0;
  }
}
