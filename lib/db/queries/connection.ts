import "server-only";
import "dotenv/config";

// Le DDL de réparation du drift est extrait dans lib/db/queries/repair-ddl.ts
// Index de garantie d'unicité pour les modèles d'agents :
// CREATE UNIQUE INDEX IF NOT EXISTS "AgentTemplate_name_key"

import { neon, Pool } from "@neondatabase/serverless";
import { drizzle as drizzleHttp } from "drizzle-orm/neon-http";
import { drizzle as drizzleServerless } from "drizzle-orm/neon-serverless";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { resolveDatabaseUrl, withPooler } from "@/lib/db/connection-string";
import { isCloudflareRuntime } from "@/lib/runtime/platform";
import {
  ensureChatAndProjectTables,
  ensureCoreAndAuthTables,
  ensureMcpAndNotificationTables,
  ensureSkillAndAgentTables,
  repairDriftSchema,
} from "./repair-ddl";

// Garde d'accès aux projets partagés (owner ou membre). Import paresseux pour
// éviter tout cycle : access.ts importe déjà queries.ts (getDb, getRawClient).
async function _getProjectAccessGuard() {
  return import("@/lib/projects/access");
}

let _db: ReturnType<typeof drizzle> | null = null;
let _migrationRan = false;

// Colonnes NOT NULL dont le schéma Drizzle déclare un défaut (defaultNow())
// mais que la base peut avoir été créée sans : toute insertion qui ne fournit
// pas la valeur échoue alors (ex. saveChat sans createdAt → aucun appel IA,
// quel que soit le mode). ensureTableTypes ne répare que les tables ABSENTES ;
// ces ALTER réparent les colonnes EXISTANTES désynchronisées. Idempotent.
const REQUIRED_COLUMN_DEFAULTS: Array<{
  column: string;
  table: string;
}> = [
  { column: "createdAt", table: "Chat" },
  { column: "createdAt", table: "Message_v2" },
  { column: "createdAt", table: "Stream" },
  { column: "createdAt", table: "Document" },
  { column: "createdAt", table: "Suggestion" },
  { column: "updatedAt", table: "Project" },
  { column: "startedAt", table: "AgentRun" },
  { column: "completedAt", table: "AgentRun" },
  { column: "startedAt", table: "ToolExecution" },
  { column: "completedAt", table: "ToolExecution" },
  { column: "completedAt", table: "AgentStep" },
  { column: "expiresAt", table: "AgentUserInputRequest" },
  { column: "expiresAt", table: "ApprovalRequest" },
];

async function ensureColumnDefaults(
  client: ReturnType<typeof postgres>
): Promise<void> {
  // Sécurité : aucune réparation DDL ne doit tourner au runtime sans activation explicite.
  if (process.env.DB_RUNTIME_DDL_REPAIR !== "true") {
    return;
  }
  // Une seule interrogation : seules les colonnes SANS défaut sont réparées.
  // La base saine ne subit donc qu'un SELECT (coût négligeable au démarrage,
  // y compris pour les workers de tests qui initialisent chacun leur client).
  try {
    const values = REQUIRED_COLUMN_DEFAULTS.map(
      ({ column, table }) => `('${table}','${column}')`
    ).join(", ");
    const missing = await client.unsafe<
      [{ column_name: string; table_name: string }]
    >(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE (table_name, column_name) IN (${values}) AND column_default IS NULL`
    );
    // Les noms viennent du catalogue, mais ils sont réinjectés dans du DDL :
    // un guillemet dans un identifiant casserait la requête (voire permettrait
    // une injection si le catalogue était compromis). On double les guillemets.
    const quoteIdent = (value: string) => `"${value.replace(/"/g, '""')}"`;
    for (const { column_name, table_name } of missing) {
      try {
        await client.unsafe(
          `ALTER TABLE ${quoteIdent(table_name)} ALTER COLUMN ${quoteIdent(column_name)} SET DEFAULT now()`
        );
      } catch {
        // Une réparation peut échouer (droits, table supprimée entre-temps) :
        // on tente les suivantes sans bloquer le démarrage.
      }
    }
  } catch {
    // information_schema indisponible : tant pis, les migrations CLI
    // (lib/db/migrate.ts) restent le filet de sécurité.
  }
}

async function ensureTableTypes(client: ReturnType<typeof postgres>) {
  if (_migrationRan) {
    return;
  }

  // DDL HORS du chemin de requête.
  //
  // Ces réparations s'exécutaient au premier accès base de chaque process :
  // une application ne doit pas modifier le schéma pendant qu'elle sert des
  // requêtes (verrous de table, DDL concurrent entre instances, opérations
  // destructrices impossibles à auditer). Les migrations vivent dans
  // lib/db/migrate.ts, exécuté par un job dédié et approuvé.
  //
  // `DB_RUNTIME_DDL_REPAIR=true` reste disponible pour le dépannage ponctuel
  // d'un environnement cassé, et seulement là.
  if (process.env.DB_RUNTIME_DDL_REPAIR !== "true") {
    _migrationRan = true;
    return;
  }
  console.warn(
    "[db] DB_RUNTIME_DDL_REPAIR=true : réparations de schéma exécutées au runtime (dépannage ponctuel uniquement — préférez `pnpm db:migrate`)."
  );

  // Neon pooler: chaque instruction doit être dans une requête séparée
  const run = async (query: Promise<unknown>) => {
    try {
      await query;
    } catch {
      /* ignorer les erreurs (déjà existant, etc.) */
    }
  };

  // Réparation des colonnes existantes dont le défaut a disparu (drift de
  // schéma) : sans cela, saveChat/saveMessages échouent en production et le
  // modèle IA n'est jamais appelé.
  await ensureColumnDefaults(client);

  await repairDriftSchema(client, run);
  await ensureCoreAndAuthTables(client, run);
  await ensureChatAndProjectTables(client, run);
  await ensureMcpAndNotificationTables(client, run);
  await ensureSkillAndAgentTables(client, run);
  _migrationRan = true;
}

let _migrationPromise: Promise<void> | null = null;
export let _rawClient: postgres.Sql | null = null;

function initDb() {
  const rawUrl = resolveDatabaseUrl();

  if (!rawUrl) {
    throw new Error(
      "La variable DATABASE_URL ou POSTGRES_URL est absente. Vérifiez la configuration de l'environnement."
    );
  }

  // Toujours passer par le pooler Neon pour éviter d'épuiser les connexions directes.
  const connectionString = withPooler(rawUrl);

  const maxConns = process.env.DB_MAX_CONNECTIONS
    ? Number.parseInt(process.env.DB_MAX_CONNECTIONS, 10)
    : process.env.NODE_ENV === "production"
      ? 3
      : 5;

  // En production serverless, libérer rapidement les connexions inactives (5 s) pour laisser Neon suspendre.
  const idleTimeout = process.env.NODE_ENV === "production" ? 5 : 20;

  const client = postgres(connectionString, {
    connect_timeout: 10,
    idle_timeout: idleTimeout,
    max: Number.isFinite(maxConns) && maxConns > 0 ? maxConns : 3,
    max_lifetime: 60 * 30,
    prepare: false,
  });
  _rawClient = client;
  _db = drizzle(client);
  _migrationPromise = ensureTableTypes(client).catch((error) => {
    _migrationPromise = null;
    throw error;
  });
}

let _httpSql: ReturnType<typeof neon> | undefined;
let _httpDb: ReturnType<typeof drizzleHttp> | undefined;

/**
 * Retourne un client HTTP serverless Neon (sans connexion TCP persistante).
 *
 * Inventaire des lectures pures sans transaction migrées sur le driver HTTP
 * (`getHttpSql()` / `getHttpDb()`, repli TCP uniquement hors URL ou en test
 * unitaire mocké) :
 * - Sessions & identité : `lib/auth/session.ts` (`resolveUserFromDb`),
 *   `lib/auth/account-state.ts` (`readAccountStateFromSql`),
 *   `lib/auth/identity-scope.ts` (`resolveCanonicalIdentity`,
 *   `resolveCanonicalUserIdByEmail`), `lib/db/users.ts` (`queryPersistedTier`).
 * - Chat, Planning, Skills & Agents : `lib/db/queries/planning.ts`,
 *   `lib/db/queries/skills.ts`, `lib/ai/models.server.ts`,
 *   `lib/db/queries/chats.ts` (`getWeeklyAiTokenUsage`),
 *   `lib/db/queries/agents.ts`, `lib/db/queries/commands.ts`,
 *   `lib/db/queries/users.ts`, `lib/db/queries/memories.ts`,
 *   `lib/db/queries/notifications.ts`.
 * - Stockage, Quizzly, Recherche & Statistiques : `lib/db/queries/storage.ts`,
 *   `app/(chat)/api/storage/private/route.ts`, `lib/quizzly/portraits.ts`,
 *   `app/(chat)/api/quizzly/profil/[userId]/route.ts`,
 *   `app/(chat)/api/search/route.ts`, `lib/search/sources/sql-sources.ts`,
 *   `lib/search/sources/upstream-sources.ts`, `lib/stats/activity-stats.ts`,
 *   `lib/stats/usage-stats.ts`.
 *
 * Les écritures transactionnelles (`transaction`), verrous consultatifs et
 * chemins stricts restent sur le pool TCP (`getDb()` / `getRawClient()`).
 */
export function getHttpSql() {
  if (!_httpSql) {
    const rawUrl = resolveDatabaseUrl();
    if (!rawUrl) {
      throw new Error(
        "La variable DATABASE_URL ou POSTGRES_URL est absente. Vérifiez la configuration de l'environnement."
      );
    }
    _httpSql = neon(withPooler(rawUrl));
  }
  return _httpSql;
}

/**
 * Retourne une instance Drizzle sur le driver HTTP Neon pour les lectures isolées.
 * N'ouvre aucune connexion TCP et n'exécute jamais de DDL au démarrage.
 */
export function getHttpDb() {
  if (!_httpDb) {
    _httpDb = drizzleHttp(getHttpSql());
  }
  return _httpDb;
}

let _cfDb: ReturnType<typeof drizzle> | null = null;
let _cfRawSql: postgres.Sql | null = null;

export function resetDbClientsForTests() {
  _rawClient = undefined as unknown as ReturnType<typeof postgres>;
  _db = undefined as unknown as ReturnType<typeof drizzle>;
  _httpSql = undefined;
  _httpDb = undefined;
  _cfDb = null;
  _cfRawSql = null;
  _migrationPromise = null;
  _migrationRan = false;
}

/**
 * Retourne un client Drizzle natif Cloudflare Workers :
 * - toutes les requêtes standard (`select`, `insert`, `update`, `delete`,
 *   `execute`) passent par `drizzle-orm/neon-http` (`fetch()` HTTPS, zéro
 *   socket TCP, zéro handshake SCRAM-SHA-256) ;
 * - les appels `.transaction(cb, config)` ouvrent un `Pool` Neon WebSocket
 *   (`wss://`) isolé à la requête puis le ferment dans `finally`.
 *
 * Évite `postgres.js` côté Workers : Turbopack compile le serveur avec la
 * condition `node` (`postgres/src/index.js`), ce qui échoue sur `workerd`.
 */
function getCloudflareDb(): ReturnType<typeof drizzle> {
  if (_cfDb) {
    return _cfDb;
  }
  const httpDb = getHttpDb();
  const proxy = new Proxy(httpDb, {
    get(target, prop, receiver) {
      if (prop === "transaction") {
        return async (
          callback: (tx: unknown) => Promise<unknown>,
          config?: Parameters<
            ReturnType<typeof drizzleServerless>["transaction"]
          >[1]
        ) => {
          const rawUrl = resolveDatabaseUrl();
          if (!rawUrl) {
            throw new Error(
              "La variable DATABASE_URL ou POSTGRES_URL est absente. Vérifiez la configuration de l'environnement."
            );
          }
          const pool = new Pool({ connectionString: withPooler(rawUrl) });
          try {
            const wsDb = drizzleServerless(pool);
            return await wsDb.transaction(
              callback as Parameters<typeof wsDb.transaction>[0],
              config
            );
          } finally {
            await pool.end().catch(() => undefined);
          }
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  _cfDb = proxy as unknown as ReturnType<typeof drizzle>;
  return _cfDb;
}

/**
 * Retourne le client SQL brut sur Cloudflare Workers, adossé à `getHttpSql()`
 * (`@neondatabase/serverless` HTTPS) avec compatibilité `.unsafe(sql, params)`.
 */
function getCloudflareRawClient(): postgres.Sql {
  if (_cfRawSql) {
    return _cfRawSql;
  }
  const httpSql = getHttpSql();
  const proxy = new Proxy(httpSql, {
    get(target, prop, receiver) {
      if (prop === "unsafe") {
        return (query: string, params?: unknown[]) =>
          target.query(query, params);
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  _cfRawSql = proxy as unknown as postgres.Sql;
  return _cfRawSql;
}

export function getDb() {
  if (isCloudflareRuntime()) {
    return getCloudflareDb();
  }
  if (!_db) {
    initDb();
  }
  if (!_db) {
    throw new Error("Database initialization failed.");
  }
  return _db;
}

// Client Postgres brut, pour les modules voisins (lib/db/users.ts) qui ont
// besoin de SQL paramétré direct. Toujours appeler après dbReady().
export function getRawClient() {
  if (isCloudflareRuntime()) {
    return getCloudflareRawClient();
  }
  return _rawClient;
}

// Helper utilisé dans toutes les fonctions de requêtes. Exporté pour les
// modules de requêtes voisins (agent-queries.ts), qui doivent bénéficier du
// même init paresseux et de la même attente des migrations de types.
export async function dbReady() {
  if (isCloudflareRuntime()) {
    return getCloudflareDb();
  }
  if (!_db) {
    initDb();
  }
  if (!_migrationRan && !_migrationPromise && _rawClient) {
    _migrationPromise = ensureTableTypes(_rawClient).catch((error) => {
      _migrationPromise = null;
      throw error;
    });
  }
  if (_migrationPromise) {
    try {
      await _migrationPromise;
      _migrationPromise = null; // éviter de re-await
    } catch (error) {
      // Réinitialiser avant relance : une erreur transitoire ne doit pas
      // empoisonner définitivement tous les appels suivants.
      _migrationPromise = null;
      throw error;
    }
  }
  if (!_db) {
    throw new Error("Database initialization failed.");
  }
  return _db;
}
