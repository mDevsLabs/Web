/**
 * Tests unitaires — Modification 5 : ordonnancement événementiel QStash et
 * suppression des accès base non authentifiés sur /api/cron/planning.
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const publishJsonMock = vi.fn();

vi.mock("server-only", () => ({}));

vi.mock("@upstash/qstash", () => ({
  Client: vi.fn(function MockQstashClient() {
    return {
      publishJSON: publishJsonMock,
    };
  }),
}));

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  publishJsonMock.mockReset().mockResolvedValue({ messageId: "msg_qstash_1" });
  process.env = { ...ORIGINAL_ENV };
  delete process.env.CRON_EVENT_DRIVEN;
  delete process.env.QSTASH_TOKEN;
  delete process.env.APP_URL;
  delete process.env.CRON_SECRET;
  vi.resetModules();
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe("Ordonnancement événementiel QStash (planifierReveil)", () => {
  it("reste inactif tant que CRON_EVENT_DRIVEN !== 'on'", async () => {
    process.env.QSTASH_TOKEN = "qstash-tok";
    process.env.APP_URL = "https://mai.example.com";

    const { planifierReveil, resetQstashClientForTests } = await import(
      "@/lib/cron/schedule"
    );
    resetQstashClientForTests();

    const result = await planifierReveil({
      echeance: new Date(Date.now() + 60_000),
      route: "/api/cron/planning",
    });

    expect(result).toEqual({ reason: "disabled", scheduled: false });
    expect(publishJsonMock).not.toHaveBeenCalled();
  });

  it("publie un message différé avec notBefore et Bearer CRON_SECRET", async () => {
    process.env.CRON_EVENT_DRIVEN = "on";
    process.env.QSTASH_TOKEN = "qstash-tok";
    process.env.APP_URL = "https://mai.example.com/";
    process.env.CRON_SECRET = "cron-secret-123";

    const { planifierReveil, resetQstashClientForTests } = await import(
      "@/lib/cron/schedule"
    );
    resetQstashClientForTests();

    const targetDate = new Date("2030-01-01T12:00:00.000Z");
    const result = await planifierReveil({
      deduplicationId: "plan-42",
      echeance: targetDate,
      payload: { scheduledMessageId: "42" },
      route: "/api/cron/planning",
    });

    expect(result).toEqual({
      messageId: "msg_qstash_1",
      notBefore: Math.floor(targetDate.getTime() / 1000),
      scheduled: true,
    });
    expect(publishJsonMock).toHaveBeenCalledWith({
      body: { scheduledMessageId: "42" },
      deduplicationId: "plan-42",
      headers: { Authorization: "Bearer cron-secret-123" },
      notBefore: Math.floor(targetDate.getTime() / 1000),
      retries: 2,
      url: "https://mai.example.com/api/cron/planning",
    });
  });

  it("rejette un appel /api/cron/planning sans secret avant toute requête SQL ou session", async () => {
    const dbMock = vi.fn();
    vi.doMock("@/lib/db/queries", () => ({
      getDueScheduledMessages: dbMock,
    }));
    vi.doMock("@/lib/planning/executor", () => ({
      executeScheduledMessage: vi.fn(),
    }));

    process.env.CRON_SECRET = "expected-secret";
    const { GET } = await import("@/app/api/cron/planning/route");

    const response = await GET(
      new Request("https://mai.example.com/api/cron/planning")
    );

    expect(response.status).toBe(401);
    expect(dbMock).not.toHaveBeenCalled();
  });

  it("confirme que les fichiers CRON redondants ont été supprimés", () => {
    expect(existsSync(resolve(process.cwd(), "lib/cron/lazy.ts"))).toBe(false);
    expect(
      existsSync(resolve(process.cwd(), "app/api/cron/daily/route.ts"))
    ).toBe(false);
    expect(
      existsSync(resolve(process.cwd(), "scripts/cron/run-direct.ts"))
    ).toBe(false);
  });
});
