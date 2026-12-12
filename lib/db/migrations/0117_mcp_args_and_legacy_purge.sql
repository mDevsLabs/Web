-- Migration 0117: prise en charge des secrets d'arguments MCP (`kind='arg'`)
-- et purge idempotente des colonnes JSON héritées (`authConfig`, `env`, `headers`)
-- sur `"McpServer"`.
--
-- Remarque d'exploitation : exécuter `pnpm exec tsx scripts/purge-mcp-legacy-secrets.ts --apply`
-- avant d'appliquer cette migration si des serveurs historiques possèdent encore des secrets
-- non migrés dans `"McpServer"`.

--> statement-breakpoint
DO $$
DECLARE
  c RECORD;
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'mcp_server_secret')) IS NOT NULL THEN
    FOR c IN
      SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
      WHERE nsp.nspname = current_schema()
        AND rel.relname = 'mcp_server_secret'
        AND con.contype = 'c'
        AND pg_get_constraintdef(con.oid) LIKE '%kind%'
        AND pg_get_constraintdef(con.oid) NOT LIKE '%arg%'
    LOOP
      EXECUTE format('ALTER TABLE "mcp_server_secret" DROP CONSTRAINT IF EXISTS %I', c.conname);
    END LOOP;

    BEGIN
      ALTER TABLE "mcp_server_secret"
        ADD CONSTRAINT "mcp_server_secret_kind_check"
        CHECK ("kind" IN ('env','auth','header','arg'));
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'McpServer')) IS NOT NULL THEN
    UPDATE "McpServer"
    SET
      "authConfig" = '{}'::json,
      "env" = '{}'::json,
      "headers" = '{}'::json
    WHERE "authConfig"::text <> '{}'
       OR "env"::text <> '{}'
       OR "headers"::text <> '{}';
  END IF;
END $$;
