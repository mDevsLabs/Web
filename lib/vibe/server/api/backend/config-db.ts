// @ts-nocheck
/**
 * Connexion base de données Vibe, transactions et secret JWT.
 * Extrait de `config.ts`.
 */
import { type NeonQueryFunction, neon } from "@neondatabase/serverless";
import postgres from "postgres";
import { requireMaiJwtSecret } from "@/lib/auth/jwt-secret";
import {
  resolveDatabaseUrl,
  withoutChannelBinding,
  withPooler,
} from "@/lib/db/connection-string";
import { isCloudflareRuntime } from "@/lib/runtime/platform";

let _cachedDb: NeonQueryFunction<false, false> | null = null;
let _lastDbUrl: string | null = null;
let _cachedTxDb: ReturnType<typeof postgres> | null = null;
let _lastTxDbUrl: string | null = null;

export function getDb() {
  const url = withPooler(resolveDatabaseUrl() ?? "");
  if (!url) {
    throw new Error("DATABASE_URL not set");
  }

  if (!_cachedDb || _lastDbUrl !== url) {
    _cachedDb = neon<false, false>(url);
    _lastDbUrl = url;
  }
  return _cachedDb;
}

/**
 * Exécute un bloc SQL dans une transaction PostgreSQL interactive (BEGIN /
 * COMMIT / ROLLBACK). Si le client retourné par `getDb()` expose `.begin`
 * (ex. postgres.js ou mock de test), on l'utilise directement ; sinon on ouvre
 * un client `postgres` dédié compatible avec `SELECT ... FOR UPDATE`.
 */
export async function withTransaction<T>(
  fn: (tx: any) => Promise<T>
): Promise<T> {
  const db = getDb() as any;
  if (typeof db?.begin === "function") {
    return await db.begin(fn);
  }
  const url = withPooler(resolveDatabaseUrl() ?? "");
  if (!url) {
    throw new Error("DATABASE_URL not set");
  }
  if (isCloudflareRuntime()) {
    const cfClient = postgres(withoutChannelBinding(url), {
      channel_binding: "disable",
      connect_timeout: 10,
      idle_timeout: 1,
      max: 2,
      prepare: false,
    });
    try {
      return await cfClient.begin(fn);
    } finally {
      await cfClient.end({ timeout: 1 }).catch(() => undefined);
    }
  }
  if (!_cachedTxDb || _lastTxDbUrl !== url) {
    _cachedTxDb = postgres(url, {
      connect_timeout: 10,
      idle_timeout: 5,
      max: 3,
      prepare: false,
    });
    _lastTxDbUrl = url;
  }
  return await _cachedTxDb.begin(fn);
}

export function getJwtSecret(): Uint8Array {
  return requireMaiJwtSecret();
}
