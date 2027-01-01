import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  checkAgentWeeklyQuota: vi.fn(),
  createAgentSchedule: vi.fn(),
}));

vi.mock("@/lib/agent/gate", () => ({
  checkAgentAccess: () => ({ allowed: true, flags: {}, tier: "plus" }),
  checkAgentWeeklyQuota: mocks.checkAgentWeeklyQuota,
}));
vi.mock("@/lib/auth/session", () => ({ getMaiUser: vi.fn() }));
vi.mock("@/lib/chat/auth", () => ({
  authenticateChatRequest: async () => ({
    auth: {
      isFreeUser: false,
      maiUser: { email: "user@example.com", id: "u-1", tier: "plus" },
      sessionToken: "tok",
      userId: "u-1",
    },
  }),
  enforceChatRateLimit: async () => undefined,
}));
vi.mock("@/lib/cron/schedule", () => ({ planifierReveil: vi.fn() }));
vi.mock("@/lib/cron/wake-observer", () => ({
  observeWakeScheduleResult: vi.fn(),
}));
vi.mock("@/lib/db/agent-foundation-queries", () => ({
  createAgentSchedule: mocks.createAgentSchedule,
  listAgentSchedules: vi.fn(),
}));
vi.mock("@/lib/db/queries", () => ({ getAgentById: vi.fn() }));
vi.mock("@/lib/projects/access", () => ({ getProjectAccess: vi.fn() }));

import { POST } from "@/app/(chat)/api/agent/schedules/route";

function makeRequest() {
  return new Request("http://localhost/api/agent/schedules", {
    body: JSON.stringify({
      instructions: "Résume mes notes",
      kind: "schedule",
      modelId: "mai-3-omni",
      rule: { kind: "once", runAt: "2099-01-01T09:00" },
      timezone: "Europe/Paris",
      title: "Résumé",
    }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
}

describe("POST /api/agent/schedules : quota hebdomadaire", () => {
  beforeEach(() => {
    mocks.checkAgentWeeklyQuota.mockReset();
    mocks.createAgentSchedule
      .mockReset()
      .mockResolvedValue({ id: "s-1", nextDueAt: null, status: "active" });
  });

  it("refuse la création quand le quota est atteint", async () => {
    mocks.checkAgentWeeklyQuota.mockResolvedValue(
      Response.json({ code: "quota_exceeded" }, { status: 429 })
    );

    const response = await POST(makeRequest());

    expect(response.status).toBe(429);
    expect(mocks.createAgentSchedule).not.toHaveBeenCalled();
  });

  it("crée la planification quand le quota le permet", async () => {
    mocks.checkAgentWeeklyQuota.mockResolvedValue(null);

    const response = await POST(makeRequest());

    expect(response.status).toBe(201);
    expect(mocks.createAgentSchedule).toHaveBeenCalledTimes(1);
  });
});
