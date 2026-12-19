import { afterEach, describe, expect, it, vi } from "vitest";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";

describe("S-01 — quota hebdomadaire vérifié en base (même avec un JWT valide non expiré à tokensUsed=0)", {
  timeout: 60_000,
}, () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("refuse (429) sur /api/chat un compte à quota épuisé en base même avec un JWT Free à tokensUsed=0", async () => {
    vi.resetModules();
    const freeLimit = getTierChatWeeklyLimit("free");
    const getLanguageModelMock = vi.fn();

    vi.doMock("botid/server", () => ({
      checkBotId: async () => ({ isBot: false }),
    }));
    vi.doMock("@/lib/auth/session", () => ({
      getMaiSessionToken: async () => "valid-jwt-token",
      getMaiUser: async () => ({
        avatarUrl: null,
        email: "free@example.com",
        id: "42",
        limit: freeLimit,
        resetAt: "2026-12-14T00:00:00.000Z",
        tier: "Free",
        // Le chemin rapide du JWT laisse tokensUsed à 0 !
        tokensUsed: 0,
        username: "freeuser",
      }),
    }));
    vi.doMock("@/lib/db/users", () => ({
      getPersistedTier: async () => ({ ok: true as const, tier: "free" }),
    }));
    vi.doMock("@/lib/db/queries/chats", () => ({
      getWeeklyAiTokenUsage: async () => freeLimit,
      recordTokenUsage: vi.fn(),
      reserveWeeklyTokenUsage: async () => ({
        allowed: false as const,
        used: freeLimit,
      }),
    }));
    vi.doMock("@/lib/ai/providers", () => ({
      getLanguageModel: getLanguageModelMock,
    }));
    vi.doMock("@/lib/ratelimit", () => ({
      RateLimitUnavailableError: class extends Error {},
      checkIpRateLimit: async () => {},
    }));

    const { POST } = await import("@/app/(chat)/api/chat/route");
    const res = await POST(
      new Request("https://mai.test/api/chat", {
        body: JSON.stringify({
          id: "conv-test-1234",
          message: {
            id: "msg-test-1234",
            parts: [{ text: "Bonjour", type: "text" }],
            role: "user",
          },
          selectedChatModel: "mai-2-mini",
          selectedVisibilityType: "private",
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );

    expect(res.status).toBe(429);
    const body = (await res.json()) as {
      code?: string;
      details?: { limit?: number; used?: number };
    };
    expect(body.code).toBe("quota_exceeded");
    expect(body.details?.used).toBe(freeLimit);
    expect(getLanguageModelMock).not.toHaveBeenCalled();
  });

  it("refuse fail-closed (503) sur /api/chat si weekly_usage en base est injoignable", async () => {
    vi.resetModules();
    const freeLimit = getTierChatWeeklyLimit("free");

    vi.doMock("botid/server", () => ({
      checkBotId: async () => ({ isBot: false }),
    }));
    vi.doMock("@/lib/auth/session", () => ({
      getMaiSessionToken: async () => "valid-jwt-token",
      getMaiUser: async () => ({
        avatarUrl: null,
        email: "free@example.com",
        id: "42",
        limit: freeLimit,
        tier: "Free",
        tokensUsed: 0,
        username: "freeuser",
      }),
    }));
    vi.doMock("@/lib/db/users", () => ({
      getPersistedTier: async () => ({ ok: true as const, tier: "free" }),
    }));
    vi.doMock("@/lib/db/queries/chats", () => ({
      getWeeklyAiTokenUsage: async () => null,
      recordTokenUsage: vi.fn(),
      reserveWeeklyTokenUsage: async () => ({ allowed: null }),
    }));

    const { POST } = await import("@/app/(chat)/api/chat/route");
    const res = await POST(
      new Request("https://mai.test/api/chat", {
        body: JSON.stringify({
          id: "conv-test-1234",
          message: {
            id: "msg-test-1234",
            parts: [{ text: "Bonjour", type: "text" }],
            role: "user",
          },
          selectedChatModel: "mai-2-mini",
          selectedVisibilityType: "private",
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );

    expect(res.status).toBe(503);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("service_unavailable");
  });

  it("fetchUsageBundle retourne la consommation hebdomadaire réelle issue de weekly_usage", async () => {
    vi.resetModules();
    const freeLimit = getTierChatWeeklyLimit("free");

    vi.doMock("@/lib/db/queries/chats", () => ({
      getWeeklyAiTokenUsage: async () => 123_456,
    }));
    vi.doMock("@/lib/db/queries/storage", () => ({
      getUserCloudStorage: async () => null,
    }));
    vi.doMock("@/lib/db/queries/generations", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/lib/db/queries/generations")>();
      return {
        ...actual,
        countTodayImageGenerations: async () => 0,
        getWeeklySpeechUsage: async () => ({
          requestsCount: 0,
          tokensUsed: 0,
        }),
      };
    });

    const { fetchUsageBundle } = await import("@/lib/account/usage");
    const bundle = await fetchUsageBundle({
      fallbackUser: {
        email: "user@example.com",
        id: "42",
        limit: freeLimit,
        tier: "Free",
        tokensUsed: 0,
        username: "user",
      },
      sessionToken: "tok",
    });

    expect(bundle.aiUsage.tokensUsed).toBe(123_456);
  });
});

describe("S-02 — /api/memory/summary valide le catalogue, le forfait, le quota et enregistre l'usage", {
  timeout: 60_000,
}, () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  function mockMemorySummaryDeps(options: {
    tier?: string;
    weeklyUsage?: number | null;
    catalog?: Array<{
      id: string;
      name: string;
      description: string;
      fournisseur?: string;
      isFree?: boolean;
    }>;
  }) {
    const tier = options.tier ?? "free";
    const generateTextMock = vi.fn().mockResolvedValue({
      text: "Résumé synthétique.",
      usage: { inputTokens: 120, outputTokens: 80, totalTokens: 200 },
    });
    const recordTokenUsageMock = vi.fn().mockResolvedValue(undefined);
    const getLanguageModelMock = vi.fn().mockReturnValue({ model: "mock" });

    vi.doMock("ai", () => ({
      generateText: generateTextMock,
    }));
    vi.doMock("@/lib/api/rate-limit", () => ({
      enforceApiRateLimit: async () => null,
    }));
    vi.doMock("@/lib/auth/session", () => ({
      getMaiSessionToken: async () => "valid-jwt",
      getMaiUser: async () => ({
        avatarUrl: null,
        email: "free@example.com",
        id: "42",
        limit: getTierChatWeeklyLimit(tier),
        tier,
        tokensUsed: 0,
        username: "freeuser",
      }),
    }));
    vi.doMock("@/lib/auth/require-user", () => ({
      requireUser: async () => ({
        user: {
          avatarUrl: null,
          email: "free@example.com",
          id: "42",
          limit: getTierChatWeeklyLimit(tier),
          tier,
          tokensUsed: 0,
          username: "freeuser",
        },
        userId: "42",
      }),
    }));
    vi.doMock("@/lib/db/users", () => ({
      getPersistedTier: async () => ({ ok: true as const, tier }),
    }));
    vi.doMock("@/lib/ai/models.server", () => ({
      fetchUserModels: async () =>
        options.catalog ?? [
          {
            description: "Free sovereign",
            fournisseur: "openrouter",
            id: "mai-2-mini",
            isFree: true,
            name: "mAI-2 Mini",
          },
          {
            description: "Paid model",
            fournisseur: "openrouter",
            id: "anthropic/claude-opus-4.5",
            isFree: false,
            name: "Claude Opus",
          },
        ],
    }));
    vi.doMock("@/lib/ai/providers", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/lib/ai/providers")>();
      return {
        ...actual,
        getLanguageModel: getLanguageModelMock,
      };
    });
    vi.doMock("@/lib/db/queries", () => ({
      getAgentMemories: async () => [],
      getGlobalMemories: async () => [
        { content: "Aime TypeScript", createdAt: new Date() },
      ],
      getProjectMemories: async () => [],
      getUserMemoriesWithScope: async () => [],
      getWeeklyAiTokenUsage: async () => options.weeklyUsage ?? 0,
      recordTokenUsage: recordTokenUsageMock,
    }));
    vi.doMock("@/lib/db/queries/chats", () => ({
      getWeeklyAiTokenUsage: async () => options.weeklyUsage ?? 0,
      recordTokenUsage: recordTokenUsageMock,
      releaseWeeklyTokenUsage: async () => {},
      reserveWeeklyTokenUsage: async ({
        limit,
        reserveTokens,
      }: {
        limit: number;
        reserveTokens: number;
      }) => {
        const used = options.weeklyUsage ?? 0;
        if (used + reserveTokens > limit) {
          return { allowed: false as const, used };
        }
        return {
          allowed: true as const,
          reservedTokens: reserveTokens,
          used: used + reserveTokens,
        };
      },
    }));

    return { generateTextMock, getLanguageModelMock, recordTokenUsageMock };
  }

  it("refuse (403 model_access_denied) un compte Free envoyant un modelId payant ou hors catalogue", async () => {
    vi.resetModules();
    const { generateTextMock, getLanguageModelMock } = mockMemorySummaryDeps({
      tier: "free",
    });
    const { POST } = await import("@/app/(chat)/api/memory/summary/route");

    // 1. Modèle payant du catalogue
    const resPaid = await POST(
      new Request("https://mai.test/api/memory/summary", {
        body: JSON.stringify({ modelId: "anthropic/claude-opus-4.5" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(resPaid.status).toBe(403);
    expect(((await resPaid.json()) as { code?: string }).code).toBe(
      "model_access_denied"
    );

    // 2. Modèle hors catalogue arbitraire
    const resUnknown = await POST(
      new Request("https://mai.test/api/memory/summary", {
        body: JSON.stringify({ modelId: "evil/unlisted-expensive-model" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(resUnknown.status).toBe(403);
    expect(((await resUnknown.json()) as { code?: string }).code).toBe(
      "model_access_denied"
    );

    expect(getLanguageModelMock).not.toHaveBeenCalled();
    expect(generateTextMock).not.toHaveBeenCalled();
  });

  it("refuse (429) un compte à quota épuisé en base sur /api/memory/summary", async () => {
    vi.resetModules();
    const freeLimit = getTierChatWeeklyLimit("free");
    const { generateTextMock } = mockMemorySummaryDeps({
      tier: "free",
      weeklyUsage: freeLimit,
    });
    const { POST } = await import("@/app/(chat)/api/memory/summary/route");

    const res = await POST(
      new Request("https://mai.test/api/memory/summary", {
        body: JSON.stringify({ modelId: "mai-2-mini" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(res.status).toBe(429);
    expect(generateTextMock).not.toHaveBeenCalled();
  });

  it("autorise un modèle gratuit du catalogue et comptabilise les tokens dans recordTokenUsage", async () => {
    vi.resetModules();
    const { generateTextMock, recordTokenUsageMock } = mockMemorySummaryDeps({
      tier: "free",
      weeklyUsage: 100,
    });
    const { POST } = await import("@/app/(chat)/api/memory/summary/route");

    const res = await POST(
      new Request("https://mai.test/api/memory/summary", {
        body: JSON.stringify({ modelId: "mai-2-mini" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(res.status).toBe(200);
    expect(generateTextMock).toHaveBeenCalledTimes(1);
    expect(recordTokenUsageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        inputTokens: 120,
        model: "mai-2-mini",
        outputTokens: 80,
        totalTokens: 200,
        userId: "42",
      })
    );
  });
});

describe("S-03 — /api/mai-search et /api/mai-search/summary exigent une session vérifiée et web_search rate-limit", {
  timeout: 60_000,
}, () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("un cookie forgé non signé sur /api/mai-search/summary retourne 401 avec 0 appel LLM", async () => {
    vi.resetModules();
    // Annuler les doMock des describe précédents pour exercer les vrais
    // modules `requireUser`, `getMaiUser` et `resolveMaiSession`.
    vi.doUnmock("@/lib/auth/require-user");
    vi.doUnmock("@/lib/auth/session");
    vi.doUnmock("@/lib/api/rate-limit");
    vi.doUnmock("@/lib/db/users");
    vi.doUnmock("@/lib/db/queries");
    vi.doUnmock("@/lib/db/queries/chats");
    vi.doUnmock("@/lib/ai/models.server");
    vi.doUnmock("@/lib/ai/providers");

    process.env.MAI_JWT_SECRET = "local-secret-for-tests-at-least-32-bytes";

    const forgedExp = Math.floor(Date.now() / 1000) + 3600;
    const forgedCookie = [
      Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
        "base64url"
      ),
      Buffer.from(
        JSON.stringify({ exp: forgedExp, id: "99", tier: "Max" })
      ).toString("base64url"),
      "signature-invalide",
    ].join(".");

    vi.doMock("next/headers", () => ({
      cookies: vi.fn(async () => ({
        get: (name: string) =>
          name === "mai_session_token" ? { value: forgedCookie } : undefined,
      })),
    }));
    vi.doMock("@/lib/auth/account-state", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/lib/auth/account-state")>();
      return { ...actual, evaluateSessionAuthority: async () => "ok" };
    });

    const getLanguageModelMock = vi.fn();
    const streamTextMock = vi.fn();
    vi.doMock("@/lib/ai/providers", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/lib/ai/providers")>();
      return { ...actual, getLanguageModel: getLanguageModelMock };
    });
    vi.doMock("ai", async (importOriginal) => {
      const actual = await importOriginal<typeof import("ai")>();
      return { ...actual, streamText: streamTextMock };
    });

    const { POST } = await import("@/app/(chat)/api/mai-search/summary/route");
    const res = await POST(
      new Request("https://mai.test/api/mai-search/summary", {
        body: JSON.stringify({
          query: "test attaque",
          searchResults: [{ title: "A", url: "https://a.test" }],
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );

    expect(res.status).toBe(401);
    expect(getLanguageModelMock).not.toHaveBeenCalled();
    expect(streamTextMock).not.toHaveBeenCalled();
  });

  it("POST /api/mai-search sans session valide retourne 401 avec 0 appel You.com", async () => {
    vi.resetModules();
    const executeMaiSearchMock = vi.fn();
    vi.doMock("@/lib/auth/require-user", () => ({
      requireUser: async () => null,
    }));
    vi.doMock("@/lib/search/you-client", () => ({
      executeMaiSearch: executeMaiSearchMock,
    }));

    const { POST } = await import("@/app/(chat)/api/mai-search/route");
    const res = await POST(
      new Request("https://mai.test/api/mai-search", {
        body: JSON.stringify({ query: "actualités" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );

    expect(res.status).toBe(401);
    expect(executeMaiSearchMock).not.toHaveBeenCalled();
  });

  it("dépassement du seau web_search -> 429 sur /api/mai-search et /api/mai-search/summary sans appel coût", async () => {
    vi.resetModules();
    const executeMaiSearchMock = vi.fn();
    const getLanguageModelMock = vi.fn();
    const seenActions: string[] = [];

    vi.doMock("@/lib/auth/require-user", () => ({
      requireUser: async () => ({
        user: {
          avatarUrl: null,
          email: "u@example.com",
          id: "42",
          limit: getTierChatWeeklyLimit("free"),
          tier: "Free",
          tokensUsed: 0,
          username: "user",
        },
        userId: "42",
      }),
    }));
    vi.doMock("@/lib/auth/session", () => ({
      getMaiSessionToken: async () => "valid-jwt",
    }));
    vi.doMock("@/lib/api/rate-limit", () => ({
      enforceApiRateLimit: async (params: { action: string }) => {
        seenActions.push(params.action);
        return Response.json(
          { code: "rate_limit_exceeded", message: "Trop de requêtes." },
          { status: 429 }
        );
      },
    }));
    vi.doMock("@/lib/search/you-client", () => ({
      executeMaiSearch: executeMaiSearchMock,
    }));
    vi.doMock("@/lib/ai/providers", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/lib/ai/providers")>();
      return { ...actual, getLanguageModel: getLanguageModelMock };
    });

    const { POST: postSearch } = await import(
      "@/app/(chat)/api/mai-search/route"
    );
    const { POST: postSummary } = await import(
      "@/app/(chat)/api/mai-search/summary/route"
    );

    const resSearch = await postSearch(
      new Request("https://mai.test/api/mai-search", {
        body: JSON.stringify({ query: "test rate limit" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(resSearch.status).toBe(429);

    const resSummary = await postSummary(
      new Request("https://mai.test/api/mai-search/summary", {
        body: JSON.stringify({
          query: "test rate limit",
          searchResults: [{ title: "A", url: "https://a.test" }],
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(resSummary.status).toBe(429);

    expect(seenActions).toEqual(["web_search", "web_search"]);
    expect(executeMaiSearchMock).not.toHaveBeenCalled();
    expect(getLanguageModelMock).not.toHaveBeenCalled();
  });
});
