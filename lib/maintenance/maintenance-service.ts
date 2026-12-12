import { type NeonQueryFunction, neon } from "@neondatabase/serverless";
import { getRedisClient } from "@/lib/cache/redis-client";
import { resolveDatabaseUrl, withPooler } from "@/lib/db/connection-string";
import { generateMaintenanceAccessCode } from "./maintenance-bypass";
import type {
  CreateMaintenanceInput,
  MaintenancePhase,
  MaintenanceRecord,
  MaintenanceStatusResponse,
} from "./types";

const EDGE_CONFIG_MAINTENANCE_KEY = "maintenance";
const REDIS_MAINTENANCE_KEY = "maintenance";

let cachedMaintenance: {
  value: MaintenanceRecord | null;
  expiresAt: number;
} | null = null;
/**
 * Le cache était de 5 s : le proxy interrogeait Neon en quasi-permanence dès
 * qu'il y avait du trafic, ce qui empêchait le compute de s'endormir. Cinq
 * minutes (300 000 ms) réduisent ce bruit d'un facteur 60 sans rendre une
 * maintenance d'urgence invisible plus longtemps sur les instances qui ne
 * l'ont pas créée (celle qui la crée vide son cache immédiatement et écrit dans
 * Edge Config).
 */
const CACHE_TTL_MS = 300_000;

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
  cachedMaintenance = null;
}

type MaintenanceDbRow = {
  accessCode?: unknown;
  createdAt?: unknown;
  description?: unknown;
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
    createdAt: row.createdAt
      ? new Date(String(row.createdAt)).toISOString()
      : startDate.toISOString(),
    description: String(row.description ?? ""),
    endAt: endDate.toISOString(),
    id: String(row.id),
    isActive: Boolean(row.isActive),
    name: String(row.name),
    startAt: startDate.toISOString(),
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
    isActive: boolean;
    startAt: string | Date;
    endAt: string | Date;
  },
  now: Date = new Date()
): MaintenancePhase {
  if (!record.isActive) {
    return "cancelled";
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

async function readMaintenanceFromDb(): Promise<MaintenanceRecord | null> {
  const sql = getDbClient();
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
        AND "startAt" <= NOW()
        AND "endAt" > NOW()
      ORDER BY "endAt" DESC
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

/**
 * Récupère l'état de maintenance active sans réveiller Postgres lorsque Edge Config
 * ou Redis est configuré.
 *
 * Ordre de lecture :
 *   1. Vercel Global Config (`@vercel/global-config`, clé `maintenance`, repli `EDGE_CONFIG`) ;
 *   2. Redis (`REDIS_URL`, clé `maintenance`) ;
 *   3. Base PostgreSQL uniquement si aucun des deux n'est configuré.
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

  const hasEdgeConfig = Boolean(
    process.env.GLOBAL_CONFIG?.trim() || process.env.EDGE_CONFIG?.trim()
  );
  if (hasEdgeConfig) {
    const record = await readMaintenanceFromEdgeConfig();
    return cacheMaintenanceDecision(record, nowMs);
  }

  const hasRedis = Boolean(process.env.REDIS_URL?.trim());
  if (hasRedis) {
    const record = await readMaintenanceFromRedis();
    return cacheMaintenanceDecision(record, nowMs);
  }

  const record = await readMaintenanceFromDb();
  return cacheMaintenanceDecision(record, nowMs);
}

/**
 * Récupère la maintenance active en cours (isActive=true et startAt <= NOW() < endAt).
 * Utilise un cache mémoire de 5 minutes et Edge Config / Redis en priorité pour ne pas
 * réveiller Neon à chaque requête.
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
 * Récupère le statut complet pour l'API /api/maintenance/status.
 */
export async function getMaintenanceStatus(): Promise<MaintenanceStatusResponse> {
  const active = await getMaintenanceState();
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
      endAt: active.endAt,
      id: active.id,
      name: active.name,
      phase,
      startAt: active.startAt,
    },
    isUnderMaintenance: phase === "in_progress",
    serverTime: now.toISOString(),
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
  if (record) {
    await syncMaintenanceToEdgeConfig(record);
  }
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
  clearMaintenanceCache();
  const record = await readMaintenanceFromDb();
  await syncMaintenanceToEdgeConfig(record);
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

  clearMaintenanceCache();
  await syncMaintenanceToEdgeConfig(null);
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
  if (record) {
    await syncMaintenanceToEdgeConfig(record);
  }
  return record;
}

export { toMaintenanceRecord as parseMaintenanceRecord };
