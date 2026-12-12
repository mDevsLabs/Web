#!/usr/bin/env tsx
/**
 * Script idempotent de migration & purge des secrets historiques MCP :
 *  1. Extrait les éventuelles valeurs en clair résiduelles de `McpServer.authConfig`,
 *     `McpServer.env`, `McpServer.headers` et les drapeaux sensibles de `McpServer.args`
 *     (`--token=...`, `--api-key ...`, etc.) vers `mcp_server_secret` (chiffrés AES-256-GCM
 *     avec AAD `mcp:<serverId>:<userId>`).
 *  2. Remplace dans `McpServer.args` chaque secret par sa référence `${secret:arg:<key>}`
 *     et vide les colonnes JSON historiques (`'{}'::json`).
 *
 * Par défaut en mode audit (sans écriture). Passer `--apply` pour appliquer en base.
 * Usage : pnpm exec tsx scripts/purge-mcp-legacy-secrets.ts [--apply]
 */

import "dotenv/config";
import postgres from "postgres";
import { resolveDatabaseUrl } from "@/lib/db/connection-string";
import { extractArgSecrets } from "@/lib/mcp/arg-secrets";
import {
  encrypt,
  isEncryptionConfigured,
  mcpSecretContext,
} from "@/lib/mcp/encryption";

const applyMode = process.argv.includes("--apply");

function asRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && v.length > 0) {
      out[k] = v;
    }
  }
  return out;
}

async function main() {
  const dbUrl = resolveDatabaseUrl();
  if (!dbUrl) {
    console.error("DATABASE_URL ou POSTGRES_URL manquant.");
    process.exit(1);
  }
  if (applyMode && !isEncryptionConfigured()) {
    console.error(
      "MCP_ENCRYPTION_KEY requise en mode --apply pour chiffrer les secrets avant purge."
    );
    process.exit(1);
  }

  const sql = postgres(dbUrl, { max: 1, prepare: false });
  try {
    const servers = await sql<
      {
        args: unknown;
        authConfig: unknown;
        env: unknown;
        headers: unknown;
        id: string;
        userId: string;
      }[]
    >`
      SELECT "id", "userId", "args", "authConfig", "env", "headers"
      FROM "McpServer"
    `;

    let serversToPurge = 0;
    let secretsToMigrate = 0;

    for (const server of servers) {
      const auth = asRecord(server.authConfig);
      const env = asRecord(server.env);
      const headers = asRecord(server.headers);
      const argSplit = extractArgSecrets(server.args);

      const inlineSecrets: Array<{
        key: string;
        kind: "env" | "auth" | "header" | "arg";
        value: string;
      }> = [
        ...Object.entries(auth).map(([key, value]) => ({
          key,
          kind: "auth" as const,
          value,
        })),
        ...Object.entries(env).map(([key, value]) => ({
          key,
          kind: "env" as const,
          value,
        })),
        ...Object.entries(headers).map(([key, value]) => ({
          key,
          kind: "header" as const,
          value,
        })),
        ...argSplit.values,
      ];

      const hasDirtyJson =
        Object.keys(auth).length > 0 ||
        Object.keys(env).length > 0 ||
        Object.keys(headers).length > 0 ||
        argSplit.values.length > 0;

      if (!hasDirtyJson) {
        continue;
      }

      serversToPurge += 1;
      secretsToMigrate += inlineSecrets.length;

      if (!applyMode) {
        continue;
      }

      const context = mcpSecretContext({
        serverId: server.id,
        userId: server.userId,
      });

      await sql.begin(async (tx) => {
        for (const item of inlineSecrets) {
          const encryptedValue = encrypt(item.value, context);
          await tx`
            INSERT INTO "mcp_server_secret" ("serverId", "userId", "kind", "key", "encryptedValue")
            VALUES (${server.id}, ${server.userId}, ${item.kind}, ${item.key}, ${encryptedValue})
            ON CONFLICT ("serverId", "kind", "key")
            DO UPDATE SET "encryptedValue" = EXCLUDED."encryptedValue"
          `;
        }

        await tx`
          UPDATE "McpServer"
          SET
            "args" = ${JSON.stringify(argSplit.args)}::json,
            "authConfig" = '{}'::json,
            "env" = '{}'::json,
            "headers" = '{}'::json
          WHERE "id" = ${server.id} AND "userId" = ${server.userId}
        `;
      });
    }

    console.log(
      `[purge-mcp-legacy-secrets] mode=${applyMode ? "apply" : "dry-run"} serveurs=${serversToPurge} secrets=${secretsToMigrate}`
    );
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error("Purge MCP héritée échouée :", error);
  process.exit(1);
});
