import 'server-only';

import crypto from 'crypto';
import { neon } from '@neondatabase/serverless';
import { TIER_REQUEST_LIMITS, getTierQuotaLimit, getUserQuotaBoost } from './tiers';
import { getApiKeyRef } from './api-key-ref';

import type { ApiKeyMetadata, CreatedApiKeyResult } from './api-key-types';

export type { ApiKeyMetadata, CreatedApiKeyResult } from './api-key-types';

// Memory fallback store (au cas où la DB locale/distant n'est pas encore connectée)
// Repli mémoire quand la base n'est pas joignable. Aucun secret n'y est
// conservé : uniquement l'empreinte (comparaison) et la référence publique
// (affichage). Un secret en clair en mémoire serait une fuite de plus, sans
// utilité puisque la clé n'est jamais réaffichée après sa création.
const memoryKeysStore: Map<string, {
  id: string;
  userId: string;
  name: string;
  prefix: string;
  hash: string;
  createdAt: string;
  lastUsedAt: string | null;
  usageCount: number;
  maxLimit: number | null;
  isActive: boolean;
  plan: string;
}> = new Map();

export function getDb() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  return neon(url);
}

/**
 * La colonne `plan` de `mprojects_api_keys` a longtemps hosted deux notions
 * contradictoires : le NOM de la clé (écrit à la création et à la mise à jour) et
 * le FORFAIT de l'abonné (écrit par l'activation d'un code d'abonnement). Un simple
 * upgrade d'abonnement écrasait donc le nom de toutes les clés du compte.
 *
 * `key_name` est la colonne dédiée au nom. `plan` redevient le forfait. La migration
 * est idempotente et appliquée paresseusement au premier accès à la table ; les
 * lectures retombent sur `plan` pour les lignes créées avant la migration.
 */
let keyNameColumnChecked = false;

async function ensureKeyNameColumn(db: ReturnType<typeof getDb>): Promise<boolean> {
  if (!db || keyNameColumnChecked) return keyNameColumnChecked;
  try {
    await db`ALTER TABLE mprojects_api_keys ADD COLUMN IF NOT EXISTS key_name TEXT`;
    // Recopie fige le contenu historique de `plan` comme nom de clé avant que
    // `plan` ne soit réattribué au forfait. Sans cela, la prochaine activation
    // d'abonnement aurait définitivement écrasé le nom des clés existantes.
    await db`
      UPDATE mprojects_api_keys
      SET key_name = plan
      WHERE key_name IS NULL AND plan IS NOT NULL AND plan <> ''
    `;
    keyNameColumnChecked = true;
  } catch (err) {
    // Base non migrable (ou absente) : on continue en lecture de secours sur `plan`.
    console.warn('Colonne key_name indisponible, repli sur plan:', err);
    keyNameColumnChecked = false;
  }
  return keyNameColumnChecked;
}

/** Nom d'une clé, avec repli sur l'ancienne colonne `plan` pour l'historique. */
function readKeyName(row: { key_name?: unknown; plan?: unknown }): string {
  const fromNewColumn = row.key_name;
  if (typeof fromNewColumn === 'string' && fromNewColumn.trim()) return fromNewColumn;
  const fromLegacy = row.plan;
  if (typeof fromLegacy === 'string' && fromLegacy.trim()) return fromLegacy;
  return 'Clé API';
}

// Calcule le hash SHA-256 d'un secret en clair. C'est la SEULE forme stockée.
export function hashSecretKey(secretKey: string): string {
  return crypto.createHash('sha256').update(secretKey).digest('hex');
}

/** Une empreinte est 64 hexadécimaux : elle ne ressemble jamais à un secret. */
function isHashedKey(value: unknown): boolean {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

/**
 * Comparaison à temps constant de deux secrets. On compare les empreintes pour
 * que la longueur des entrées n'influence pas la durée (et pour ne pas dépendre
 * de `timingSafeEqual`, qui exige des buffers de même taille).
 */
function secretsEqual(a: string, b: string): boolean {
  const left = crypto.createHash('sha256').update(a).digest();
  const right = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(left, right);
}

/**
 * Colonnes publiques de la clé (référence + quatre derniers caractères).
 * Ajoutées paresseusement, comme `key_name`, pour les bases non migrées.
 */
let keyColumnsChecked = false;

async function ensureKeyColumns(db: ReturnType<typeof getDb>): Promise<boolean> {
  if (!db || keyColumnsChecked) return keyColumnsChecked;
  try {
    await db`ALTER TABLE mprojects_api_keys ADD COLUMN IF NOT EXISTS key_prefix TEXT`;
    await db`ALTER TABLE mprojects_api_keys ADD COLUMN IF NOT EXISTS key_last4 TEXT`;
    await db`CREATE INDEX IF NOT EXISTS mprojects_api_keys_key_prefix_idx ON mprojects_api_keys (key_prefix)`;
    keyColumnsChecked = true;
  } catch (err) {
    console.warn('Colonnes key_prefix/key_last4 indisponibles:', err);
    keyColumnsChecked = false;
  }
  return keyColumnsChecked;
}

/**
 * La référence publique d'une clé est calculée par `lib/api-key-ref.ts`, module pur
 * également consommé par les composants clients. Ré-exportée ici pour que les
 * appelants historiques continuent de résoudre depuis ce module.
 */
export { getApiKeyRef };

/** Valide une référence sans caractère générique ni espace. */
export function isValidApiKeyRef(keyRef: string | null | undefined): keyRef is string {
  if (!keyRef || keyRef.length > 64 || keyRef !== keyRef.trim()) return false;
  if (/^mai-(?:free|plus|pro|max)-[A-Z0-9]{5}$/i.test(keyRef)) return true;
  if (/^mai_live[A-Za-z0-9_-]{3}$/.test(keyRef)) return true;
  if (/^mp-[A-Za-z0-9_-]{8}$/.test(keyRef)) return true;
  if (/^sk_mp_[A-Za-z0-9_-]{5}$/.test(keyRef)) return true;
  return false;
}

/**
 * Résout tous les identifiants possibles d'un utilisateur (id, username, email)
 * pour retrouver ses clés quel que soit l'identifiant utilisé à la création.
 */
async function getUserIdentifiers(db: any, userId: string): Promise<string[]> {
  const ids = [userId];
  try {
    const rows = await db`
      SELECT id, username, email FROM users
      WHERE id::text = ${userId}::text OR username = ${userId}::text OR email = ${userId}::text
      LIMIT 1
    `;
    if (rows[0]) {
      if (rows[0].id) ids.push(String(rows[0].id));
      if (rows[0].username) ids.push(String(rows[0].username));
      if (rows[0].email) ids.push(String(rows[0].email));
    }
  } catch {}
  return [...new Set(ids)];
}

/**
 * Réservation atomique d'une unité de quota global.
 *
 * POURQUOI : lire la somme des `request_count`, la comparer au plafond, puis
 * incrémenter dans une seconde requête laisse passer toutes les requêtes
 * simultanées au seuil — chacune lit la même somme et toutes incrémentent.
 *
 * ICI : le verrou consultatif de transaction sérialise les réservations du
 * même compte, puis l'incrément est conditionné à la somme relue DANS LA
 * MÊME instruction. Le nombre de lignes retournées tranche : zéro ligne =
 * quota refusé, jamais un succès implicite.
 */
async function reserveGlobalRequestSlot(
  db: any,
  identifiers: readonly string[],
  tierLimit: number,
  preferredKeyHash?: string | null,
): Promise<{
  keyHash: string | null;
  reason?: 'quota' | 'no_key';
  reserved: boolean;
  total: number;
}> {
  const lockKey = `mprojects_api_keys:${[...identifiers].sort().join('|')}`;
  const preferred = preferredKeyHash ?? null;

  const results = await db.transaction([
    // Le verrou est tenu jusqu'à la fin de la transaction : la seconde
    // réservation concurrente attend, puis son UPDATE voit la somme à jour.
    db`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`,
    db`
      WITH candidate AS (
        SELECT api_key
        FROM mprojects_api_keys
        WHERE user_id = ANY(${identifiers})
          AND is_active IS NOT FALSE
          AND (${preferred}::text IS NULL OR api_key = ${preferred}::text)
          AND (max_limit IS NULL OR request_count < max_limit)
        ORDER BY created_at DESC
        LIMIT 1
      ), totals AS (
        SELECT COALESCE(SUM(request_count), 0)::bigint AS total
        FROM mprojects_api_keys
        WHERE user_id = ANY(${identifiers})
      )
      UPDATE mprojects_api_keys AS k
      SET request_count = k.request_count + 1, last_used_at = NOW()
      FROM candidate AS c, totals AS t
      WHERE k.api_key = c.api_key
        AND t.total < ${tierLimit}::bigint
      RETURNING k.api_key, (t.total + 1)::bigint AS total
    `,
  ]);

  const rows = (results?.[1] ?? []) as Array<{ api_key: string; total: string | number }>;
  if (rows.length === 1) {
    return {
      keyHash: rows[0].api_key,
      reserved: true,
      total: Number(rows[0].total || 0),
    };
  }

  // Aucune réservation : distinguer le quota global d'un aucune-clé-active
  // pour que le message affiché soit exact.
  const [totals] = (await db`
    SELECT COALESCE(SUM(request_count), 0)::bigint AS total
    FROM mprojects_api_keys
    WHERE user_id = ANY(${identifiers})
  `) as Array<{ total: string | number }>;
  const total = Number(totals?.total || 0);
  return {
    keyHash: null,
    reason: total >= tierLimit ? 'quota' : 'no_key',
    reserved: false,
    total,
  };
}

function normalizeValidatedPlan(plan: unknown): string {
  const value = String(plan || '').trim().toLowerCase();
  if (value === 'plus' || value === 'pro' || value === 'max') {
    return value.charAt(0).toUpperCase() + value.slice(1);
  }
  return 'Free';
}

function toIsoDate(value: unknown, fallback: string): string {
  if (!value) return fallback;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
}

function generateRandomChars(length: number, charset: string): string {
  let result = '';
  const bytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    result += charset[bytes[i] % charset.length];
  }
  return result;
}

// Génère un secret sécurisé respectant le format : mai-TIER-XXXXX-XXXXXXXX
// 5 caractères majuscules/chiffres (partie 1), puis 8 caractères alphanumériques (partie 2).
// Rétrocompatibilité : les anciennes clés mp-* / mai-TIER-XXXXX-XXXXX (5 chars) restent valides.
export function generateSecretKey(tier: string = 'free'): { secretKey: string; prefix: string } {
  const normalizedTier = ['free', 'plus', 'pro', 'max'].includes(tier.toLowerCase().trim())
    ? tier.toLowerCase().trim()
    : 'free';

  const part1Charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const part2Charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

  const part1 = generateRandomChars(5, part1Charset);
  const part2 = generateRandomChars(8, part2Charset);

  const secretKey = `mai-${normalizedTier}-${part1}-${part2}`;
  const prefix = `mai-${normalizedTier}-${part1}`;
  return {
    secretKey,
    prefix,
  };
}

/**
 * Créer une nouvelle clé API pour un utilisateur.
 * Le secret respecte le format mai-TIER-XXXXX-XXXXXXXX (5 + 8 chars).
 * Rétrocompatibilité : les anciens formats mp-* / mai-TIER-XXXXX-XXXXX restent valides.
 */
export async function createApiKey(userId: string, name: string, maxLimit: number | null = null, tier?: string): Promise<CreatedApiKeyResult> {
  const db = getDb();
  let userTier = tier;
  if (!userTier && db) {
    try {
      const uRows = await db`
        SELECT tier FROM users 
        WHERE id::text = ${userId}::text OR username = ${userId}::text OR email = ${userId}::text 
        LIMIT 1
      `;
      userTier = uRows[0]?.tier || 'free';
    } catch {}
  }

  const keyId = `key_${crypto.randomBytes(8).toString('hex')}`;
  const { secretKey, prefix } = generateSecretKey(userTier || 'free');
  // `api_key` ne reçoit QUE l'empreinte : le secret complet n'existe que dans
  // la réponse de création, une seule fois.
  const hash = hashSecretKey(secretKey);
  const last4 = secretKey.slice(-4);
  const now = new Date().toISOString();
  const plan = normalizeValidatedPlan(userTier);
  let storedInDb = false;

  if (db) {
    try {
      await ensureKeyColumns(db);
      const hasKeyNameColumn = await ensureKeyNameColumn(db);
      // Le nom va dans `key_name`, le forfait dans `plan`. Sur une base non migrée on
      // conserve l'écriture historique dans `plan` pour ne pas perdre le nom.
      if (hasKeyNameColumn) {
        await db`
          INSERT INTO mprojects_api_keys (user_id, api_key, key_prefix, key_last4, key_name, plan, request_count, created_at, max_limit, is_active)
          VALUES (${userId}, ${hash}, ${prefix}, ${last4}, ${name}, ${plan}, 0, ${now}, ${maxLimit}, true)
        `;
      } else {
        await db`
          INSERT INTO mprojects_api_keys (user_id, api_key, key_prefix, key_last4, plan, request_count, created_at, max_limit, is_active)
          VALUES (${userId}, ${hash}, ${prefix}, ${last4}, ${name}, 0, ${now}, ${maxLimit}, true)
        `;
      }
      storedInDb = true;
    } catch (err) {
      console.warn('Persistance DB néon impossible, enregistrement en mémoire:', err);
    }
  }

  // N'ajouter au store mémoire QUE si la DB n'a pas pu être utilisée (évite les doublons)
  if (!storedInDb) {
    memoryKeysStore.set(keyId, {
      id: keyId,
      userId,
      name,
      prefix,
      hash,
      createdAt: now,
      lastUsedAt: null,
      usageCount: 0,
      maxLimit,
      isActive: true,
      plan,
    });
  }

  return {
    id: prefix,
    keyRef: prefix,
    name,
    prefix,
    secretKey,
    createdAt: now,
  };
}

/**
 * Lister les clés API d'un utilisateur. Le résultat ne contient jamais le
 * segment secret : uniquement un keyRef et des métadonnées.
 */
export async function listApiKeys(userId: string): Promise<ApiKeyMetadata[]> {
  const db = getDb();
  const results: ApiKeyMetadata[] = [];
  const seenRefs = new Set<string>();

  if (db) {
    try {
      await ensureKeyNameColumn(db);
      await ensureKeyColumns(db);
      const identifiers = await getUserIdentifiers(db, userId);
      // Plus aucune projection de `api_key` : la liste ne lit que la partie
      // publique. Une ligne historique sans `key_prefix` est simplement omise
      // plutôt que dévoilée via son secret.
      const rows = await db`
        SELECT k.key_prefix, k.key_last4, k.key_name, k.plan, k.request_count, k.created_at,
               k.last_used_at, k.max_limit, k.is_active, u.tier as user_tier
        FROM mprojects_api_keys k
        LEFT JOIN users u
          ON k.user_id = u.id::text OR k.user_id = u.username OR k.user_id = u.email
        WHERE k.user_id = ANY(${identifiers})
        ORDER BY k.created_at DESC
      `;

      for (const row of rows) {
        const keyRef = typeof row.key_prefix === 'string' ? row.key_prefix.trim() : '';
        // Une entrée ne peut être affichée/utilisée sans référence publique
        // non ambiguë. Aucun hash et aucun secret ne sont exposés ici.
        if (!keyRef || !isValidApiKeyRef(keyRef) || seenRefs.has(keyRef)) continue;
        seenRefs.add(keyRef);
        results.push({
          id: keyRef,
          keyRef,
          name: readKeyName(row),
          prefix: keyRef,
          createdAt: toIsoDate(row.created_at, new Date().toISOString()),
          lastUsedAt: row.last_used_at ? toIsoDate(row.last_used_at, new Date().toISOString()) : null,
          usageCount: Number(row.request_count || 0),
          maxLimit: row.max_limit !== undefined && row.max_limit !== null ? Number(row.max_limit) : null,
          isActive: row.is_active !== false,
          plan: normalizeValidatedPlan(row.user_tier),
        });
      }
    } catch (err) {
      console.warn('Erreur de lecture DB des clés API:', err);
    }
  }

  memoryKeysStore.forEach((record) => {
    if (record.userId === userId && !seenRefs.has(record.prefix)) {
      seenRefs.add(record.prefix);
      results.push({
        id: record.prefix,
        keyRef: record.prefix,
        name: record.name,
        prefix: record.prefix,
        createdAt: record.createdAt,
        lastUsedAt: record.lastUsedAt,
        usageCount: record.usageCount,
        maxLimit: record.maxLimit,
        isActive: record.isActive,
        plan: record.plan,
      });
    }
  });

  return results;
}

export interface ResolvedUserApiKey {
  secretKey: string;
  keyRef: string;
  metadata: ApiKeyMetadata;
  plan: string;
}

/**
 * Résout un keyRef public pour le propriétaire indiqué. La propriété et
 * l'activité sont vérifiées avant tout usage ; une collision de préfixe est
 * rejetée plutôt que résolue arbitrairement.
 */
export async function resolveUserApiKeyByRef(
  userId: string,
  keyRef: string,
): Promise<ResolvedUserApiKey | null> {
  if (!isValidApiKeyRef(keyRef)) return null;

  // Le repli mémoire ne peut plus fournir de secret : il n'en stocke plus.
  // Une clé créée hors base reste donc inutilisable pour un usage qui exige le
  // secret complet — c'est le prix de l'absence de stockage en clair.
  const matchingMemory = [...memoryKeysStore.values()].filter(
    (record) => record.userId === userId && record.prefix === keyRef && record.isActive,
  );
  if (matchingMemory.length > 1) return null;
  const resolveFromMemory = () => null;

  const db = getDb();
  if (!db) return resolveFromMemory();

  try {
    await ensureKeyColumns(db);
    const identifiers = await getUserIdentifiers(db, userId);
    const rows = await db`
      SELECT k.user_id, k.api_key, k.key_prefix, k.key_name, k.plan, k.request_count, k.created_at,
             k.last_used_at, k.max_limit, k.is_active, u.tier as user_tier
      FROM mprojects_api_keys k
      LEFT JOIN users u
        ON k.user_id = u.id::text OR k.user_id = u.username OR k.user_id = u.email
      WHERE k.user_id = ANY(${identifiers})
        AND k.is_active IS DISTINCT FROM FALSE
        AND k.key_prefix = ${keyRef}
      ORDER BY k.created_at DESC
      LIMIT 2
    `;

    const exactRows = rows;
    if (exactRows.length > 1) return null;
    if (exactRows.length === 0) return resolveFromMemory();
    // La même référence en mémoire et en base est une collision : ne jamais
    // choisir arbitrairement un secret, même pour le même propriétaire.
    if (matchingMemory.length === 1) return null;
    const row = exactRows[0];

    // Seules les lignes historiques conservent le secret en clair. Pour une
    // clé créée après la migration, il n'existe plus : la référence ne peut
    // pas servir de credential sortant.
    if (isHashedKey(row.api_key)) {
      return null;
    }
    if (row.max_limit !== null && row.max_limit !== undefined && Number(row.request_count || 0) >= Number(row.max_limit)) {
      return null;
    }

    const metadata: ApiKeyMetadata = {
      id: keyRef,
      keyRef,
      name: readKeyName(row),
      prefix: keyRef,
      createdAt: toIsoDate(row.created_at, new Date().toISOString()),
      lastUsedAt: row.last_used_at ? toIsoDate(row.last_used_at, new Date().toISOString()) : null,
      usageCount: Number(row.request_count || 0),
      maxLimit: row.max_limit !== null && row.max_limit !== undefined ? Number(row.max_limit) : null,
      isActive: true,
      plan: normalizeValidatedPlan(row.user_tier),
    };

    return {
      secretKey: String(row.api_key),
      keyRef,
      metadata,
      plan: metadata.plan,
    };
  } catch (error) {
    console.error('Erreur lors de la résolution sécurisée du keyRef:', error);
    return null;
  }
}

/**
 * Révoquer (supprimer) une clé API.
 */
export async function revokeApiKey(userId: string, keyId: string): Promise<boolean> {
  const keyRef = keyId.trim();
  if (!isValidApiKeyRef(keyRef)) return false;
  let success = false;

  // 1. Mémoire — correspondance exacte sur la clé ET le propriétaire.
  for (const [memoryId, record] of memoryKeysStore.entries()) {
    if (record.userId === userId && (memoryId === keyRef || record.prefix === keyRef)) {
      memoryKeysStore.delete(memoryId);
      success = true;
    }
  }

  // 2. DB — le préfixe est résolu sous contrainte de propriétaire, puis la
  // suppression cible le secret exact. Une collision de keyRef échoue.
  const db = getDb();
  if (db) {
    try {
      const identifiers = await getUserIdentifiers(db, userId);
      const candidates = await db`
        SELECT api_key, key_prefix
        FROM mprojects_api_keys
        WHERE user_id = ANY(${identifiers})
          AND key_prefix = ${keyRef}
        LIMIT 2
      `;
      const exact = candidates.filter((row: any) => row.key_prefix === keyRef);
      if (exact.length === 1) {
        const deleted = await db`
          DELETE FROM mprojects_api_keys
          WHERE user_id = ANY(${identifiers})
            AND api_key = ${exact[0].api_key}
          RETURNING api_key
        `;
        if (deleted.length === 1) success = true;
      }
    } catch (err) {
      console.error('Erreur lors de la révocation DB:', err);
    }
  }

  return success;
}

/** Mettre à jour les propriétés d'une clé API. */
export async function updateApiKey(userId: string, keyId: string, updates: { name?: string, maxLimit?: number | null, isActive?: boolean }): Promise<boolean> {
  const keyRef = keyId.trim();
  if (!isValidApiKeyRef(keyRef)) return false;
  let success = false;

  for (const [memoryId, record] of memoryKeysStore.entries()) {
    if (record.userId === userId && (memoryId === keyRef || record.prefix === keyRef)) {
      if (updates.name !== undefined) record.name = updates.name;
      if (updates.maxLimit !== undefined) record.maxLimit = updates.maxLimit;
      if (updates.isActive !== undefined) record.isActive = updates.isActive;
      success = true;
    }
  }

  const db = getDb();
  if (db && (updates.name !== undefined || updates.maxLimit !== undefined || updates.isActive !== undefined)) {
    try {
      const identifiers = await getUserIdentifiers(db, userId);
      const candidates = await db`
        SELECT api_key, key_prefix
        FROM mprojects_api_keys
        WHERE user_id = ANY(${identifiers})
          AND key_prefix = ${keyRef}
        LIMIT 2
      `;
      const exact = candidates.filter((row: any) => row.key_prefix === keyRef);
      if (exact.length === 1) {
        const hasKeyNameColumn = await ensureKeyNameColumn(db);
        // Le renommage ne doit plus écraser le forfait stocké dans `plan`.
        const nameTargetColumn = hasKeyNameColumn ? 'key_name' : 'plan';
        const updated = await db`
          UPDATE mprojects_api_keys
          SET
            ${db.unsafe(nameTargetColumn)} = COALESCE(${updates.name !== undefined ? updates.name : null}, ${db.unsafe(nameTargetColumn)}),
            max_limit = CASE WHEN ${updates.maxLimit !== undefined} THEN ${updates.maxLimit ?? null}::integer ELSE max_limit END,
            is_active = COALESCE(${updates.isActive !== undefined ? updates.isActive : null}, is_active)
          WHERE user_id = ANY(${identifiers})
            AND api_key = ${exact[0].api_key}
          RETURNING api_key
        `;
        if (updated.length === 1) success = true;
      }
    } catch (err) {
      console.error('Erreur lors de la mise à jour DB:', err);
    }
  }

  return success;
}

// Ré-export pour compatibilité (source unique = lib/tiers.ts)
export { TIER_REQUEST_LIMITS, getTierQuotaLimit };

/**
 * Enregistrer un log d'appel API dans mprojects_api_logs.
 */
export async function recordApiLog(params: {
  apiKey: string;
  endpoint: string;
  method?: string;
  statusCode?: number;
  latencyMs?: number;
}): Promise<void> {
  const db = getDb();
  if (!db) return;
  try {
    // Les journaux n'enregistrent que l'empreinte : un dump des logs ne rend
    // aucune clé utilisable.
    const cleanKey = params.apiKey
      ? hashSecretKey(params.apiKey.trim())
      : 'anonymous';
    const method = params.method || 'POST';
    const statusCode = params.statusCode || 200;
    const latencyMs = params.latencyMs || 0;

    await db`
      INSERT INTO mprojects_api_logs (api_key, endpoint, method, status_code, latency_ms, created_at)
      VALUES (${cleanKey}::text, ${params.endpoint}::text, ${method}::text, ${statusCode}::integer, ${latencyMs}::integer, NOW())
    `;
  } catch (err) {
    console.error('Erreur insertion mprojects_api_logs:', err);
  }
}

/**
 * Vérifier et consommer le quota pour un utilisateur (session web app / API).
 */
export async function checkAndTrackUserUsage(params: {
  userId: string;
  endpoint: string;
  method?: string;
  statusCode?: number;
  latencyMs?: number;
}): Promise<{ allowed: boolean; error?: string; apiKey?: string }> {
  const db = getDb();
  if (!db) {
    return { allowed: true };
  }

  try {
    const { userId, endpoint, method = 'POST', statusCode = 200, latencyMs = 0 } = params;

    // 1. Obtenir les infos de l'utilisateur et son forfait
    const userRows = await db`
      SELECT id, username, email, tier
      FROM users
      WHERE id::text = ${userId}::text OR username = ${userId}::text OR email = ${userId}::text
      LIMIT 1
    `;

    const userTier = userRows[0]?.tier || 'Free';
    const tierLimit = getTierQuotaLimit(userTier);

    // 2. Récupérer les clés de l'utilisateur
    let keys = await db`
      SELECT api_key, plan, request_count, max_limit, is_active
      FROM mprojects_api_keys
      WHERE user_id = ${userId}::text
         OR user_id = ${userRows[0]?.id ? String(userRows[0].id) : userId}::text
         OR user_id = ${userRows[0]?.username || userId}::text
         OR user_id = ${userRows[0]?.email || userId}::text
      ORDER BY created_at DESC
    `;

    if (keys.length === 0) {
      const { secretKey, prefix } = generateSecretKey();
      const now = new Date().toISOString();
      await ensureKeyColumns(db);
      await db`
        INSERT INTO mprojects_api_keys (user_id, api_key, key_prefix, key_last4, plan, request_count, created_at, is_active)
        VALUES (${userId}::text, ${hashSecretKey(secretKey)}, ${prefix}, ${secretKey.slice(-4)}, 'Clé Principale', 0, ${now}, true)
      `;
      keys = [{ api_key: hashSecretKey(secretKey), plan: 'Clé Principale', request_count: 0, max_limit: null, is_active: true }];
    }

    // 3. Réserver atomiquement une unité du quota global du compte.
    // Le plafond est vérifié et l'incrément écrit dans la même instruction,
    // sous verrou de transaction : deux requêtes simultanées au seuil ne
    // peuvent pas toutes deux lire « il reste de la place ».
    const identifiers = await getUserIdentifiers(
      db,
      String(userRows[0]?.id || userId),
    );
    const reservation = await reserveGlobalRequestSlot(db, identifiers, tierLimit);
    if (!reservation.reserved) {
      return {
        allowed: false,
        error: reservation.reason === 'quota'
          ? `Limite globale de requêtes API atteinte pour votre forfait (${userTier} : ${tierLimit} requêtes max/mois). Veuillez mettre à niveau votre forfait.`
          : 'Aucune clé API active ne peut recevoir cette requête (limite de la clé atteinte).',
      };
    }

    // 4. Enregistrer dans les logs API la clé qui a réellement consommé.
    await recordApiLog({
      apiKey: reservation.keyHash || '',
      endpoint,
      method,
      statusCode,
      latencyMs,
    });

    // Aucun secret n'est renvoyé : il n'est plus stocké, et un appelant
    // interne n'a pas à le manipuler.
    return { allowed: true };
  } catch (err) {
    console.error('Erreur checkAndTrackUserUsage:', err);
    // Fail-closed : une erreur de vérification ne doit pas ouvrir le quota
    return { allowed: false, error: 'Erreur de vérification du quota. Réessayez dans un instant.' };
  }
}

/**
 * Valider une clé secrète fournie (Bearer token).
 * Valide les formats mp-*, mai_live*, mai-TIER-XXXXX-XXXXX (5 chars, ancien) et mai-TIER-XXXXX-XXXXXXXX (8 chars, nouveau) et MAI_API_KEY.
 */
export async function validateApiKey(secretKey: string): Promise<{ valid: boolean; keyInfo?: ApiKeyMetadata; error?: string }> {
  if (!secretKey || typeof secretKey !== 'string') {
    return { valid: false, error: 'Format de clé API invalide.' };
  }

  const cleanedKey = secretKey.trim();

  // Support de MAI_API_KEY en environnement. Cette validation est une
  // égalité serveur-side exacte ; aucune valeur d'environnement n'est exposée.
  const systemMaiApiKey = process.env.MAI_API_KEY;
  if (systemMaiApiKey && cleanedKey === systemMaiApiKey) {
    const now = new Date().toISOString();
    return {
      valid: true,
      keyInfo: {
        id: 'mp-system',
        keyRef: 'mp-system',
        name: 'Clé Système MAI',
        prefix: 'mp-system',
        createdAt: now,
        lastUsedAt: now,
        usageCount: 0,
        maxLimit: null,
        isActive: true,
        plan: 'Free',
      },
    };
  }

  const isValidFormat = cleanedKey.startsWith('mp-') ||
    cleanedKey.startsWith('mai_live') ||
    cleanedKey.startsWith('mai-') ||
    cleanedKey.startsWith('sk_mp_');
  if (!isValidFormat) {
    return { valid: false, error: 'Format de clé API invalide (doit commencer par mp- ou mai-).' };
  }

  const hash = hashSecretKey(cleanedKey);

  // 1. Vérification mémoire : hash exact, propriétaire implicite à l'entrée créée.
  for (const record of memoryKeysStore.values()) {
    if (record.hash !== hash) continue;
    if (!record.isActive) return { valid: false, error: 'Clé API désactivée.' };
    if (record.maxLimit !== null && record.usageCount >= record.maxLimit) {
      return { valid: false, error: 'Limite de la clé API atteinte.' };
    }

    record.usageCount += 1;
    record.lastUsedAt = new Date().toISOString();
    return {
      valid: true,
      keyInfo: {
        id: record.prefix,
        keyRef: record.prefix,
        name: record.name,
        prefix: record.prefix,
        ownerId: record.userId,
        createdAt: record.createdAt,
        lastUsedAt: record.lastUsedAt,
        usageCount: record.usageCount,
        maxLimit: record.maxLimit,
        isActive: true,
        plan: record.plan,
      },
    };
  }

  // 2. Vérification DB : par EMPREINTE uniquement. Aucune comparaison au
  // secret en clair dans la requête (elle apparaîtrait en clair dans les logs
  // du pooler et exposerait toutes les clés à un dump).
  const db = getDb();
  if (db) {
    try {
      await ensureKeyNameColumn(db);
      await ensureKeyColumns(db);
      let rows = await db`
        SELECT k.id, k.user_id, k.api_key, k.key_prefix, k.key_name, k.plan, k.request_count, k.created_at,
               k.last_used_at, k.max_limit, k.is_active, u.tier as user_tier
        FROM mprojects_api_keys k
        LEFT JOIN users u
          ON k.user_id = u.id::text OR k.user_id = u.username OR k.user_id = u.email
        WHERE k.api_key = ${hash}
        LIMIT 1
      `;

      // Migration à l'usage : une ligne historique stocke encore le secret en
      // clair. On la retrouve par sa référence publique, on compare à temps
      // constant, puis on la convertit en empreinte — le secret cesse alors
      // d'exister en base.
      if (rows.length === 0) {
        const keyRef = getApiKeyRef(cleanedKey);
        if (keyRef) {
          const legacyRows = await db`
            SELECT k.id, k.user_id, k.api_key, k.key_prefix, k.key_name, k.plan, k.request_count, k.created_at,
                   k.last_used_at, k.max_limit, k.is_active, u.tier as user_tier
            FROM mprojects_api_keys k
            LEFT JOIN users u
              ON k.user_id = u.id::text OR k.user_id = u.username OR k.user_id = u.email
            WHERE k.key_prefix = ${keyRef}
              AND k.api_key !~ '^[a-f0-9]{64}$'
            LIMIT 1
          `;
          const legacy = legacyRows[0];
          if (legacy && secretsEqual(String(legacy.api_key), cleanedKey)) {
            await db`
              UPDATE mprojects_api_keys
              SET api_key = ${hash}, key_prefix = ${keyRef}, key_last4 = ${cleanedKey.slice(-4)}
              WHERE id = ${legacy.id}
            `;
            rows = [{ ...legacy, api_key: hash, key_prefix: keyRef }];
          }
        }
      }

      if (rows.length > 0) {
        const row = rows[0];
        const now = new Date().toISOString();

        if (row.is_active === false) {
          return { valid: false, error: 'Clé API désactivée.' };
        }
        if (row.max_limit !== null && Number(row.request_count || 0) >= Number(row.max_limit)) {
          return { valid: false, error: 'Limite de la clé API atteinte.' };
        }

        // Le forfait provient de l'utilisateur lié à la clé après validation
        // exacte en base. Le format encodé dans une clé non vérifiée n'élève
        // jamais le compte, et le nom libre de la clé n'est pas une autorité.
        const validatedPlan = normalizeValidatedPlan(row.user_tier);
        const apiBoost = await getUserQuotaBoost(db, row.user_id, 'api');
        const tierLimit = getTierQuotaLimit(validatedPlan) + apiBoost;
        const ownerIdentifiers = await getUserIdentifiers(db, String(row.user_id));

        // Réservation atomique : la vérification du plafond global et
        // l'incrément sont une seule instruction sérialisée. Une lecture
        // préalable suivie d'un UPDATE séparé laissait passer N requêtes
        // simultanées au seuil.
        const reservation = await reserveGlobalRequestSlot(
          db,
          ownerIdentifiers,
          tierLimit,
          row.api_key,
        );
        if (!reservation.reserved) {
          return {
            valid: false,
            error: reservation.reason === 'quota'
              ? `Limite globale de requêtes API atteinte pour votre compte (${validatedPlan} : ${tierLimit} requêtes max/mois). Veuillez mettre à niveau votre forfait.`
              : 'Limite de la clé API atteinte.',
          };
        }

        const keyRef = getApiKeyRef(cleanedKey);
        if (!keyRef) {
          return { valid: false, error: 'Référence de clé API invalide.' };
        }

        return {
          valid: true,
          keyInfo: {
            id: keyRef,
            keyRef,
            name: readKeyName(row),
            prefix: keyRef,
            ownerId: row.user_id ? String(row.user_id) : undefined,
            createdAt: toIsoDate(row.created_at, now),
            lastUsedAt: now,
            usageCount: reservation.total,
            maxLimit: row.max_limit !== undefined && row.max_limit !== null ? Number(row.max_limit) : null,
            isActive: true,
            plan: validatedPlan,
          },
        };
      }
    } catch (err) {
      console.error('Erreur lors de la validation DB:', err);
    }
  }

  return {
    valid: false,
    error: 'Clé API invalide ou introuvable. Veuillez vérifier vos clés dans la section Compte.',
  };
}
