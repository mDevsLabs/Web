import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockGetMaiUser = vi.fn();
const mockGetAgentScheduleById = vi.fn();
const mockMutateAgentSchedule = vi.fn();
const mockGetProjectAccess = vi.fn();
const mockGetPersistedTier = vi.fn();
const mockGetWeeklyAiTokenUsage = vi.fn();
const mockQuotaBoost = vi.fn(async () => 0);
const mockSaveChat = vi.fn();
const mockGetChatById = vi.fn();
const mockCreateNotification = vi.fn(async (_p: unknown) => undefined);

vi.mock("@/lib/auth/session", () => ({
  getMaiUser: () => mockGetMaiUser(),
}));
vi.mock("@/lib/chat/auth", () => ({
  enforceChatRateLimit: vi.fn(async () => undefined),
  reserveWeeklyTokenQuota: vi.fn(async () => ({
    markCommitted: vi.fn(),
    markUnreconciled: vi.fn(),
    release: vi.fn(async () => undefined),
    reservedTokens: 1024,
    response: null,
  })),
}));
vi.mock("@/lib/cron/schedule", () => ({
  planifierReveil: vi.fn(async () => ({ ok: false, reason: "disabled" })),
}));
vi.mock("@/lib/cron/wake-observer", () => ({
  observeWakeScheduleResult: () => ({ wakeScheduled: false }),
}));
vi.mock("@/lib/db/agent-foundation-queries", () => ({
  getAgentScheduleById: (p: unknown) => mockGetAgentScheduleById(p),
  listOccurrencesByScheduleId: vi.fn(async () => []),
  mutateAgentSchedule: (p: unknown) => mockMutateAgentSchedule(p),
  startOccurrence: vi.fn(async () => undefined),
}));
vi.mock("@/lib/projects/access", () => ({
  getProjectAccess: (p: unknown) => mockGetProjectAccess(p),
}));
vi.mock("@/lib/db/users", () => ({
  getPersistedTier: (p: unknown) => mockGetPersistedTier(p),
}));
vi.mock("@/lib/db/queries/connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/queries/connection")>()),
  getRawClient: () => ({}),
}));
vi.mock("@/lib/site/tiers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/site/tiers")>()),
  getUserQuotaBoost: () => mockQuotaBoost(),
}));
vi.mock("@/lib/agent/flags", () => ({
  filterToolsByFlags: (t: unknown) => t,
  getAgentFlags: () => ({ "agent.enabled": true }),
}));
vi.mock("@/lib/db/queries", () => ({
  createNotification: (p: unknown) => mockCreateNotification(p),
  getAgentById: vi.fn(async () => null),
  getChatById: (p: unknown) => mockGetChatById(p),
  getChatSecurity: vi.fn(async () => null),
  getMcpServersByUserId: vi.fn(async () => []),
  getMessagesByChatId: vi.fn(async () => []),
  getSkillById: vi.fn(async () => null),
  getWeeklyAiTokenUsage: (p: unknown) => mockGetWeeklyAiTokenUsage(p),
  saveChat: (p: unknown) => mockSaveChat(p),
  saveMessages: vi.fn(async () => undefined),
}));

import { PATCH } from "@/app/(chat)/api/agent/schedules/[id]/route";
import { executeScheduledRun } from "@/lib/agent/scheduler/execute";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";

const SCHEDULE_ID = "11111111-1111-4111-8111-111111111111";
const FOREIGN_PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const OWNED_PROJECT_ID = "33333333-3333-4333-8333-333333333333";

describe("R-04 — Validation stricte de projectId sur PATCH et exécution des schedules", () => {
  beforeEach(() => {
    mockGetMaiUser.mockReset().mockResolvedValue({
      email: "alice@exemple.fr",
      id: "user-alice",
      tier: "Pro",
    });
    mockGetAgentScheduleById.mockReset().mockResolvedValue({
      id: SCHEDULE_ID,
      nextDueAt: new Date("2026-12-25T09:00:00Z"),
      projectId: null,
      revision: 1,
      rule: { frequency: "daily", kind: "recurring", time: "09:00" },
      status: "active",
      timezone: "Europe/Paris",
      title: "Veille quotidienne",
      userId: "user-alice",
    });
    mockMutateAgentSchedule.mockReset().mockResolvedValue(true);
    mockGetProjectAccess.mockReset();
    mockGetPersistedTier
      .mockReset()
      .mockResolvedValue({ ok: true, tier: "pro" });
    mockGetWeeklyAiTokenUsage.mockReset().mockResolvedValue(100);
    mockQuotaBoost.mockReset().mockResolvedValue(0);
    mockSaveChat.mockReset();
    mockGetChatById.mockReset().mockResolvedValue(null);
    mockCreateNotification.mockReset().mockResolvedValue(undefined);
  });

  it("R-04a : refuse PATCH avec un projectId tiers et laisse le schedule inchangé", async () => {
    mockGetProjectAccess.mockResolvedValueOnce(null);

    const req = new Request(
      `https://example.com/api/agent/schedules/${SCHEDULE_ID}`,
      {
        body: JSON.stringify({
          expectedRevision: 1,
          mutation: {
            action: "update",
            patch: { projectId: FOREIGN_PROJECT_ID },
          },
        }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      }
    );

    const res = await PATCH(req, {
      params: Promise.resolve({ id: SCHEDULE_ID }),
    });
    expect(res.status).toBe(404);
    const json = (await res.json()) as { message?: string };
    expect(json.message).toBe("Projet introuvable.");
    expect(mockMutateAgentSchedule).not.toHaveBeenCalled();
  });

  it("R-04a : accepte PATCH vers un projet accessible (propriétaire ou membre)", async () => {
    mockGetProjectAccess.mockResolvedValueOnce({
      project: { id: OWNED_PROJECT_ID, name: "Mon projet" },
      role: "member",
    });

    const req = new Request(
      `https://example.com/api/agent/schedules/${SCHEDULE_ID}`,
      {
        body: JSON.stringify({
          expectedRevision: 1,
          mutation: {
            action: "update",
            patch: { projectId: OWNED_PROJECT_ID },
          },
        }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      }
    );

    const res = await PATCH(req, {
      params: Promise.resolve({ id: SCHEDULE_ID }),
    });
    expect(res.status).toBe(200);
    expect(mockMutateAgentSchedule).toHaveBeenCalledTimes(1);
  });

  it("R-04b : échoue fermé à l'exécution si l'accès au projet a été révoqué entre création et run (aucun chat créé)", async () => {
    mockGetProjectAccess.mockResolvedValueOnce(null);

    const outcome = await executeScheduledRun({
      occurrence: null,
      schedule: {
        agentId: null,
        config: {
          autonomy: "standard",
          enabledCategories: null,
          reasoningLevel: "medium",
        },
        createdAt: new Date(),
        deletedAt: null,
        id: SCHEDULE_ID,
        instructions: "Résumé hebdomadaire",
        lastError: null,
        lastRunAt: null,
        modelId: "mai-3-omni",
        nextDueAt: new Date(),
        projectId: FOREIGN_PROJECT_ID,
        revision: 1,
        rule: { frequency: "daily", kind: "recurring", time: "09:00" },
        status: "active",
        timezone: "Europe/Paris",
        title: "Veille projet",
        updatedAt: new Date(),
        userId: "user-alice",
      },
    });

    expect(outcome.outcome).toBe("failed");
    if (outcome.outcome === "failed") {
      expect(outcome.reason).toContain("projet");
      expect(outcome.runId).toBeNull();
    }
    expect(mockSaveChat).not.toHaveBeenCalled();
    expect(mockCreateNotification).toHaveBeenCalledTimes(1);
  });
});

describe("boosts de quota à l'exécution planifiée", () => {
  const baseLimit = getTierChatWeeklyLimit("pro");
  const baseSchedule = {
    agentId: null,
    config: {
      autonomy: "standard" as const,
      enabledCategories: null,
      reasoningLevel: "medium" as const,
    },
    createdAt: new Date(),
    deletedAt: null,
    id: SCHEDULE_ID,
    instructions: "Résumé hebdomadaire",
    lastError: null,
    lastRunAt: null,
    modelId: "mai-3-omni",
    nextDueAt: new Date(),
    projectId: FOREIGN_PROJECT_ID,
    revision: 1,
    rule: {
      frequency: "daily" as const,
      kind: "recurring" as const,
      time: "09:00",
    },
    status: "active" as const,
    timezone: "Europe/Paris",
    title: "Veille projet",
    updatedAt: new Date(),
    userId: "user-alice",
  };

  beforeEach(() => {
    mockGetPersistedTier
      .mockReset()
      .mockResolvedValue({ ok: true, tier: "pro" });
    mockGetProjectAccess.mockReset().mockResolvedValue(null);
    mockQuotaBoost.mockReset().mockResolvedValue(0);
    mockCreateNotification.mockReset().mockResolvedValue(undefined);
  });

  it("laisse passer un compte boosté au-delà de la limite de base", async () => {
    mockQuotaBoost.mockResolvedValueOnce(1_000_000);
    mockGetWeeklyAiTokenUsage.mockReset().mockResolvedValueOnce(baseLimit + 1);

    const outcome = await executeScheduledRun({
      occurrence: null,
      schedule: baseSchedule,
    });

    expect(outcome.outcome).toBe("failed");
    expect(mockGetProjectAccess).toHaveBeenCalledTimes(1);
  });

  it("refuse sans boost ou une fois le boost épuisé", async () => {
    for (const [boost, used] of [
      [0, baseLimit],
      [1_000_000, baseLimit + 1_000_000],
    ] as const) {
      mockQuotaBoost.mockResolvedValueOnce(boost);
      mockGetWeeklyAiTokenUsage.mockReset().mockResolvedValueOnce(used);

      const outcome = await executeScheduledRun({
        occurrence: null,
        schedule: baseSchedule,
      });

      expect(outcome).toEqual({
        outcome: "no_tools",
        reason: "Quota hebdomadaire de tokens atteint.",
        runId: null,
      });
    }
    expect(mockGetProjectAccess).not.toHaveBeenCalled();
  });
});
