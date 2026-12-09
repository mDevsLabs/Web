import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const neonSqlMock = vi.fn<
  (...args: unknown[]) => Promise<Record<string, unknown>[]>
>(async () => []);
const neonFactoryMock = vi.fn(() => neonSqlMock);
const edgeConfigGetMock = vi.fn();
const redisGetMock = vi.fn();
const fetchMock = vi.fn();

vi.mock("@neondatabase/serverless", () => ({
  neon: neonFactoryMock,
}));

vi.mock("@vercel/global-config", () => ({
  get: edgeConfigGetMock,
}));

vi.mock("@/lib/cache/redis-client", () => ({
  getRedisClient: vi.fn(async () => ({
    get: redisGetMock,
  })),
}));

vi.mock("@/lib/agent/scheduler/engine", () => ({
  runSchedulerTick: vi.fn(),
}));

vi.mock("@/lib/agent/notifications/install", () => ({
  ensureAgentNotificationsInstalled: vi.fn(),
}));

async function loadModules() {
  vi.resetModules();
  const service = await import("@/lib/maintenance/maintenance-service");
  const { proxy } = await import("@/proxy");
  return { proxy, service };
}

describe("Middleware & maintenance — zéro réveil Neon inutile", {
  timeout: 20_000,
}, () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    neonSqlMock.mockReset();
    neonFactoryMock.mockClear();
    edgeConfigGetMock.mockReset();
    redisGetMock.mockReset();
    fetchMock.mockReset();
    delete process.env.EDGE_CONFIG;
    delete process.env.EDGE_CONFIG_ID;
    delete process.env.VERCEL_API_TOKEN;
    delete process.env.VERCEL_EDGE_CONFIG_TOKEN;
    delete process.env.REDIS_URL;
    delete process.env.MAINTENANCE_ENABLED;
    delete process.env.NEXT_PUBLIC_BASE_PATH;
    delete process.env.VERCEL;
    process.env.DATABASE_URL =
      "postgresql://neondb_owner:secret@ep-old-fog.aws.neon.tech/neondb?sslmode=require";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...savedEnv };
  });

  it("une requête vers /api/cron/agent sans secret ne déclenche aucune requête SQL et reçoit 401", async () => {
    process.env.CRON_SECRET = "secret-test";
    const { proxy } = await loadModules();
    const { GET } = await import("@/app/api/cron/agent/route");

    const req = new NextRequest("https://example.com/api/cron/agent");
    const proxyRes = await proxy(req);

    expect(proxyRes.status).toBe(200);
    expect(neonFactoryMock).not.toHaveBeenCalled();
    expect(neonSqlMock).not.toHaveBeenCalled();

    const routeRes = await GET(req);
    expect(routeRes.status).toBe(401);
    expect(neonSqlMock).not.toHaveBeenCalled();
  });

  it("une requête vers /api/app-version ou /api/health ne déclenche aucune requête SQL", async () => {
    const { proxy } = await loadModules();

    await proxy(new NextRequest("https://example.com/api/app-version"));
    await proxy(new NextRequest("https://example.com/api/health"));

    expect(neonFactoryMock).not.toHaveBeenCalled();
    expect(neonSqlMock).not.toHaveBeenCalled();
  });

  it("une maintenance active dans Edge Config bloque les routes concernées sans SQL", async () => {
    process.env.EDGE_CONFIG =
      "https://edge-config.vercel.com/ecfg_12345?token=tok";
    const now = Date.now();
    edgeConfigGetMock.mockResolvedValue({
      accessCode: "BYPASS99",
      createdAt: new Date(now - 60_000).toISOString(),
      description: "Migration planifiée",
      endAt: new Date(now + 600_000).toISOString(),
      id: "maint-1",
      isActive: true,
      name: "Maintenance test",
      startAt: new Date(now - 60_000).toISOString(),
      updatedAt: new Date(now - 60_000).toISOString(),
    });

    const { proxy } = await loadModules();
    const apiRes = await proxy(new NextRequest("https://example.com/api/chat"));
    const pageRes = await proxy(
      new NextRequest("https://example.com/settings")
    );

    expect(apiRes.status).toBe(503);
    expect(pageRes.status).toBe(307);
    expect(pageRes.headers.get("location")).toContain("/maintenance");
    expect(edgeConfigGetMock).toHaveBeenCalledWith("maintenance");
    expect(neonFactoryMock).not.toHaveBeenCalled();
    expect(neonSqlMock).not.toHaveBeenCalled();
  });

  it("lit la maintenance depuis Redis sans interroger Postgres quand Edge Config est absent", async () => {
    process.env.REDIS_URL = "rediss://default:pwd@redis.example:6379";
    const now = Date.now();
    redisGetMock.mockResolvedValue(
      JSON.stringify({
        accessCode: "CODE1",
        createdAt: new Date(now - 60_000).toISOString(),
        description: "Maintenance Redis",
        endAt: new Date(now + 600_000).toISOString(),
        id: "maint-redis",
        isActive: true,
        name: "Maintenance Redis",
        startAt: new Date(now - 60_000).toISOString(),
        updatedAt: new Date(now - 60_000).toISOString(),
      })
    );

    const { service } = await loadModules();
    const active = await service.getMaintenanceState();

    expect(active?.id).toBe("maint-redis");
    expect(redisGetMock).toHaveBeenCalledWith("maintenance");
    expect(neonFactoryMock).not.toHaveBeenCalled();
  });

  it("passe DATABASE_URL par sanitizeConnectionString et withPooler en repli Postgres", async () => {
    process.env.DATABASE_URL =
      '"postgresql://neondb_owner:secret@ep-old-fog.aws.neon.tech/neondb?sslmode=require"';
    neonSqlMock.mockResolvedValue([]);

    const { service } = await loadModules();
    await service.getMaintenanceState();

    expect(neonFactoryMock).toHaveBeenCalledWith(
      "postgresql://neondb_owner:secret@ep-old-fog-pooler.aws.neon.tech/neondb?sslmode=require"
    );
  });

  it("synchronise Edge Config lors de createMaintenanceWindow et stopCurrentMaintenance", async () => {
    process.env.EDGE_CONFIG =
      "https://edge-config.vercel.com/ecfg_abcde?token=readtok";
    process.env.VERCEL_API_TOKEN = "vercel-write-token";
    const now = new Date();
    const end = new Date(now.getTime() + 30 * 60_000);
    neonSqlMock.mockResolvedValueOnce([
      {
        accessCode: "ABC123",
        createdAt: now.toISOString(),
        description: "Test",
        endAt: end.toISOString(),
        id: "maint-created",
        isActive: true,
        name: "Maintenance",
        startAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ]);
    fetchMock.mockResolvedValue({ ok: true, text: async () => "{}" });

    const { service } = await loadModules();
    const created = await service.createMaintenanceWindow({
      endAt: end,
      name: "Maintenance",
      startAt: now,
    });

    expect(created?.id).toBe("maint-created");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.vercel.com/v1/edge-config/ecfg_abcde/items",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer vercel-write-token",
        }),
        method: "PATCH",
      })
    );

    neonSqlMock.mockResolvedValueOnce([{ id: "maint-created" }]);
    await service.stopCurrentMaintenance();
    const lastCall = fetchMock.mock.calls.at(-1);
    expect(String(lastCall?.[1]?.body)).toContain('"value":null');
  });
});
