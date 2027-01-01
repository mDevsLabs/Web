import { type NeonQueryFunction, neon } from "@neondatabase/serverless";
import { getRedisClient } from "@/lib/cache/redis-client";
import {
  runtimeCacheDelete,
  runtimeCacheGet,
  runtimeCacheSet,
} from "@/lib/cache/runtime-cache";
import { resolveDatabaseUrl, withPooler } from "@/lib/db/connection-string";
import {
  fetchMaintenanceFromInstatus,
  normalizeInstatusMaintenanceStatus,
} from "./instatus-maintenance";
import { generateMaintenanceAccessCode } from "./maintenance-bypass";
import type {
  CreateMaintenanceInput,
  MaintenancePhase,
  MaintenanceRecord,
  MaintenanceStatusResponse,
} from "./types";

const EDGE_CONFIG_MAINTENANCE_KEY = "maintenance";
const REDIS_MAINTENANCE_KEY = "maintenance";
const RUNTIME_CACHE_MAINTENANCE_KEY = "maintenance:state";
const RUNTIME_CACHE_MAINTENANCE_TTL_SECONDS = 60;

let cachedMaintenance: {
  value: MaintenanceRecord | null;
  expiresAt: number;
} | null = null;
let inFlightMaintenance: Promise<MaintenanceRecord | null> | null = null;
let maintenanceCacheGeneration = 0;
/**
 * Cache mémoire court (60 s) avec fusion des requêtes concurrentes :
 * réduit de moitié les appels sortants et lectures distantes dans `proxy.ts`
 * (économie Fluid Active CPU / temps d'attente), tout en bornant l'expiration
 * à `startAt` / `endAt` dès qu'une maintenance est programmée ou en cours.
 */
const CACHE_TTL_MS = 60_000;

let cachedClient: NeonQueryFunction<false, false> | null = null;
let cachedClientUrl: string | null = null;

function getDbClient() {
  const rawUrl = resolveDatabaseUrl();
  if (!rawUrl) {
    return null;
  }
  const pooledUrl = withPooler(rawUrl);
  // Un client par requête créait un pool éphémère à chaque appel du proxy.
  if (!cachedClient || cachedClientUrl !== pooledUrl) {
    cachedClient = neon<false, false>(pooledUrl);
    cachedClientUrl = pooledUrl;
  }
  return cachedClient;
}

/**
 * Invalide le cache en mémoire (appelé après création, modification ou arrêt de maintenance).
 */
export function clearMaintenanceCache(): void {
  maintenanceCacheGeneration += 1;
  cachedMaintenance = null;
  inFlightMaintenance = null;
  void runtimeCacheDelete(RUNTIME_CACHE_MAINTENANCE_KEY);
}

type MaintenanceDbRow = {
  accessCode?: unknown;
  createdAt?: unknown;
  description?: unknown;
  durationMinutes?: unknown;
  endAt?: unknown;
  id?: unknown;
  isActive?: unknown;
  name?: unknown;
  startAt?: unknown;
  updatedAt?: unknown;
};

function toMaintenanceRecord(raw: unknown): MaintenanceRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const row = raw as MaintenanceDbRow;
  if (
    typeof row.id !== "string" ||
    typeof row.name !== "string" ||
    !row.startAt ||
    !row.endAt
  ) {
    return null;
  }
  const startDate = new Date(String(row.startAt));
  const endDate = new Date(String(row.endAt));
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return null;
  }
  return {
    accessCode: String(row.accessCode ?? ""),
    ...(typeof (raw as { bypassId?: unknown }).bypassId === "string" &&
    (raw as { bypassId: string }).bypassId.trim()
      ? { bypassId: (raw as { bypassId: string }).bypassId.trim() }
      : {}),
    createdAt: row.createdAt
      ? new Date(String(row.createdAt)).toISOString()
      : startDate.toISOString(),
    description: String(row.description ?? ""),
    durationMinutes:
      typeof row.durationMinutes === "number" &&
      Number.isFinite(row.durationMinutes) &&
      row.durationMinutes > 0
        ? Math.round(row.durationMinutes)
        : Math.max(
            1,
            Math.round((endDate.getTime() - startDate.getTime()) / 60_000)
          ),
    endAt: endDate.toISOString(),
    externalStatus:
      typeof (raw as { externalStatus?: unknown }).externalStatus === "string"
        ? (raw as { externalStatus: string }).externalStatus
        : undefined,
    id: String(row.id),
    isActive: Boolean(row.isActive),
    name: String(row.name),
    source:
      (raw as { source?: unknown }).source === "instatus"
        ? "instatus"
        : "database",
    startAt: startDate.toISOString(),
    statusUrl:
      typeof (raw as { statusUrl?: unknown }).statusUrl === "string"
        ? (raw as { statusUrl: string }).statusUrl
        : undefined,
    updatedAt: row.updatedAt
      ? new Date(String(row.updatedAt)).toISOString()
      : startDate.toISOString(),
  };
}

function cacheMaintenanceDecision(
  record: MaintenanceRecord | null,
  nowMs: number
): MaintenanceRecord | null {
  if (!record) {
    cachedMaintenance = {
      expiresAt: nowMs + CACHE_TTL_MS,
      value: null,
    };
    return null;
  }

  const phase = resolveMaintenancePhase(record, new Date(nowMs));
  if (phase === "in_progress") {
    cachedMaintenance = {
      expiresAt: Math.min(
        nowMs + CACHE_TTL_MS,
        new Date(record.endAt).getTime()
      ),
      value: record,
    };
    return record;
  }

  if (phase === "scheduled") {
    cachedMaintenance = {
      expiresAt: Math.min(
        nowMs + CACHE_TTL_MS,
        new Date(record.startAt).getTime()
      ),
      value: null,
    };
    return null;
  }

  cachedMaintenance = {
    expiresAt: nowMs + CACHE_TTL_MS,
    value: null,
  };
  return null;
}

/**
 * Détermine la phase d'une maintenance en fonction de ses dates et de son statut actif.
 */
export function resolveMaintenancePhase(
  record: {
    externalStatus?: string;
    isActive: boolean;
    startAt: string | Date;
    endAt: string | Date;
  },
  now: Date = new Date()
): MaintenancePhase {
  if (!record.isActive) {
    return "cancelled";
  }

  const externalPhase = normalizeInstatusMaintenanceStatus(
    record.externalStatus
  );
  if (externalPhase === "completed" || externalPhase === "cancelled") {
    return externalPhase;
  }
  if (externalPhase === "in_progress") {
    return "in_progress";
  }

  const start = new Date(record.startAt).getTime();
  const end = new Date(record.endAt).getTime();
  const current = now.getTime();

  if (current < start) {
    return "scheduled";
  }
  if (current >= start && current < end) {
    return "in_progress";
  }
  return "completed";
}

async function readMaintenanceFromEdgeConfig(): Promise<MaintenanceRecord | null> {
  try {
    const { get } = await import("@vercel/global-config");
    const raw = await get<unknown>(EDGE_CONFIG_MAINTENANCE_KEY);
    return toMaintenanceRecord(raw);
  } catch (error) {
    console.warn(
      "[maintenance] Lecture Global Config impossible :",
      error instanceof Error ? error.message : String(error)
    );
    return null;
  }
}

async function readMaintenanceFromRedis(): Promise<MaintenanceRecord | null> {
  try {
    const client = await getRedisClient();
    if (!client) {
      return null;
    }
    const raw = await client.get(REDIS_MAINTENANCE_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    return toMaintenanceRecord(parsed);
  } catch (error) {
    console.warn(
      "[maintenance] Lecture Redis impossible :",
      error instanceof Error ? error.message : String(error)
    );
    return null;
  }
}

type RawMaintenanceSql = (
  strings: TemplateStringsArray,
  ...values: any[]
) => Promise<any[]>;

/**
 * Lit la fenêtre de maintenance prioritaire en base :
 *   1. une maintenance en cours (`startAt <= NOW() < endAt`), la plus récente en fin ;
 *   2. sinon la prochaine maintenance programmée (`startAt > NOW()`).
 *
 * Prendre en compte les maintenances programmées évite de mettre `null` en
 * cache au-delà de leur `startAt`, ce qui retardait le déclenchement automatique.
 */
async function readEffectiveMaintenanceFromDb(
  customSql?: RawMaintenanceSql
): Promise<MaintenanceRecord | null> {
  const sql = customSql ?? getDbClient();
  if (!sql) {
    return null;
  }

  try {
    const rows = (await sql`
      SELECT
        "id",
        "name",
        "description",
        "startAt",
        "endAt",
        "isActive",
        "accessCode",
        "createdAt",
        "updatedAt"
      FROM "MaintenanceWindow"
      WHERE "isActive" = true
        AND "endAt" > NOW()
      ORDER BY
        CASE WHEN "startAt" <= NOW() THEN 0 ELSE 1 END ASC,
        CASE WHEN "startAt" <= NOW() THEN "endAt" ELSE "startAt" END ASC
      LIMIT 1;
    `) as unknown as MaintenanceDbRow[];

    if (!rows || rows.length === 0) {
      return null;
    }

    return toMaintenanceRecord(rows[0]);
  } catch {
    // Si la table n'existe pas encore ou erreur transitoire Neon, on ne bloque pas le site
    return null;
  }
}

async function readMaintenanceFromDb(): Promise<MaintenanceRecord | null> {
  return readEffectiveMaintenanceFromDb();
}

/**
 * Récupère l'état de maintenance active sans réveiller Postgres lorsque Edge Config
 * ou Redis est configuré.
 *
 * Ordre de lecture :
 *   1. Vercel Global Config (`@vercel/global-config`, clé `maintenance`, repli `EDGE_CONFIG`) ;
 *   2. Redis (`REDIS_URL`, clé `maintenance`) ;
 *   3. Base PostgreSQL uniquement si aucun des deux n'est configuré.
 */
async function readLocalFallbackMaintenance(): Promise<MaintenanceRecord | null> {
  const hasEdgeConfig = Boolean(
    process.env.GLOBAL_CONFIG?.trim() || process.env.EDGE_CONFIG?.trim()
  );
  if (hasEdgeConfig) {
    return readMaintenanceFromEdgeConfig();
  }

  const hasRedis = Boolean(process.env.REDIS_URL?.trim());
  if (hasRedis) {
    return readMaintenanceFromRedis();
  }

  return readMaintenanceFromDb();
}

/**
 * Synchronise l'état de maintenance depuis le fournisseur externe de statut
 * vers le cache distribué et la configuration globale. Destiné au CRON horaire
 * ou aux rafraîchissements explicites (`forceRefresh: true`), afin que
 * `proxy.ts` ne bloque jamais le chemin chaud sur un appel HTTP sortant.
 */
export async function syncExternalMaintenanceToStore(): Promise<MaintenanceRecord | null> {
  const instatusResult = await fetchMaintenanceFromInstatus();
  if (instatusResult.ok && instatusResult.maintenance) {
    const localRecord = await readLocalFallbackMaintenance().catch(() => null);
    const localBypassId = localRecord?.bypassId || localRecord?.id;
    const merged: MaintenanceRecord = {
      ...instatusResult.maintenance,
      accessCode: localRecord?.accessCode || "",
      ...(localBypassId ? { bypassId: localBypassId } : {}),
      source: "instatus",
    };
    await syncMaintenanceState(merged);
    clearMaintenanceCache();
    return cacheMaintenanceDecision(merged, Date.now());
  }
  return null;
}

/**
 * Récupère l'état de maintenance active ou programmée :
 *   - Chemin chaud (`forceRefresh = false`, utilisé par `proxy.ts`) : lecture
 *     directe dans l'ordre Global Config → cache distribué → PostgreSQL, sans
 *     aucun appel HTTP externe bloquant.
 *   - Rafraîchissement explicite (`forceRefresh = true`) : interroge d'abord le
 *     service externe de statut puis retombe sur le stockage local.
 */
export async function getMaintenanceState(
  forceRefresh = false
): Promise<MaintenanceRecord | null> {
  if (
    process.env.MAINTENANCE_ENABLED === "false" ||
    process.env.MAINTENANCE_ENABLED === "0"
  ) {
    return null;
  }

  const nowMs = Date.now();
  if (
    !forceRefresh &&
    cachedMaintenance &&
    nowMs < cachedMaintenance.expiresAt
  ) {
    if (!cachedMaintenance.value) {
      return null;
    }
    if (
      resolveMaintenancePhase(cachedMaintenance.value, new Date(nowMs)) ===
      "in_progress"
    ) {
      return cachedMaintenance.value;
    }
    cachedMaintenance = null;
  }

  if (!forceRefresh && inFlightMaintenance) {
    return inFlightMaintenance;
  }

  const generation = maintenanceCacheGeneration;
  const refreshPromise = (async (): Promise<MaintenanceRecord | null> => {
    if (forceRefresh) {
      const instatusResult = await fetchMaintenanceFromInstatus();
      if (instatusResult.ok && instatusResult.maintenance) {
        // Préserve le code d'accès administrateur et l'ID canonique local afin
        // que le jeton de bypass reste identique entre `/api/maintenance/bypass`
        // (forceRefresh) et `proxy.ts` (lecture locale sans appel Instatus).
        const localRecord = await readLocalFallbackMaintenance().catch(
          () => null
        );
        const localBypassId = localRecord?.bypassId || localRecord?.id;
        const merged: MaintenanceRecord = {
          ...instatusResult.maintenance,
          accessCode: localRecord?.accessCode || "",
          ...(localBypassId ? { bypassId: localBypassId } : {}),
          source: "instatus",
        };
        if (generation !== maintenanceCacheGeneration) {
          return merged;
        }
        return cacheMaintenanceDecision(merged, Date.now());
      }
    }

    if (!forceRefresh) {
      const runtimeCached = await runtimeCacheGet<{
        record: MaintenanceRecord | null;
      }>(RUNTIME_CACHE_MAINTENANCE_KEY);
      if (runtimeCached && typeof runtimeCached === "object") {
        if (generation !== maintenanceCacheGeneration) {
          return runtimeCached.record;
        }
        return cacheMaintenanceDecision(runtimeCached.record, Date.now());
      }
    }

    const fallbackRecord = await readLocalFallbackMaintenance();
    const resolved = fallbackRecord
      ? { ...fallbackRecord, source: fallbackRecord.source ?? "database" }
      : null;
    void runtimeCacheSet(
      RUNTIME_CACHE_MAINTENANCE_KEY,
      { record: resolved },
      {
        name: "maintenance-state",
        tags: ["maintenance"],
        ttl: RUNTIME_CACHE_MAINTENANCE_TTL_SECONDS,
      }
    );
    if (generation !== maintenanceCacheGeneration) {
      return resolved;
    }
    return cacheMaintenanceDecision(resolved, Date.now());
  })();

  if (!forceRefresh) {
    inFlightMaintenance = refreshPromise;
  }
  try {
    return await refreshPromise;
  } finally {
    if (inFlightMaintenance === refreshPromise) {
      inFlightMaintenance = null;
    }
  }
}

/**
 * Récupère la maintenance active en cours (synchronisée via Instatus avec
 * repli automatique sur Edge Config / Redis / base de données).
 */
export async function getActiveMaintenance(
  forceRefresh = false
): Promise<MaintenanceRecord | null> {
  return getMaintenanceState(forceRefresh);
}

function extractEdgeConfigId(rawConnection?: string): string | null {
  const value = rawConnection?.trim();
  if (!value) {
    return null;
  }
  try {
    const parsed = new URL(value);
    const segments = parsed.pathname.split("/").filter(Boolean);
    const first = segments[0];
    return first || null;
  } catch {
    return null;
  }
}

/**
 * Synchronise l'état de maintenance dans Vercel Edge Config (clé `maintenance`).
 * Non bloquant si les variables d'API Vercel ne sont pas renseignées localement.
 */
export async function syncMaintenanceToEdgeConfig(
  record: MaintenanceRecord | null
): Promise<boolean> {
  const edgeConfigId =
    process.env.GLOBAL_CONFIG_ID?.trim() ||
    process.env.EDGE_CONFIG_ID?.trim() ||
    extractEdgeConfigId(process.env.GLOBAL_CONFIG || process.env.EDGE_CONFIG);
  const apiToken = (
    process.env.VERCEL_EDGE_CONFIG_TOKEN ||
    process.env.VERCEL_API_TOKEN ||
    ""
  ).trim();

  if (!edgeConfigId || !apiToken) {
    return false;
  }

  const teamId = process.env.VERCEL_TEAM_ID?.trim();
  const query = teamId ? `?teamId=${encodeURIComponent(teamId)}` : "";
  const url = `https://api.vercel.com/v1/edge-config/${encodeURIComponent(edgeConfigId)}/items${query}`;

  try {
    const response = await fetch(url, {
      body: JSON.stringify({
        items: [
          {
            key: EDGE_CONFIG_MAINTENANCE_KEY,
            operation: "upsert",
            value: record,
          },
        ],
      }),
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      method: "PATCH",
    });

    if (!response.ok) {
      const details = (await response.text().catch(() => "")).slice(0, 200);
      console.warn(
        `[maintenance] Échec synchronisation Edge Config (HTTP ${response.status}) : ${details}`
      );
      return false;
    }
    return true;
  } catch (error) {
    console.warn(
      "[maintenance] Erreur réseau synchronisation Edge Config :",
      error instanceof Error ? error.message : String(error)
    );
    return false;
  }
}

/**
 * Synchronise l'état de maintenance dans Redis (clé `maintenance`) lorsque
 * `REDIS_URL` est configuré. Non bloquant en cas d'indisponibilité transitoire.
 */
export async function syncMaintenanceToRedis(
  record: MaintenanceRecord | null
): Promise<boolean> {
  if (!process.env.REDIS_URL?.trim()) {
    return false;
  }

  try {
    const client = await getRedisClient();
    if (!client) {
      return false;
    }
    if (record) {
      await client.set(REDIS_MAINTENANCE_KEY, JSON.stringify(record));
    } else {
      await client.del(REDIS_MAINTENANCE_KEY);
    }
    return true;
  } catch (error) {
    console.warn(
      "[maintenance] Erreur synchronisation Redis :",
      error instanceof Error ? error.message : String(error)
    );
    return false;
  }
}

/**
 * Synchronise l'état de maintenance vers tous les dépôts rapides configurés
 * (Vercel Edge Config / Global Config et Redis).
 */
export async function syncMaintenanceState(
  record: MaintenanceRecord | null
): Promise<{ edgeConfig: boolean; redis: boolean }> {
  const [edgeConfig, redis] = await Promise.all([
    syncMaintenanceToEdgeConfig(record),
    syncMaintenanceToRedis(record),
  ]);
  return { edgeConfig, redis };
}

/**
 * Relit la fenêtre prioritaire en base (en cours, sinon prochaine programmée,
 * sinon `null`), vide le cache local et synchronise Edge Config / Redis.
 *
 * Évite qu'une annulation ou une planification différée n'écrase une autre
 * maintenance déjà active.
 */
export async function syncEffectiveMaintenanceFromDb(
  customSql?: RawMaintenanceSql
): Promise<MaintenanceRecord | null> {
  clearMaintenanceCache();
  const effective = await readEffectiveMaintenanceFromDb(customSql);
  await syncMaintenanceState(effective);
  return effective;
}

/**
 * Récupère le statut complet pour l'API `/api/maintenance/status` et la page
 * `/maintenance`.
 */
export async function getMaintenanceStatus(options?: {
  forceRefresh?: boolean;
}): Promise<MaintenanceStatusResponse> {
  const active = await getMaintenanceState(options?.forceRefresh === true);
  const now = new Date();

  if (!active) {
    return {
      currentMaintenance: null,
      isUnderMaintenance: false,
      serverTime: now.toISOString(),
    };
  }

  const phase = resolveMaintenancePhase(active, now);
  return {
    currentMaintenance: {
      description: active.description,
      durationMinutes: active.durationMinutes,
      endAt: active.endAt,
      externalStatus: active.externalStatus,
      id: active.id,
      name: active.name,
      phase,
      source: active.source ?? "database",
      startAt: active.startAt,
      statusUrl: active.statusUrl,
    },
    isUnderMaintenance: phase === "in_progress",
    serverTime: now.toISOString(),
    source: active.source ?? "database",
  };
}

/**
 * Crée une nouvelle fenêtre de maintenance.
 */
export async function createMaintenanceWindow(
  input: CreateMaintenanceInput
): Promise<MaintenanceRecord | null> {
  const sql = getDbClient();
  if (!sql) {
    throw new Error("DATABASE_URL est manquant.");
  }

  const startAt = input.startAt ?? new Date();
  const endAt = input.endAt;
  const description = input.description ?? "";
  // Pas de mise en majuscules : les nouveaux codes sont des chaînes base64url
  // sensibles à la casse (128 bits), auxquelles un `toUpperCase` retirerait
  // de l'entropie. Les codes historiques `MAI-MAINT-…` restent normalisés à
  // la comparaison.
  const accessCode =
    input.accessCode?.trim() || generateMaintenanceAccessCode();

  const rows = (await sql`
    INSERT INTO "MaintenanceWindow" ("name", "description", "startAt", "endAt", "isActive", "accessCode")
    VALUES (${input.name}, ${description}, ${startAt.toISOString()}, ${endAt.toISOString()}, true, ${accessCode})
    RETURNING "id", "name", "description", "startAt", "endAt", "isActive", "accessCode", "createdAt", "updatedAt";
  `) as unknown as MaintenanceDbRow[];

  clearMaintenanceCache();

  if (!rows || rows.length === 0) {
    return null;
  }

  const record = toMaintenanceRecord(rows[0]);
  await syncEffectiveMaintenanceFromDb(sql);
  return record;
}

/**
 * Invalide le code d'accès d'une maintenance après une série d'échecs.
 *
 * Le code est effacé en base (et non seulement ignoré) pour que la rotation
 * soit effective sur toutes les instances : un jeton de bypass déjà émis ne
 * correspond plus non plus, puisque la signature dépend du code. Effet de bord
 * assumé : plus aucun contournement n'est possible jusqu'à la génération d'un
 * nouveau code par un administrateur.
 */
export async function invalidateMaintenanceAccessCode(
  maintenanceId: string
): Promise<boolean> {
  const sql = getDbClient();
  if (!sql) {
    return false;
  }
  try {
    await sql`
      UPDATE "MaintenanceWindow"
      SET "accessCode" = '', "updatedAt" = NOW()
      WHERE "id" = ${maintenanceId}
    `;
  } catch (error) {
    console.warn(
      "[maintenance] Invalidation du code impossible :",
      error instanceof Error ? error.message : String(error)
    );
    return false;
  }
  await syncEffectiveMaintenanceFromDb(sql);
  return true;
}

/**
 * Arrête prématurément toutes les maintenances actives en cours.
 */
export async function stopCurrentMaintenance(): Promise<number> {
  const sql = getDbClient();
  if (!sql) {
    throw new Error("DATABASE_URL est manquant.");
  }

  const res = (await sql`
    UPDATE "MaintenanceWindow"
    SET "isActive" = false, "updatedAt" = NOW()
    WHERE "isActive" = true AND "endAt" > NOW()
    RETURNING "id";
  `) as unknown as MaintenanceDbRow[];

  await syncEffectiveMaintenanceFromDb(sql);
  return res.length;
}

/**
 * Prolonge la maintenance en cours de N minutes.
 */
export async function extendCurrentMaintenance(
  additionalMinutes: number
): Promise<MaintenanceRecord | null> {
  const sql = getDbClient();
  if (!sql) {
    throw new Error("DATABASE_URL est manquant.");
  }

  const active =
    (await readMaintenanceFromDb()) ?? (await getMaintenanceState(true));
  if (!active) {
    return null;
  }

  const newEnd = new Date(
    new Date(active.endAt).getTime() + additionalMinutes * 60 * 1000
  );

  const rows = (await sql`
    UPDATE "MaintenanceWindow"
    SET "endAt" = ${newEnd.toISOString()}, "updatedAt" = NOW()
    WHERE "id" = ${active.id}
    RETURNING "id", "name", "description", "startAt", "endAt", "isActive", "accessCode", "createdAt", "updatedAt";
  `) as unknown as MaintenanceDbRow[];

  clearMaintenanceCache();

  if (!rows || rows.length === 0) {
    return null;
  }

  const record = toMaintenanceRecord(rows[0]);
  await syncEffectiveMaintenanceFromDb(sql);
  return record;
}

export { toMaintenanceRecord as parseMaintenanceRecord };
