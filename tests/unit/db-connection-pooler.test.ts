/**
 * Tests unitaires — Modification 4 : connexions Postgres, pooler Neon,
 * idle_timeout prod/dev, driver HTTP serverless et garde DB_RUNTIME_DDL_REPAIR.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const postgresCalls: Array<{
  url: string;
  options: Record<string, unknown>;
}> = [];
const sqlQueriesExecuted: string[] = [];
const neonCalls: string[] = [];

vi.mock("server-only", () => ({}));

vi.mock("postgres", () => ({
  default: vi.fn((url: string, options: Record<string, unknown>) => {
    postgresCalls.push({ options, url });
    const mockClient = {
      unsafe: vi.fn((sql: string) => {
        sqlQueriesExecuted.push(sql);
        return Promise.resolve([]);
      }),
    };
    return mockClient;
  }),
}));

vi.mock("drizzle-orm/postgres-js", () => ({
  drizzle: vi.fn((client: unknown) => ({ kind: "pg", client })),
}));

vi.mock("@neondatabase/serverless", () => ({
  neon: vi.fn((url: string) => {
    neonCalls.push(url);
    return vi.fn();
  }),
}));

vi.mock("drizzle-orm/neon-http", () => ({
  drizzle: vi.fn((sqlClient: unknown) => ({ kind: "neon-http", sqlClient })),
}));

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  postgresCalls.length = 0;
  sqlQueriesExecuted.length = 0;
  neonCalls.length = 0;
  process.env = {
    ...ORIGINAL_ENV,
    DATABASE_URL:
      '"postgres://user:pass@ep-old-fog.eu-central-1.aws.neon.tech/neondb?sslmode=require"',
  };
  delete process.env.POSTGRES_URL;
  delete process.env.DB_RUNTIME_DDL_REPAIR;
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  process.env = { ...ORIGINAL_ENV };
});

describe("Connexion Postgres serverless et driver HTTP Neon", () => {
  it("passe DATABASE_URL par sanitizeConnectionString et withPooler en production avec idle_timeout=5", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { getDb, resetDbClientsForTests } = await import(
      "@/lib/db/queries/connection"
    );
    resetDbClientsForTests();

    await getDb();

    expect(postgresCalls).toHaveLength(1);
    expect(postgresCalls[0]?.url).toBe(
      "postgres://user:pass@ep-old-fog-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require"
    );
    expect(postgresCalls[0]?.options.idle_timeout).toBe(5);
    expect(postgresCalls[0]?.options.max).toBe(3);
  });

  it("conserve idle_timeout=20 hors production", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const { getDb, resetDbClientsForTests } = await import(
      "@/lib/db/queries/connection"
    );
    resetDbClientsForTests();

    await getDb();

    expect(postgresCalls).toHaveLength(1);
    expect(postgresCalls[0]?.options.idle_timeout).toBe(20);
  });

  it("n'exécute aucun DDL runtime tant que DB_RUNTIME_DDL_REPAIR !== 'true'", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { dbReady, resetDbClientsForTests } = await import(
      "@/lib/db/queries/connection"
    );
    resetDbClientsForTests();

    await dbReady();
    expect(sqlQueriesExecuted).toHaveLength(0);
  });

  it("vérifie que ensureColumnDefaults possède aussi le garde DB_RUNTIME_DDL_REPAIR", () => {
    const source = readFileSync(
      resolve(process.cwd(), "lib/db/queries/connection.ts"),
      "utf-8"
    );
    const fnMatch = source.match(
      /async function ensureColumnDefaults[\s\S]*?(?=\nasync function ensureTableTypes)/
    );
    expect(fnMatch?.[0]).toContain("DB_RUNTIME_DDL_REPAIR");
  });

  it("fournit getHttpDb() sur @neondatabase/serverless avec withPooler sans ouvrir de pool TCP", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { getHttpDb, resetDbClientsForTests } = await import(
      "@/lib/db/queries/connection"
    );
    resetDbClientsForTests();

    const db = getHttpDb() as unknown as { kind: string };

    expect(db.kind).toBe("neon-http");
    expect(neonCalls).toHaveLength(1);
    expect(neonCalls[0]).toBe(
      "postgres://user:pass@ep-old-fog-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require"
    );
    expect(postgresCalls).toHaveLength(0);
  });
});
