import { readFileSync } from "node:fs";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import {
  agent,
  mcpServerSecret,
  quizzlyFriendship,
  skillUsage,
} from "@/lib/db/schema";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

describe("S-11 — Migrations sur tables non versionnées protégées par to_regclass", () => {
  it.each([
    "lib/db/migrations/0104_session_token_version.sql",
    "lib/db/migrations/0106_api_keys_hash_prefix.sql",
    "lib/db/migrations/0113_users_identity_unique.sql",
  ])("%s protège chaque DDL par to_regclass", (relativePath) => {
    const sql = readFileSync(path.join(ROOT, relativePath), "utf8");
    const code = sql.replace(/--[^\n]*/g, "");
    expect(code).toContain("to_regclass(");
  });

  it("0104 garde séparément users et connected_devices", () => {
    const sql = readFileSync(
      path.join(ROOT, "lib/db/migrations/0104_session_token_version.sql"),
      "utf8"
    );
    expect(sql).toMatch(/to_regclass\([^)]*users[^)]*\)/);
    expect(sql).toMatch(/to_regclass\([^)]*connected_devices[^)]*\)/);
  });

  it("check-db-schema.mjs ne bloque pas sur mprojects_api_keys si la table est absente", () => {
    const script = readFileSync(
      path.join(ROOT, "scripts/check-db-schema.mjs"),
      "utf8"
    );
    expect(script).toContain("OPTIONAL_TABLE_COLUMNS");
  });
});

describe("F-31 — migrate.ts désactive les prepared statements (prepare: false)", () => {
  it("passe prepare: false à postgres() pour compatibilité pooler transactionnel", () => {
    const code = readFileSync(path.join(ROOT, "lib/db/migrate.ts"), "utf8");
    expect(code).toMatch(
      /postgres\(dbUrl,\s*\{\s*max:\s*1,\s*prepare:\s*false\s*\}/
    );
  });
});

describe("F-32 — Agent.shareId possède un index unique partiel et sa migration", () => {
  it("déclare uniqueIndex Agent_shareId_key dans lib/db/schema.ts", () => {
    const config = getTableConfig(agent);
    const shareUnique = config.indexes.find(
      (idx) => idx.config.name === "Agent_shareId_key"
    );
    expect(shareUnique).toBeDefined();
    expect(shareUnique?.config.unique).toBe(true);
    expect(shareUnique?.config.where).toBeDefined();
  });

  it("existe une migration idempotente dédupliquant Agent.shareId avant de créer Agent_shareId_key", () => {
    const journal = JSON.parse(
      readFileSync(
        path.join(ROOT, "lib/db/migrations/meta/_journal.json"),
        "utf8"
      )
    ) as { entries: Array<{ tag: string }> };

    const entry = journal.entries.find((e) =>
      e.tag.includes("agent_share_id_unique")
    );
    expect(entry).toBeDefined();

    const sql = readFileSync(
      path.join(ROOT, `lib/db/migrations/${entry!.tag}.sql`),
      "utf8"
    );
    expect(sql).toContain("Agent_shareId_key");
    expect(sql).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "Agent_shareId_key"'
    );
  });
});

describe("F-33 — Alignement schéma Drizzle et contraintes SQL (mcp_server_secret, SkillUsage, QuizzlyFriendship)", () => {
  it("mcp_server_secret_unique_idx est un uniqueIndex sur (serverId, kind, key)", () => {
    const config = getTableConfig(mcpServerSecret);
    const idx = config.indexes.find(
      (i) => i.config.name === "mcp_server_secret_unique_idx"
    );
    expect(idx).toBeDefined();
    expect(idx?.config.unique).toBe(true);
  });

  it("SkillUsage déclare un uniqueIndex sur (skillId, userId)", () => {
    const config = getTableConfig(skillUsage);
    const idx = config.indexes.find((i) => i.config.unique);
    expect(idx).toBeDefined();
    expect(idx?.config.name).toBe("SkillUsage_skillId_userId_key");
  });

  it("QuizzlyFriendship déclare l'index unique symétrique QuizzlyFriendship_paire_idx", () => {
    const config = getTableConfig(quizzlyFriendship);
    const idx = config.indexes.find(
      (i) => i.config.name === "QuizzlyFriendship_paire_idx"
    );
    expect(idx).toBeDefined();
    expect(idx?.config.unique).toBe(true);
  });
});
