import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Compare la migration historique `026_vibe_stories.sql` (immuable à cause des
 * sommes de contrôle du migrateur Vibe) avec `ensureStoriesTables()` dans
 * `lib/vibe/server/api/backend/stories/helpers.ts`.
 *
 * Les ajouts ultérieurs (`poll`, `stickers`, `style`, `vibe_story_poll_votes`)
 * sont explicitement listés comme extensions additives afin de détecter toute
 * divergence silencieuse sur la structure de base ou sur ces extensions.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const MIGRATION_PATH = path.join(
  ROOT,
  "apps/vibe/lib/db/migrations/026_vibe_stories.sql"
);
const HELPERS_PATH = path.join(
  ROOT,
  "lib/vibe/server/api/backend/stories/helpers.ts"
);

const ALLOWED_EXTRA_TABLES = new Set(["vibe_story_poll_votes"]);
const ALLOWED_EXTRA_INDEXES = new Set(["idx_story_poll_votes_story"]);
const ALLOWED_EXTRA_COLUMNS: Record<string, string[]> = {
  vibe_stories: ["poll", "stickers", "style"],
};

function normalizeSql(fragment: string): string {
  return fragment
    .replace(/--.*$/gm, "")
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/,\s+/g, ", ")
    .trim();
}

function extractTables(source: string): Map<string, string> {
  const tables = new Map<string, string>();
  const re =
    /CREATE TABLE IF NOT EXISTS\s+([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\n\s*\)/gi;
  for (const match of source.matchAll(re)) {
    const name = match[1]?.toLowerCase();
    const body = match[2];
    if (name && body) {
      tables.set(name, normalizeSql(body));
    }
  }
  return tables;
}

function extractIndexes(source: string): Map<string, string> {
  const indexes = new Map<string, string>();
  const re =
    /CREATE INDEX IF NOT EXISTS\s+([a-z_][a-z0-9_]*)\s+ON\s+([\s\S]*?)(?:;|`)/gi;
  for (const match of source.matchAll(re)) {
    const name = match[1]?.toLowerCase();
    const def = match[2];
    if (name && def) {
      indexes.set(name, normalizeSql(def));
    }
  }
  return indexes;
}

function extractAddedColumns(source: string): Map<string, string[]> {
  const added = new Map<string, string[]>();
  const re =
    /ALTER TABLE\s+([a-z_][a-z0-9_]*)\s+ADD COLUMN IF NOT EXISTS\s+([a-z_][a-z0-9_]*)/gi;
  for (const match of source.matchAll(re)) {
    const table = match[1]?.toLowerCase();
    const col = match[2]?.toLowerCase();
    if (table && col) {
      added.set(table, [...(added.get(table) ?? []), col].sort());
    }
  }
  return added;
}

function extractEnsureStoriesBody(source: string): string {
  const start = source.indexOf("export async function ensureStoriesTables()");
  expect(start).toBeGreaterThan(-1);
  const end = source.indexOf("export function getStoryDayKey", start);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe("Stories Vibe — cohérence ensureStoriesTables() / migration 026", () => {
  const migrationSql = readFileSync(MIGRATION_PATH, "utf8");
  const helpersBody = extractEnsureStoriesBody(
    readFileSync(HELPERS_PATH, "utf8")
  );

  it("reprend à l'identique toutes les tables et contraintes de la migration 026", () => {
    const migrationTables = extractTables(migrationSql);
    const runtimeTables = extractTables(helpersBody);

    expect(migrationTables.size).toBe(5);
    for (const [tableName, migrationDef] of migrationTables) {
      expect(
        runtimeTables.has(tableName),
        `table ${tableName} absente de ensureStoriesTables()`
      ).toBe(true);
      expect(
        runtimeTables.get(tableName),
        `définition divergente pour ${tableName}`
      ).toBe(migrationDef);
    }

    const extraTables = [...runtimeTables.keys()]
      .filter((name) => !migrationTables.has(name))
      .sort();
    expect(extraTables).toEqual([...ALLOWED_EXTRA_TABLES].sort());
  });

  it("reprend à l'identique tous les index (y compris le prédicat partiel) de la migration 026", () => {
    const migrationIndexes = extractIndexes(migrationSql);
    const runtimeIndexes = extractIndexes(helpersBody);

    expect(migrationIndexes.size).toBe(5);
    for (const [indexName, migrationDef] of migrationIndexes) {
      expect(
        runtimeIndexes.has(indexName),
        `index ${indexName} absent de ensureStoriesTables()`
      ).toBe(true);
      expect(
        runtimeIndexes.get(indexName),
        `définition divergente pour l'index ${indexName}`
      ).toBe(migrationDef);
    }

    const extraIndexes = [...runtimeIndexes.keys()]
      .filter((name) => !migrationIndexes.has(name))
      .sort();
    expect(extraIndexes).toEqual([...ALLOWED_EXTRA_INDEXES].sort());
  });

  it("déclare exactement les colonnes additives documentées hors migration 026", () => {
    const addedColumns = extractAddedColumns(helpersBody);
    expect(Object.fromEntries(addedColumns)).toEqual(ALLOWED_EXTRA_COLUMNS);
  });
});
