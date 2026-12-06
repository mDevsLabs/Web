import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sqlCalls: string[] = [];
const sqlMock = vi.fn(async (strings: TemplateStringsArray) => {
  sqlCalls.push(strings.join("?"));
  return [];
});

const publishMock = vi.fn(async () => 1);
const incrMock = vi.fn(async () => 1);
const expireMock = vi.fn(async () => true);
const decrMock = vi.fn(async () => 0);
const delMock = vi.fn(async () => 1);

vi.mock("@/lib/vibe/server/api/backend/config", () => ({
  extractToken: vi.fn(() => "tok"),
  getDb: () => sqlMock,
  verifyToken: vi.fn(async () => ({ sub: "42" })),
}));

vi.mock("@/lib/cache/redis-client", () => ({
  getRedisClient: vi.fn(async () =>
    process.env.REDIS_URL
      ? {
          decr: decrMock,
          del: delMock,
          expire: expireMock,
          incr: incrMock,
          publish: publishMock,
        }
      : null
  ),
  subscribeRedisChannel: vi.fn(async () => async () => {}),
}));

describe("Vibe Realtime — backoff SSE, purge throttlée, typing Redis et zéro DDL", () => {
  const savedEnv = { ...process.env };

  beforeEach(async () => {
    sqlCalls.length = 0;
    sqlMock.mockClear();
    publishMock.mockClear();
    const mod = await import("@/lib/vibe/server/api/backend/realtime");
    mod.resetRealtimePurgeForTests();
    delete process.env.REDIS_URL;
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("calcule le backoff progressif 1s → 5s → 15s selon la durée sans événement", async () => {
    const { computeRealtimePollDelayMs } = await import(
      "@/lib/vibe/server/api/backend/realtime"
    );
    expect(computeRealtimePollDelayMs(0)).toBe(1000);
    expect(computeRealtimePollDelayMs(29_999)).toBe(1000);
    expect(computeRealtimePollDelayMs(30_000)).toBe(5000);
    expect(computeRealtimePollDelayMs(119_999)).toBe(5000);
    expect(computeRealtimePollDelayMs(120_000)).toBe(15_000);
  });

  it("limite le DELETE de purge à au plus une fois par minute", async () => {
    const { pushRealtimeEvent, shouldRunRealtimePurge } = await import(
      "@/lib/vibe/server/api/backend/realtime"
    );

    expect(shouldRunRealtimePurge(100_000)).toBe(true);
    expect(shouldRunRealtimePurge(120_000)).toBe(false);
    expect(shouldRunRealtimePurge(160_000)).toBe(true);

    // Réinitialiser puis tester 2 push successifs : 2 INSERT mais 1 seul DELETE
    const mod = await import("@/lib/vibe/server/api/backend/realtime");
    mod.resetRealtimePurgeForTests();
    await pushRealtimeEvent(42, "post_stats", { likes: 1 });
    await pushRealtimeEvent(42, "post_stats", { likes: 2 });

    const inserts = sqlCalls.filter((q) =>
      q.includes("INSERT INTO realtime_events")
    );
    const deletes = sqlCalls.filter((q) =>
      q.includes("DELETE FROM realtime_events")
    );
    expect(inserts).toHaveLength(2);
    expect(deletes).toHaveLength(1);
  });

  it("n'écrit jamais dm_typing en base et publie via Redis pub/sub quand REDIS_URL est définie", async () => {
    const { pushRealtimeEvent } = await import(
      "@/lib/vibe/server/api/backend/realtime"
    );

    // Sans REDIS_URL : ignoré, zéro SQL
    await pushRealtimeEvent(42, "dm_typing", { typing: true, user_id: 7 });
    expect(sqlMock).not.toHaveBeenCalled();
    expect(publishMock).not.toHaveBeenCalled();

    // Avec REDIS_URL : publié sur Redis, toujours zéro SQL
    process.env.REDIS_URL = "rediss://default:pwd@redis.example:6379";
    await pushRealtimeEvent(42, "dm_typing", { typing: true, user_id: 7 });
    expect(sqlMock).not.toHaveBeenCalled();
    expect(publishMock).toHaveBeenCalledWith(
      "vibe:typing:42",
      JSON.stringify({ typing: true, user_id: 7 })
    );
  });

  it("retire ensureRealtimeTables du chemin des requêtes et fournit la migration 0097", () => {
    const root = process.cwd();
    const source = readFileSync(
      join(root, "lib/vibe/server/api/backend/realtime.ts"),
      "utf8"
    );
    expect(source).not.toContain("ensureRealtimeTables");
    expect(source).not.toContain("CREATE TABLE");

    const migration = readFileSync(
      join(root, "lib/db/migrations/0097_vibe_realtime_events.sql"),
      "utf8"
    );
    expect(migration).toContain("CREATE TABLE IF NOT EXISTS");
    expect(migration).toContain('"realtime_events"');
  });

  it("ferme et rouvre EventSource sur visibilitychange en conservant le jeton", async () => {
    const closed: number[] = [];
    const opened: string[] = [];
    const listeners = new Map<string, Array<(e: unknown) => void>>();

    class MockEventSource {
      constructor(url: string) {
        opened.push(url);
      }
      addEventListener(type: string, cb: (e: unknown) => void) {
        const list = listeners.get(type) ?? [];
        list.push(cb);
        listeners.set(type, list);
      }
      close() {
        closed.push(opened.length);
      }
    }

    let hidden = false;
    const docListeners = new Map<string, Set<() => void>>();

    vi.stubGlobal("window", {
      dispatchEvent: vi.fn(),
    });
    vi.stubGlobal("EventSource", MockEventSource);
    vi.stubGlobal("document", {
      addEventListener: (ev: string, cb: () => void) => {
        const set = docListeners.get(ev) ?? new Set();
        set.add(cb);
        docListeners.set(ev, set);
      },
      get hidden() {
        return hidden;
      },
      removeEventListener: (ev: string, cb: () => void) => {
        docListeners.get(ev)?.delete(cb);
      },
    });

    vi.resetModules();
    const { RealtimeService } = await import(
      "@/lib/vibe/services/realtimeService"
    );

    RealtimeService.start("jwt-token-1");
    expect(opened).toHaveLength(1);
    expect(RealtimeService.isConnected).toBe(true);

    // Onglet masqué -> ferme l'EventSource sans perdre le token
    hidden = true;
    for (const cb of docListeners.get("visibilitychange") ?? []) {
      cb();
    }
    expect(closed).toHaveLength(1);
    expect(RealtimeService.isConnected).toBe(false);

    // Onglet visible -> rouvre avec le même jeton
    hidden = false;
    for (const cb of docListeners.get("visibilitychange") ?? []) {
      cb();
    }
    expect(opened).toHaveLength(2);
    expect(RealtimeService.isConnected).toBe(true);

    RealtimeService.stop();
    vi.unstubAllGlobals();
  });
});
