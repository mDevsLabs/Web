import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORIGINAL_ENV = { ...process.env };

describe("F-27 — dbReady() réinitialise _migrationPromise après échec transitoire", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env = {
      ...ORIGINAL_ENV,
      DATABASE_URL:
        "postgres://user:pass@ep-old-fog.eu-central-1.aws.neon.tech/neondb?sslmode=require",
      DB_RUNTIME_DDL_REPAIR: "true",
    };
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.restoreAllMocks();
  });

  it("récupère proprement au deuxième appel dbReady() si la première migration échoue", async () => {
    let repairCallCount = 0;

    vi.doMock("server-only", () => ({}));
    vi.doMock("postgres", () => ({
      default: vi.fn(() => ({
        unsafe: vi.fn(async () => []),
      })),
    }));
    vi.doMock("drizzle-orm/postgres-js", () => ({
      drizzle: vi.fn(() => ({ kind: "pg-mock" })),
    }));
    vi.doMock("@/lib/db/queries/repair-ddl", () => ({
      ensureChatAndProjectTables: vi.fn(async () => {}),
      ensureCoreAndAuthTables: vi.fn(async () => {}),
      ensureMcpAndNotificationTables: vi.fn(async () => {}),
      ensureSkillAndAgentTables: vi.fn(async () => {}),
      repairDriftSchema: vi.fn(async () => {
        repairCallCount += 1;
        if (repairCallCount === 1) {
          throw new Error("Erreur transitoire de connexion");
        }
      }),
    }));

    const { dbReady, resetDbClientsForTests } = await import(
      "@/lib/db/queries/connection"
    );
    resetDbClientsForTests();

    await expect(dbReady()).rejects.toThrow("Erreur transitoire de connexion");
    const db = await dbReady();
    expect(db).toEqual({ kind: "pg-mock" });
    expect(repairCallCount).toBe(2);
  });
});
