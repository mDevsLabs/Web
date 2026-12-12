import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resolveWorkingSchema } from "@/lib/db/working-schema";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "..", "..");

/**
 * Suite d'intégration PostgreSQL éphémère (`I-07`).
 *
 * Exécutée contre un PostgreSQL local ou un conteneur CI éphémère
 * (`PG_IT_DATABASE_URL` / `INTEGRATION_DATABASE_URL`) — zéro coût Neon prod.
 * Temps d'exécution borné : 120 s max par scénario, CI job 10 min max.
 */
const EPHEMERAL_PG_URL =
  process.env.PG_IT_DATABASE_URL ?? process.env.INTEGRATION_DATABASE_URL ?? "";

function assertSafeEphemeralUrl(rawUrl: string): void {
  if (!rawUrl) return;
  const host = new URL(rawUrl).hostname.toLowerCase();
  if (
    (host.includes("neon.tech") || host.includes("vercel")) &&
    process.env.ALLOW_EPHEMERAL_PG_BRANCH !== "1"
  ) {
    throw new Error(
      `[I-07] Refus d'exécuter la suite éphémère sur l'hôte distant « ${host} ». Utilisez un PostgreSQL local/CI ou positionnez ALLOW_EPHEMERAL_PG_BRANCH=1.`
    );
  }
}

assertSafeEphemeralUrl(EPHEMERAL_PG_URL);

function withSchemaSearchPath(rawUrl: string, schema: string): string {
  const url = new URL(rawUrl);
  url.searchParams.set("options", `-c search_path="${schema}"`);
  return url.toString();
}

async function seedLegacyBaseTables(
  sql: postgres.Sql,
  schema: string
): Promise<void> {
  const qSchema = `"${schema.replaceAll('"', '""')}"`;
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS ${qSchema}."users" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "email" varchar(255),
      "username" varchar(255),
      "password_hash" text,
      "phone" varchar(50),
      "avatar_url" text,
      "tier" varchar(50) DEFAULT 'Free',
      "custom_instructions" text DEFAULT '',
      "custom_instructions_enabled" boolean DEFAULT false NOT NULL,
      "default_temperature" double precision DEFAULT 0.7,
      "default_top_p" double precision DEFAULT 0.9,
      "default_agent_id" uuid,
      "default_chat_model" text,
      "default_chat_visibility" varchar(10) DEFAULT 'private',
      "default_image_model" text DEFAULT 'black-forest-labs/flux-schnell',
      "default_image_size" varchar(20) DEFAULT '1024x1024',
      "default_audio_model" text DEFAULT 'deepgram/flux-tts:free',
      "default_audio_voice" varchar(50) DEFAULT 'flux-alexis-en',
      "default_audio_speed" double precision DEFAULT 1.0,
      "ghost_memory_enabled" boolean DEFAULT false NOT NULL,
      "show_agent_chat_icons" boolean DEFAULT true NOT NULL,
      "newsletter" boolean DEFAULT false NOT NULL,
      "notify_limits" boolean DEFAULT true NOT NULL,
      "is_blocked" boolean DEFAULT false NOT NULL,
      "token_version" integer DEFAULT 0 NOT NULL,
      "created_at" timestamp DEFAULT now() NOT NULL,
      "updated_at" timestamp DEFAULT now() NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ${qSchema}."weekly_usage" (
      "id" serial PRIMARY KEY,
      "user_id" text NOT NULL,
      "week_start" date NOT NULL,
      "tokens_used" bigint DEFAULT 0 NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ${qSchema}."connected_devices" (
      "id" text PRIMARY KEY,
      "user_id" text NOT NULL,
      "device_name" text,
      "token_jti" text
    );
    CREATE TABLE IF NOT EXISTS ${qSchema}."mprojects_api_keys" (
      "id" serial PRIMARY KEY,
      "user_id" text NOT NULL,
      "api_key" text,
      "key_hash" text,
      "key_prefix" text,
      "name" text,
      "plan" text,
      "key_name" text
    );
    CREATE TABLE IF NOT EXISTS ${qSchema}."openrouter_models" (
      "id" text PRIMARY KEY,
      "model_number" bigint GENERATED ALWAYS AS IDENTITY,
      "provider" text,
      "name" text,
      "description" text,
      "created" bigint,
      "context_length" integer,
      "max_output_tokens" integer,
      "architecture" jsonb DEFAULT '{}'::jsonb,
      "pricing" jsonb DEFAULT '{}'::jsonb,
      "supported_parameters" jsonb DEFAULT '[]'::jsonb,
      "upstream" jsonb DEFAULT '{}'::jsonb,
      "overrides" jsonb DEFAULT '{}'::jsonb,
      "isActive" boolean DEFAULT true NOT NULL,
      "is_available" boolean DEFAULT true NOT NULL,
      "last_seen_at" timestamptz,
      "updated_at" timestamptz DEFAULT now() NOT NULL,
      "fournisseur" varchar(50) DEFAULT 'openrouter' NOT NULL,
      "type" varchar(20) DEFAULT 'chat' NOT NULL
    );
  `);
}

async function runCheckDbSchema(
  schemaUrl: string
): Promise<{ code: number; stderr: string; stdout: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(
      "node",
      ["scripts/check-db-schema.mjs"],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          DATABASE_URL: schemaUrl,
          POSTGRES_URL: schemaUrl,
        },
        timeout: 30_000,
      }
    );
    return { code: 0, stderr, stdout };
  } catch (error: unknown) {
    const err = error as {
      code?: number;
      stderr?: string;
      stdout?: string;
    };
    return {
      code: typeof err.code === "number" ? err.code : 1,
      stderr: String(err.stderr ?? ""),
      stdout: String(err.stdout ?? ""),
    };
  }
}

describe.skipIf(!EPHEMERAL_PG_URL)(
  "Suite d'intégration PostgreSQL éphémère (I-07, C-07, C-08)",
  () => {
    const mainSchema = `it_main_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
    const nonPublicSchema = `it_alt_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
    let adminSql: postgres.Sql;
    let mainSchemaUrl = "";
    let nonPublicSchemaUrl = "";

    beforeAll(async () => {
      adminSql = postgres(EPHEMERAL_PG_URL, { max: 2, prepare: false });
      await adminSql.unsafe(`CREATE SCHEMA IF NOT EXISTS "${mainSchema}"`);
      await adminSql.unsafe(`CREATE SCHEMA IF NOT EXISTS "${nonPublicSchema}"`);
      mainSchemaUrl = withSchemaSearchPath(EPHEMERAL_PG_URL, mainSchema);
      nonPublicSchemaUrl = withSchemaSearchPath(
        EPHEMERAL_PG_URL,
        nonPublicSchema
      );
      await seedLegacyBaseTables(adminSql, mainSchema);
    });

    afterAll(async () => {
      if (adminSql) {
        await adminSql
          .unsafe(`DROP SCHEMA IF EXISTS "${mainSchema}" CASCADE`)
          .catch(() => {});
        await adminSql
          .unsafe(`DROP SCHEMA IF EXISTS "${mainSchema}_drizzle" CASCADE`)
          .catch(() => {});
        await adminSql
          .unsafe(`DROP SCHEMA IF EXISTS "${nonPublicSchema}" CASCADE`)
          .catch(() => {});
        await adminSql
          .unsafe(`DROP SCHEMA IF EXISTS "${nonPublicSchema}_drizzle" CASCADE`)
          .catch(() => {});
        await adminSql.end();
      }
    });

    it("1. Exécute puis rejoue de manière idempotente toutes les migrations SQL et valide check-db-schema.mjs", async () => {
      const sql = postgres(mainSchemaUrl, { max: 1, prepare: false });
      try {
        await sql`SELECT set_config('search_path', ${`"${mainSchema}", public`}, false)`;
        const db = drizzle(sql);
        await migrate(db, {
          migrationsFolder: path.join(ROOT, "lib/db/migrations"),
          migrationsSchema: `${mainSchema}_drizzle`,
        });

        // Rejeu SQL idempotent de toutes les migrations journalisées (échoue volontairement si une migration n'est pas idempotente)
        const journal = JSON.parse(
          readFileSync(
            path.join(ROOT, "lib/db/migrations/meta/_journal.json"),
            "utf8"
          )
        ) as { entries: Array<{ tag: string }> };

        for (const entry of journal.entries) {
          const content = readFileSync(
            path.join(ROOT, `lib/db/migrations/${entry.tag}.sql`),
            "utf8"
          );
          const statements = content
            .split("--> statement-breakpoint")
            .map((s) => s.trim())
            .filter(Boolean);
          for (const stmt of statements) {
            try {
              await sql.unsafe(stmt);
            } catch (error) {
              throw new Error(
                `Migration ${entry.tag}.sql non idempotente au rejeu : ${
                  error instanceof Error ? error.message : String(error)
                }`
              );
            }
          }
        }

        // check-db-schema.mjs doit passer sur le schéma migré (résolution dynamique incluse)
        const check = await runCheckDbSchema(mainSchemaUrl);
        expect(check.code).toBe(0);
        expect(check.stdout).toContain(
          `[check-db-schema] Schéma porteur résolu : ${mainSchema}`
        );
      } finally {
        await sql.end();
      }
    });

    it("2. C-07 & C-08 : répare des doublons simulés sur schéma non-public puis détecte volontairement 42703 et 42P01", async () => {
      await seedLegacyBaseTables(adminSql, nonPublicSchema);
      const altSql = postgres(nonPublicSchemaUrl, { max: 1, prepare: false });
      try {
        await altSql`SELECT set_config('search_path', ${`"${nonPublicSchema}", public`}, false)`;
        const resolved = await resolveWorkingSchema(altSql);
        expect(resolved).toBe(nonPublicSchema);

        // Migrer le schéma non-public
        await migrate(drizzle(altSql), {
          migrationsFolder: path.join(ROOT, "lib/db/migrations"),
          migrationsSchema: `${nonPublicSchema}_drizzle`,
        });

        // Simuler des doublons d'identité et la perte des index uniques 0113
        await altSql`DROP INDEX IF EXISTS uq_users_email_lower`;
        await altSql`DROP INDEX IF EXISTS uq_users_username_lower`;
        await altSql`
          INSERT INTO users (email, username)
          VALUES
            ('DupUser@Example.com', 'DupNick'),
            ('dupuser@example.com', 'dupnick')
        `;

        // check-db-schema doit échouer tant que les index manquent
        const beforeRepair = await runCheckDbSchema(nonPublicSchemaUrl);
        expect(beforeRepair.code).toBe(1);
        expect(beforeRepair.stderr).toContain("uq_users_email_lower");

        const { repairIdentityAndCuIndexes } = await import(
          "../../scripts/repair-identity-indexes.mjs"
        );

        // Dry-run détecte les 2 doublons sans modifier les données
        const dryReport = await repairIdentityAndCuIndexes(altSql, {
          apply: false,
          dedupe: false,
          log: () => {},
          schema: nonPublicSchema,
          warn: () => {},
        });
        expect(dryReport.emailDuplicates).toHaveLength(1);
        expect(dryReport.usernameDuplicates).toHaveLength(1);

        // Réparation explicite + déduplication -> check-db-schema redevient vert
        const applyReport = await repairIdentityAndCuIndexes(altSql, {
          apply: true,
          dedupe: true,
          log: () => {},
          schema: nonPublicSchema,
          warn: () => {},
        });
        expect(applyReport.unblocked).toBe(true);
        expect(applyReport.dedupedRows).toHaveLength(2);
        expect(applyReport.createdIndexes).toEqual(
          expect.arrayContaining([
            "uq_users_email_lower",
            "uq_users_username_lower",
          ])
        );

        const afterRepair = await runCheckDbSchema(nonPublicSchemaUrl);
        expect(afterRepair.code).toBe(0);

        // Échec volontaire sur 42703 (colonne manquante)
        await altSql`ALTER TABLE "UserMemory" DROP COLUMN "isEnabled"`;
        const colCheck = await runCheckDbSchema(nonPublicSchemaUrl);
        expect(colCheck.code).toBe(1);
        expect(colCheck.stderr).toContain("UserMemory.isEnabled");
        await expect(
          altSql`SELECT "isEnabled" FROM "UserMemory" LIMIT 1`
        ).rejects.toMatchObject({ code: "42703" });

        // Échec volontaire sur 42P01 (table manquante)
        await altSql`DROP TABLE "UserFormResponse"`;
        await altSql`DROP TABLE "UserForm"`;
        const tblCheck = await runCheckDbSchema(nonPublicSchemaUrl);
        expect(tblCheck.code).toBe(1);
        expect(tblCheck.stderr).toContain("UserForm");
        await expect(
          altSql`SELECT 1 FROM "UserForm" LIMIT 1`
        ).rejects.toMatchObject({ code: "42P01" });
      } finally {
        await altSql.end();
      }
    });

    it("3. cron_ticks : vérifie l'acquisition atomique et la reprise après expiration du bail", async () => {
      const sql = postgres(mainSchemaUrl, { max: 1, prepare: false });
      try {
        await sql`
          INSERT INTO cron_ticks (name, next_run_at)
          VALUES ('planning', NOW())
          ON CONFLICT (name) DO NOTHING
        `;

        // Ouvrier A acquiert le bail pour 60 s
        const claimA = await sql`
          UPDATE cron_ticks
          SET lease_until = NOW() + INTERVAL '60 seconds',
              last_started_at = NOW()
          WHERE name = 'planning'
            AND (lease_until IS NULL OR lease_until <= NOW())
          RETURNING name
        `;
        expect(claimA).toHaveLength(1);

        // Ouvrier B ne peut PAS reprendre le bail tant qu'il est actif
        const claimB = await sql`
          UPDATE cron_ticks
          SET lease_until = NOW() + INTERVAL '60 seconds',
              last_started_at = NOW()
          WHERE name = 'planning'
            AND (lease_until IS NULL OR lease_until <= NOW())
          RETURNING name
        `;
        expect(claimB).toHaveLength(0);

        // Après expiration du bail, Ouvrier B acquiert atomiquement
        await sql`
          UPDATE cron_ticks
          SET lease_until = NOW() - INTERVAL '5 seconds'
          WHERE name = 'planning'
        `;
        const claimBExpired = await sql`
          UPDATE cron_ticks
          SET lease_until = NOW() + INTERVAL '60 seconds',
              last_started_at = NOW()
          WHERE name = 'planning'
            AND (lease_until IS NULL OR lease_until <= NOW())
          RETURNING name
        `;
        expect(claimBExpired).toHaveLength(1);
      } finally {
        await sql.end();
      }
    });

    it("4. evaluateSessionAuthority : exerce le chemin SQL réel (valide, token_version incrémentée, blocage, absent)", async () => {
      const sql = postgres(mainSchemaUrl, { max: 1, prepare: false });
      const prevDbUrl = process.env.DATABASE_URL;
      const prevPostgresUrl = process.env.POSTGRES_URL;
      const prevRedisUrl = process.env.REDIS_URL;
      const prevRealDb = process.env.TEST_WITH_REAL_DB;

      try {
        const userId = randomUUID();
        await sql`
          INSERT INTO users (id, email, username, tier, is_blocked, token_version)
          VALUES (${userId}, ${`${userId}@it.local`}, ${`u_${userId.slice(0, 8)}`}, 'Plus', FALSE, 0)
        `;

        vi.resetModules();
        delete process.env.REDIS_URL;
        process.env.DATABASE_URL = mainSchemaUrl;
        process.env.POSTGRES_URL = mainSchemaUrl;
        process.env.TEST_WITH_REAL_DB = "1";

        vi.doMock("@/lib/db/queries/connection", async (importOriginal) => {
          const actual =
            await importOriginal<
              typeof import("@/lib/db/queries/connection")
            >();
          return {
            ...actual,
            dbReady: async () => undefined,
            getHttpSql: undefined,
            getRawClient: () => sql,
          };
        });

        const {
          bumpAccountTokenVersion,
          evaluateSessionAuthority,
          invalidateAccountState,
        } = await import("@/lib/auth/account-state");

        expect(
          await evaluateSessionAuthority({ tokenVersion: 0, userId })
        ).toBe("ok");

        const nextVer = await bumpAccountTokenVersion(userId);
        expect(nextVer).toBe(1);

        expect(
          await evaluateSessionAuthority({ tokenVersion: 0, userId })
        ).toBe("refused");
        expect(
          await evaluateSessionAuthority({ tokenVersion: 1, userId })
        ).toBe("ok");

        await sql`UPDATE users SET is_blocked = TRUE WHERE id = ${userId}::uuid`;
        invalidateAccountState(userId);
        expect(
          await evaluateSessionAuthority({ tokenVersion: 1, userId })
        ).toBe("refused");

        expect(
          await evaluateSessionAuthority({
            tokenVersion: 0,
            userId: randomUUID(),
          })
        ).toBe("refused");
      } finally {
        vi.resetModules();
        if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = prevDbUrl;
        if (prevPostgresUrl === undefined) delete process.env.POSTGRES_URL;
        else process.env.POSTGRES_URL = prevPostgresUrl;
        if (prevRedisUrl === undefined) delete process.env.REDIS_URL;
        else process.env.REDIS_URL = prevRedisUrl;
        if (prevRealDb === undefined) delete process.env.TEST_WITH_REAL_DB;
        else process.env.TEST_WITH_REAL_DB = prevRealDb;
        await sql.end();
      }
    });

    it("5. Réplication des notifications : insertion idempotente et convergence isRead en base réelle", async () => {
      const sql = postgres(mainSchemaUrl, { max: 1, prepare: false });
      try {
        const db = drizzle(sql);
        const hostUserId = randomUUID();
        const email = `notif-${hostUserId.slice(0, 8)}@it.local`;
        await sql`
          INSERT INTO users (id, email, username, tier)
          VALUES (${hostUserId}, ${email}, ${`n_${hostUserId.slice(0, 8)}`}, 'Free')
        `;

        let sourceIsRead = false;
        vi.resetModules();
        vi.doMock("@/lib/db/queries/connection", async (importOriginal) => {
          const actual =
            await importOriginal<
              typeof import("@/lib/db/queries/connection")
            >();
          return {
            ...actual,
            dbReady: async () => db,
            getDb: () => db,
            getHttpDb: undefined,
            getHttpSql: undefined,
            getRawClient: () => sql,
          };
        });
        vi.doMock("@/lib/vibe/server/db", () => ({
          vibeSql: () => async (strings: TemplateStringsArray) => {
            const text = strings.join(" ");
            if (text.includes("AND NOT n.is_read")) {
              return sourceIsRead
                ? []
                : [
                    {
                      actor_avatar_url: null,
                      actor_username: "alice",
                      created_at: new Date().toISOString(),
                      id: 9001,
                      message: "A aimé votre post",
                      post_id: 1,
                      type: "like",
                    },
                  ];
            }
            if (text.includes("AND n.is_read = TRUE")) {
              return sourceIsRead ? [{ id: "9001" }] : [];
            }
            return [];
          },
        }));

        const { replicateVibeNotifications } = await import(
          "@/lib/notifications/replication"
        );

        const firstInserted = await replicateVibeNotifications(email);
        expect(firstInserted).toBe(1);

        // Rejeu idempotent : aucun doublon grâce à (origin, sourceId)
        const secondInserted = await replicateVibeNotifications(email);
        expect(secondInserted).toBe(0);

        const [beforeConv] = await sql`
          SELECT "isRead" FROM "Notification"
          WHERE origin = 'vibe' AND "sourceId" = '9001'
          LIMIT 1
        `;
        expect(beforeConv?.isRead).toBe(false);

        // Marquée lue côté Vibe -> convergence vers la table hôte Notification
        sourceIsRead = true;
        await replicateVibeNotifications(email);

        const [afterConv] = await sql`
          SELECT "isRead" FROM "Notification"
          WHERE origin = 'vibe' AND "sourceId" = '9001'
          LIMIT 1
        `;
        expect(afterConv?.isRead).toBe(true);
      } finally {
        vi.resetModules();
        await sql.end();
      }
    });
  }
);
