import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryLimitForTier } from "@/lib/auth/plan";
import { getTierPageLimit } from "@/lib/plans/tier-limits";

const {
  getPersistedTierMock,
  requireUserMock,
  countPagesByOwnerMock,
  listPagesMock,
  createMemoryWithinLimitMock,
  getGlobalMemoriesMock,
  reserveDailyImageQuotaMock,
  loadAgentSettingsMock,
  fetchUserModelsMock,
} = vi.hoisted(() => ({
  countPagesByOwnerMock: vi.fn(async (..._args: unknown[]) => 10),
  createMemoryWithinLimitMock: vi.fn(async (params: { limit: number }) => ({
    limit: params.limit,
    status: "limit_reached" as const,
  })),
  fetchUserModelsMock: vi.fn(async (..._args: unknown[]) => []),
  getGlobalMemoriesMock: vi.fn(async (..._args: unknown[]) => []),
  getPersistedTierMock: vi.fn(async (..._args: unknown[]) => ({
    ok: true as const,
    tier: "free" as const,
  })),
  listPagesMock: vi.fn(async (..._args: unknown[]) => []),
  loadAgentSettingsMock: vi.fn(async (..._args: unknown[]) => ({
    defaultMode: "agent" as const,
    defaultModel: null,
    defaultProjectId: null,
    toolPermissions: {},
  })),
  requireUserMock: vi.fn(async (..._args: unknown[]) => ({
    user: {
      email: "alice@example.com",
      id: "user-alice",
      tier: "Max",
      username: "alice",
    },
    userId: "user-alice",
  })),
  reserveDailyImageQuotaMock: vi.fn(async (params: { dailyLimit: number }) => ({
    limit: params.dailyLimit,
    ok: false as const,
    used: params.dailyLimit,
  })),
}));

vi.mock("@/lib/db/users", () => ({
  getPersistedTier: (...args: unknown[]) => getPersistedTierMock(...args),
}));

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: (...args: unknown[]) => requireUserMock(...args),
  unauthorizedResponse: () => new Response("Unauthorized", { status: 401 }),
}));

vi.mock("@/lib/auth/session", () => ({
  getMaiSessionToken: vi.fn(async () => "session-token"),
  getMaiUser: vi.fn(async () => (await requireUserMock())?.user ?? null),
}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforceApiRateLimit: vi.fn(async () => null),
}));

vi.mock("@/lib/security/origine-confiance", () => ({
  refuserMutationCrossOrigin: () => null,
}));

vi.mock("@/lib/db/queries/pages", () => ({
  countPagesByOwner: (...args: unknown[]) => countPagesByOwnerMock(...args),
  listPages: (...args: unknown[]) => listPagesMock(...args),
  PageContentTooLong: class extends Error {},
  PageRevisionConflict: class extends Error {},
}));

vi.mock("@/lib/db/queries", () => ({
  createMemoryWithinLimit: (params: { limit: number }) =>
    createMemoryWithinLimitMock(params),
  getAgentById: vi.fn(async () => null),
  getAgentMemories: vi.fn(async () => []),
  getGlobalMemories: (...args: unknown[]) => getGlobalMemoriesMock(...args),
  getProjectById: vi.fn(async () => null),
  getProjectMemories: vi.fn(async () => []),
  getProjectsByUserId: vi.fn(async () => []),
  getUserMemoriesWithScope: vi.fn(async () => []),
}));

vi.mock("@/lib/db/queries/generations", () => ({
  confirmImageGenerationReservation: vi.fn(async () => undefined),
  releaseImageGenerationReservation: vi.fn(async () => undefined),
  reserveDailyImageQuota: (params: { dailyLimit: number }) =>
    reserveDailyImageQuotaMock(params),
}));

vi.mock("@/lib/ai/catalog/media-models", () => ({
  resolveCometImageModelForRequest: vi.fn(async () => ({
    model: { id: "gpt-image-1-mini" },
    ok: true as const,
  })),
}));

vi.mock("@/lib/features/connector-research-flags", () => ({
  isDeepResearchEnabled: () => true,
}));

vi.mock("@/lib/agent/flags", () => ({
  getAgentFlags: () => ({ "agent.enabled": true }),
}));

vi.mock("@/lib/agent/channel", () => ({
  AGENT_MODES: ["chat", "agent", "plan"] as const,
  getAgentChannelInfo: () => ({ channel: "web" }),
}));

vi.mock("@/lib/agent/settings", () => ({
  loadAgentSettings: (...args: unknown[]) => loadAgentSettingsMock(...args),
  saveAgentSettings: vi.fn(async () => ({ defaultMode: "agent" })),
  toToolCategories: () => [],
}));

vi.mock("@/lib/ai/models.server", () => ({
  fetchUserModels: (...args: unknown[]) => fetchUserModelsMock(...args),
}));

describe("R-08 — Forfait autoritatif en base (rétrogradation, promotion, fail-closed)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.COMET_API_KEY = "comet-test-key";
    // JWT encore marqué « Max », base déjà rétrogradée à « free ».
    requireUserMock.mockResolvedValue({
      user: {
        email: "alice@example.com",
        id: "user-alice",
        tier: "Max",
        username: "alice",
      },
      userId: "user-alice",
    });
    getPersistedTierMock.mockResolvedValue({ ok: true, tier: "free" });
  });

  it("rétrogradation en base sans nouveau JWT : refuse immédiatement les quotas supérieurs sur pages, memory, deep-research et images", async () => {
    // 1. Pages : plafond Free (10 pages), pas Max (illimité)
    countPagesByOwnerMock.mockResolvedValueOnce(getTierPageLimit("free") ?? 10);
    const { POST: postPage } = await import("@/app/(chat)/api/pages/route");
    const pageRes = await postPage(
      new Request("http://localhost/api/pages", {
        body: JSON.stringify({ title: "Nouvelle page" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(pageRes).toBeDefined();
    if (!pageRes) throw new Error("pageRes manquant");
    expect(pageRes.status).toBe(429);
    const pageBody = await pageRes.json();
    expect(pageBody.code).toBe("quota_exceeded");
    expect(pageBody.details.limit).toBe(getTierPageLimit("free"));

    // 2. Memory : limite Free passée à createMemoryWithinLimit, pas Max
    const { POST: postMemory } = await import("@/app/(chat)/api/memory/route");
    const memRes = await postMemory(
      new Request("http://localhost/api/memory", {
        body: JSON.stringify({ content: "Souvenir test" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(memRes.status).toBe(400);
    expect(createMemoryWithinLimitMock).toHaveBeenCalledWith(
      expect.objectContaining({ limit: memoryLimitForTier("free") })
    );

    // 3. Deep Research : profondeur « deep » refusée immédiatement en Free
    const { POST: postDeep } = await import(
      "@/app/(chat)/api/deep-research/route"
    );
    const deepRes = await postDeep(
      new Request("http://localhost/api/deep-research", {
        body: JSON.stringify({
          depth: "deep",
          query: "Architecture des bases de données distribuées",
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(deepRes.status).toBe(403);
    expect((await deepRes.json()).code).toBe("access_denied");

    // 4. Images : quota journalier Free appliqué, pas Max
    const { POST: postImg } = await import(
      "@/app/(chat)/api/images/generations/route"
    );
    const imgRes = await postImg(
      new NextRequest("http://localhost/api/images/generations", {
        body: JSON.stringify({ prompt: "Un paysage calme" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(imgRes.status).toBe(429);
    expect(reserveDailyImageQuotaMock).toHaveBeenCalledWith(
      expect.objectContaining({ dailyLimit: 5 })
    );
  });

  it("R-08b : base injoignable -> refus 503 fail-closed sur agent/flags, agent/mode et agent/settings (aucun repli JWT)", async () => {
    getPersistedTierMock.mockResolvedValue({
      ok: false,
      reason: "unavailable",
    } as never);

    const { GET: getFlags } = await import(
      "@/app/(chat)/api/agent/flags/route"
    );
    const { GET: getMode, PATCH: patchMode } = await import(
      "@/app/(chat)/api/agent/mode/route"
    );
    const { GET: getSettings, PATCH: patchSettings } = await import(
      "@/app/(chat)/api/agent/settings/route"
    );

    const flagsRes = await getFlags();
    expect(flagsRes.status).toBe(503);

    const modeGetRes = await getMode();
    expect(modeGetRes.status).toBe(503);

    const modePatchRes = await patchMode(
      new Request("http://localhost/api/agent/mode", {
        body: JSON.stringify({ defaultMode: "agent" }),
        headers: { "content-type": "application/json" },
        method: "PATCH",
      })
    );
    expect(modePatchRes.status).toBe(503);

    const settingsGetRes = await getSettings();
    expect(settingsGetRes.status).toBe(503);

    const settingsPatchRes = await patchSettings(
      new Request("http://localhost/api/agent/settings", {
        body: JSON.stringify({ defaultMode: "agent" }),
        headers: { "content-type": "application/json" },
        method: "PATCH",
      })
    );
    expect(settingsPatchRes.status).toBe(503);
  });

  it("promotion en base sans reconnexion : reflétée immédiatement sur agent/flags, pages et memory", async () => {
    requireUserMock.mockResolvedValue({
      user: {
        email: "alice@example.com",
        id: "user-alice",
        tier: "Free",
        username: "alice",
      },
      userId: "user-alice",
    });
    getPersistedTierMock.mockResolvedValue({ ok: true, tier: "pro" } as never);

    const { GET: getFlags } = await import(
      "@/app/(chat)/api/agent/flags/route"
    );
    const flagsRes = await getFlags();
    expect(flagsRes.status).toBe(200);
    expect((await flagsRes.json()).tier).toBe("pro");

    const { GET: getPages } = await import("@/app/(chat)/api/pages/route");
    const pagesRes = await getPages(new Request("http://localhost/api/pages"));
    expect(pagesRes).toBeDefined();
    if (!pagesRes) throw new Error("pagesRes manquant");
    expect(pagesRes.status).toBe(200);
    expect((await pagesRes.json()).limit).toBe(getTierPageLimit("pro"));

    const { GET: getMemory } = await import("@/app/(chat)/api/memory/route");
    const memRes = await getMemory(new Request("http://localhost/api/memory"));
    expect(memRes.status).toBe(200);
    expect((await memRes.json()).limit).toBe(memoryLimitForTier("pro"));
  });
});
