#!/usr/bin/env tsx
/**
 * Script idempotent de purge et de migration des secrets hérités en clair :
 *  1. Supprime les anciens OTP en clair ou expirés (`verification_codes`).
 *  2. Purge les entrées expirées de `token_blacklist` et remplace tout jeton
 *     brut encore valide par son empreinte `sha256:<hex>`.
 *  3. Efface les valeurs `api_key` legacy dans `mprojects_speech_generations`,
 *     `mprojects_image_generations` et `mprojects_image_tasks`.
 *  4. Chiffre les éventuels secrets `user_totp.secret` non chiffrés (si
 *     `MCP_ENCRYPTION_KEY` est configurée) et hache les `backup_codes` non
 *     hachés.
 *
 * Usage : pnpm exec tsx scripts/purge-legacy-plaintext-secrets.ts [--dry-run]
 */

import "dotenv/config";
import { createHash } from "node:crypto";
import postgres from "postgres";
import { encryptTotpSecret, hashTotpBackupCode } from "@/lib/auth/totp";
import { resolveDatabaseUrl } from "@/lib/db/connection-string";
import { isEncrypted, isEncryptionConfigured } from "@/lib/mcp/encryption";

const dryRun = process.argv.includes("--dry-run");

async function tableExists(sql: postgres.Sql, name: string): Promise<boolean> {
  const rows = await sql<{ reg: string | null }[]>`
    SELECT to_regclass(${`public."${name}"`})::text AS reg
  `;
  return Boolean(rows[0]?.reg);
}

async function columnExists(
  sql: postgres.Sql,
  table: string,
  column: string
): Promise<boolean> {
  const rows = await sql<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = ${table}
        AND column_name = ${column}
    ) AS exists
  `;
  return Boolean(rows[0]?.exists);
}

async function main() {
  const dbUrl = resolveDatabaseUrl();
  if (!dbUrl) {
    console.error("DATABASE_URL ou POSTGRES_URL manquant.");
    process.exit(1);
  }

  const sql = postgres(dbUrl, { max: 1, prepare: false });
  try {
    if (await tableExists(sql, "verification_codes")) {
      const legacyOtps = await sql<{ count: string }[]>`
        SELECT COUNT(*)::text AS count
        FROM "verification_codes"
        WHERE "code" !~ '^[a-f0-9]{64}$' OR "expires_at" < NOW()
      `;
      console.log(
        `[verification_codes] OTP en clair ou expirés à purger : ${legacyOtps[0]?.count ?? "0"}`
      );
      if (!dryRun) {
        await sql`
          DELETE FROM "verification_codes"
          WHERE "code" !~ '^[a-f0-9]{64}$' OR "expires_at" < NOW()
        `;
      }
    }

    if (await tableExists(sql, "token_blacklist")) {
      const expired = await sql<{ count: string }[]>`
        SELECT COUNT(*)::text AS count
        FROM "token_blacklist"
        WHERE "expires_at" < NOW() OR "revoked_at" < NOW() - interval '14 days'
      `;
      console.log(
        `[token_blacklist] entrées expirées à purger : ${expired[0]?.count ?? "0"}`
      );
      if (!dryRun) {
        await sql`
          DELETE FROM "token_blacklist"
          WHERE "expires_at" < NOW() OR "revoked_at" < NOW() - interval '14 days'
        `;
      }

      const rawTokens = await sql<
        { expires_at: Date; revoked_at: Date; token: string }[]
      >`
        SELECT "token", "revoked_at", "expires_at"
        FROM "token_blacklist"
        WHERE "token" !~ '^(sha256:[a-f0-9]{64}|jti:.+)$'
      `;
      console.log(
        `[token_blacklist] jetons bruts actifs à hacher : ${rawTokens.length}`
      );
      if (!dryRun) {
        for (const row of rawTokens) {
          const digest = createHash("sha256").update(row.token).digest("hex");
          const label = `sha256:${digest}`;
          await sql`
            INSERT INTO "token_blacklist" ("token", "revoked_at", "expires_at")
            VALUES (${label}, ${row.revoked_at.toISOString()}::timestamp, ${row.expires_at.toISOString()}::timestamp)
            ON CONFLICT ("token") DO NOTHING
          `;
          await sql`
            DELETE FROM "token_blacklist" WHERE "token" = ${row.token}
          `;
        }
      }
    }

    for (const table of [
      "mprojects_speech_generations",
      "mprojects_image_generations",
      "mprojects_image_tasks",
    ]) {
      if (
        (await tableExists(sql, table)) &&
        (await columnExists(sql, table, "api_key"))
      ) {
        const rows = await sql.unsafe<{ count: string }[]>(
          `SELECT COUNT(*)::text AS count FROM "${table}" WHERE "api_key" IS NOT NULL`
        );
        console.log(
          `[${table}] api_key legacy non nulles à effacer : ${rows[0]?.count ?? "0"}`
        );
        if (!dryRun) {
          await sql.unsafe(
            `UPDATE "${table}" SET "api_key" = NULL WHERE "api_key" IS NOT NULL`
          );
        }
      }
    }

    if (await tableExists(sql, "user_totp")) {
      const rows = await sql<
        { backup_codes: string[]; secret: string; user_id: string }[]
      >`
        SELECT "user_id", "secret", "backup_codes" FROM "user_totp"
      `;
      let migratedTotp = 0;
      for (const row of rows) {
        const needsSecretEnc = !isEncrypted(row.secret);
        const needsCodesHash = row.backup_codes.some(
          (code) => !code.startsWith("scrypt$")
        );
        if (!needsSecretEnc && !needsCodesHash) {
          continue;
        }
        migratedTotp += 1;
        if (!dryRun) {
          if (needsSecretEnc && !isEncryptionConfigured()) {
            throw new Error(
              "MCP_ENCRYPTION_KEY requis pour chiffrer les secrets TOTP existants."
            );
          }
          const nextSecret = needsSecretEnc
            ? encryptTotpSecret(row.secret, row.user_id)
            : row.secret;
          const nextCodes = needsCodesHash
            ? await Promise.all(
                row.backup_codes.map((code) =>
                  code.startsWith("scrypt$")
                    ? Promise.resolve(code)
                    : hashTotpBackupCode(code)
                )
              )
            : row.backup_codes;
          await sql`
            UPDATE "user_totp"
            SET "secret" = ${nextSecret}, "backup_codes" = ${nextCodes}
            WHERE "user_id" = ${row.user_id}
          `;
        }
      }
      console.log(`[user_totp] lignes à migrer : ${migratedTotp}`);
    }
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error("Purge des secrets en clair échouée :", error);
  process.exit(1);
});
