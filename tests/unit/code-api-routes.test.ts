import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireUser,
  mockLoginUser,
  mockVerifyLoginUser,
  mockVerifyTotpChallengeToken,
  mockVerifyUserTotpOrBackupCode,
  mockCompleteTotpLoginSession,
  mockRegisterUser,
  mockVerifyRegisterUser,
  mockResendVerificationCodeUser,
  mockFetchUsageBundle,
  mockFetchUserModels,
  mockFetchModelsForUser,
  mockEnforceWeeklyTokenQuota,
  mockEnforceChatRateLimit,
  mockReserveWeeklyTokenQuota,
  mockResolveEffectiveUserTier,
  mockRecordTokenUsage,
  mockCheckAuthRateLimit,
  mockFetchWithTimeout,
} = vi.hoisted(() => ({
  mockCheckAuthRateLimit: vi.fn(),
  mockCompleteTotpLoginSession: vi.fn(),
  mockEnforceChatRateLimit: vi.fn(),
  mockEnforceWeeklyTokenQuota: vi.fn(),
  mockFetchModelsForUser: vi.fn(),
  mockFetchUsageBundle: vi.fn(),
  mockFetchUserModels: vi.fn(),
  mockFetchWithTimeout: vi.fn(),
  mockLoginUser: vi.fn(),
  mockRecordTokenUsage: vi.fn(),
  mockRegisterUser: vi.fn(),
  mockRequireUser: vi.fn(),
  mockResendVerificationCodeUser: vi.fn(),
  mockReserveWeeklyTokenQuota: vi.fn(),
  mockResolveEffectiveUserTier: vi.fn(),
  mockVerifyLoginUser: vi.fn(),
  mockVerifyRegisterUser: vi.fn(),
  mockVerifyTotpChallengeToken: vi.fn(),
  mockVerifyUserTotpOrBackupCode: vi.fn(),
}));

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: mockRequireUser,
}));

vi.mock("@/lib/auth/server-auth", () => ({
  completeTotpLoginSession: mockCompleteTotpLoginSession,
  loginUser: mockLoginUser,
  registerUser: mockRegisterUser,
  resendVerificationCodeUser: mockResendVerificationCodeUser,
  verifyLoginUser: mockVerifyLoginUser,
  verifyRegisterUser: mockVerifyRegisterUser,
}));

vi.mock("@/lib/auth/otp-challenge", () => ({
  verifyTotpChallengeToken: mockVerifyTotpChallengeToken,
}));

vi.mock("@/lib/auth/totp", () => ({
  verifyUserTotpOrBackupCode: mockVerifyUserTotpOrBackupCode,
}));

vi.mock("@/lib/ratelimit", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/ratelimit")>("@/lib/ratelimit");
  return {
    ...actual,
    checkAuthRateLimit: mockCheckAuthRateLimit,
  };
});

vi.mock("@/lib/account/usage", () => ({
  fetchUsageBundle: mockFetchUsageBundle,
}));

vi.mock("@/lib/ai/models.server", () => ({
  fetchModelsForUser: mockFetchModelsForUser,
  fetchUserModels: mockFetchUserModels,
}));

vi.mock("@/lib/chat/auth", () => ({
  enforceChatRateLimit: mockEnforceChatRateLimit,
  enforceWeeklyTokenQuota: mockEnforceWeeklyTokenQuota,
  reserveWeeklyTokenQuota: mockReserveWeeklyTokenQuota,
  resolveEffectiveUserTier: mockResolveEffectiveUserTier,
}));

vi.mock("@/lib/db/queries/chats", () => ({
  recordTokenUsage: mockRecordTokenUsage,
}));

vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: vi.fn().mockResolvedValue(undefined),
  getRawClient: vi.fn().mockReturnValue(null),
}));

vi.mock("@/lib/auth/session", () => ({
  invalidateMaiUserCache: vi.fn(),
  markMaiSessionRevoked: vi.fn(),
}));

vi.mock("@/lib/auth/session-revocation", () => ({
  hashSessionToken: vi.fn().mockReturnValue("a".repeat(64)),
  revokeJtiInRedis: vi.fn().mockResolvedValue(true),
  revokeTokenInRedis: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/ai/providers", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/ai/providers")>(
      "@/lib/ai/providers"
    );
  return {
    ...actual,
    fetchWithModelCallTimeout: mockFetchWithTimeout,
    resolveOpenRouterApiKey: vi.fn().mockReturnValue("sk-or-test-key"),
  };
});

import { POST as loginPost } from "@/app/api/code/auth/login/route";
import { POST as logoutPost } from "@/app/api/code/auth/logout/route";
import { POST as resendPost } from "@/app/api/code/auth/resend-code/route";
import { POST as verifyLoginPost } from "@/app/api/code/auth/verify-login/route";
import { POST as verifyTotpPost } from "@/app/api/code/auth/verify-totp/route";
import { GET as usageGet } from "@/app/api/code/usage/route";
import { POST as chatCompletionsPost } from "@/app/api/code/v1/chat/completions/route";
import { GET as modelsGet } from "@/app/api/code/v1/models/route";
import { errorResponse } from "@/lib/api/error-response";
import { extractBearerToken } from "@/lib/code/auth-bearer";
import {
  extractOpenAiUsage,
  extractOpenAiUsageFromSseText,
} from "@/lib/code/chat-proxy";

const FREE_USER = {
  avatarUrl: null,
  email: "dev@mai.test",
  id: "42",
  limit: 20_000_000,
  resetAt: "2026-12-14T00:00:00.000Z",
  tier: "Free",
  tokensUsed: 1200,
  username: "devuser",
  weekStart: "2026-12-07",
};

const CATALOG = [
  {
    description: "mAI 2",
    id: "mai-2",
    isFree: true,
    maxContext: 1_000_000,
    maxOutput: 128_000,
    name: "mAI-2",
    provider: "mdevslabs",
  },
  {
    description: "mAI 2.5 Opal",
    id: "mai-2.5-opal",
    isFree: false,
    maxContext: 1_000_000,
    maxOutput: 128_000,
    name: "mAI-2.5-Opal",
    provider: "mdevslabs",
  },
];

describe("extracteurs purs /api/code", () => {
  it("lit uniquement le header Authorization Bearer et ignore la query string", () => {
    const reqNoHeader = new Request(
      "https://mai.test/api/code/usage?token=abc"
    );
    expect(extractBearerToken(reqNoHeader)).toBeNull();

    const reqBearer = new Request("https://mai.test/api/code/usage", {
      headers: { Authorization: "Bearer jwt.payload.sig" },
    });
    expect(extractBearerToken(reqBearer)).toBe("jwt.payload.sig");
  });

  it("extrait les tokens input/output/reasoning depuis un flux SSE", () => {
    const sse = [
      'data: {"choices":[{"index":0,"delta":{"content":"Bonjour"}}]}',
      "",
      'data: {"choices":[],"usage":{"prompt_tokens":150,"completion_tokens":45,"total_tokens":195,"completion_tokens_details":{"reasoning_tokens":12}}}',
      "",
      "data: [DONE]",
    ].join("\n");
    expect(extractOpenAiUsageFromSseText(sse)).toEqual({
      inputTokens: 150,
      outputTokens: 45,
      reasoningTokens: 12,
      totalTokens: 195,
    });
    expect(
      extractOpenAiUsage({
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      })
    ).toEqual({
      inputTokens: 10,
      outputTokens: 5,
      reasoningTokens: 0,
      totalTokens: 15,
    });
  });
});

describe("routes /api/code/* (auth Neon, usage, models, chat/completions)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckAuthRateLimit.mockResolvedValue({ allowed: true });
    mockEnforceChatRateLimit.mockResolvedValue(undefined);
    mockEnforceWeeklyTokenQuota.mockResolvedValue(null);
    mockReserveWeeklyTokenQuota.mockResolvedValue({
      release: vi.fn().mockResolvedValue(undefined),
      reserved: 1,
      response: null,
    });
    mockResolveEffectiveUserTier.mockResolvedValue({
      ok: true,
      tier: "free",
    });
    mockRecordTokenUsage.mockResolvedValue(undefined);
    mockFetchUserModels.mockResolvedValue(CATALOG);
    mockFetchModelsForUser.mockResolvedValue([CATALOG[0]]);
  });

  it("refuse les routes protégées sans Bearer JWT ou avec session expirée (401)", async () => {
    const resNoHeader = await usageGet(
      new Request("https://mai.test/api/code/usage")
    );
    expect(resNoHeader.status).toBe(401);

    mockRequireUser.mockResolvedValueOnce(null);
    const resExpired = await modelsGet(
      new Request("https://mai.test/api/code/v1/models", {
        headers: { Authorization: "Bearer expired.jwt.token" },
      })
    );
    expect(resExpired.status).toBe(401);
  });

  it("exécute le flux login -> OTP -> JWT, TOTP et resend-code", async () => {
    mockLoginUser.mockResolvedValueOnce({
      challengeToken: "otp-chal-1",
      email: "dev@mai.test",
      status: "verification_required",
      success: true,
    });

    const loginRes = await loginPost(
      new Request("https://mai.test/api/code/auth/login", {
        body: JSON.stringify({
          identifier: "dev@mai.test",
          password: "secret",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );
    expect(loginRes.status).toBe(200);
    const loginJson = await loginRes.json();
    expect(loginJson).toEqual({
      challengeToken: "otp-chal-1",
      email: "dev@mai.test",
      ok: true,
      status: "verification_required",
    });

    mockResendVerificationCodeUser.mockResolvedValueOnce({ success: true });
    const resendRes = await resendPost(
      new Request("https://mai.test/api/code/auth/resend-code", {
        body: JSON.stringify({
          action: "login",
          challengeToken: "otp-chal-1",
          email: "dev@mai.test",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );
    expect(resendRes.status).toBe(200);

    mockVerifyLoginUser.mockResolvedValueOnce({
      success: true,
      tier: "Plus",
      token: "signed.jwt.token",
    });
    const verifyRes = await verifyLoginPost(
      new Request("https://mai.test/api/code/auth/verify-login", {
        body: JSON.stringify({ code: "123456", email: "dev@mai.test" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );
    expect(verifyRes.status).toBe(200);
    expect(await verifyRes.json()).toEqual({
      ok: true,
      status: "authenticated",
      tier: "Plus",
      token: "signed.jwt.token",
    });

    mockVerifyTotpChallengeToken.mockResolvedValueOnce({
      email: "dev@mai.test",
      userId: "42",
    });
    mockVerifyUserTotpOrBackupCode.mockResolvedValueOnce({
      method: "totp",
      valid: true,
    });
    mockCompleteTotpLoginSession.mockResolvedValueOnce({
      success: true,
      tier: "Pro",
      token: "totp.jwt.token",
    });
    const totpRes = await verifyTotpPost(
      new Request("https://mai.test/api/code/auth/verify-totp", {
        body: JSON.stringify({
          code: "654321",
          totpChallengeToken: "totp-challenge-token-1234",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );
    expect(totpRes.status).toBe(200);
    expect(await totpRes.json()).toEqual({
      ok: true,
      status: "authenticated",
      tier: "Pro",
      token: "totp.jwt.token",
    });
  });

  it("retourne le quota Neon via GET /api/code/usage et révoque sur logout", async () => {
    mockRequireUser.mockResolvedValue({ user: FREE_USER, userId: "42" });
    mockFetchUsageBundle.mockResolvedValueOnce({
      aiUsage: {
        limit: 20_000_000,
        resetAt: "2026-12-14T00:00:00.000Z",
        tier: "Free",
        tokensUsed: 450_000,
      },
      cloudUsage: {
        bytesLimit: 1024 * 1024 * 1024,
        bytesUsed: 12_500_000,
        filesCount: 3,
        overLimit: false,
        percentUsed: 1,
      },
      imagesUsage: {
        dailyLimit: 5,
        plan: "Free",
        usedToday: 2,
      },
      speechUsage: {
        limit: 100_000,
        resetAt: "2026-12-14T00:00:00.000Z",
        tokensUsed: 1500,
      },
      user: FREE_USER,
      warnings: [],
    });

    const usageRes = await usageGet(
      new Request("https://mai.test/api/code/usage", {
        headers: { Authorization: "Bearer valid.jwt.token" },
      })
    );
    expect(usageRes.status).toBe(200);
    expect(await usageRes.json()).toMatchObject({
      ai: {
        limit: 20_000_000,
        percent: 2,
        tokensUsed: 450_000,
      },
      email: "dev@mai.test",
      images: {
        dailyLimit: 5,
        percent: 40,
        usedToday: 2,
      },
      limit: 20_000_000,
      ok: true,
      speech: {
        limit: 100_000,
        percent: 2,
        tokensUsed: 1500,
      },
      storage: {
        bytesLimit: 1024 * 1024 * 1024,
        bytesUsed: 12_500_000,
        filesCount: 3,
        overLimit: false,
        percent: 1,
      },
      tier: "Free",
      tokensUsed: 450_000,
      usageUrl: "https://mai.test/settings",
    });

    const logoutRes = await logoutPost(
      new Request("https://mai.test/api/code/auth/logout", {
        headers: { Authorization: "Bearer valid.jwt.token" },
        method: "POST",
      })
    );
    expect(logoutRes.status).toBe(200);
  });

  it("filtre /v1/models par forfait et bloque un modèle payant en Free (403)", async () => {
    mockRequireUser.mockResolvedValue({ user: FREE_USER, userId: "42" });

    const modelsRes = await modelsGet(
      new Request("https://mai.test/api/code/v1/models", {
        headers: { Authorization: "Bearer valid.jwt.token" },
      })
    );
    expect(modelsRes.status).toBe(200);
    const modelsJson = await modelsRes.json();
    expect(modelsJson.data.map((m: { id: string }) => m.id)).toEqual(["mai-2"]);

    const forbiddenRes = await chatCompletionsPost(
      new Request("https://mai.test/api/code/v1/chat/completions", {
        body: JSON.stringify({
          messages: [{ content: "Salut", role: "user" }],
          model: "mai-2.5-opal",
        }),
        headers: {
          Authorization: "Bearer valid.jwt.token",
          "Content-Type": "application/json",
        },
        method: "POST",
      })
    );
    expect(forbiddenRes.status).toBe(403);
    const forbiddenJson = await forbiddenRes.json();
    expect(forbiddenJson.error.code).toBe("model_access_denied");
    expect(mockFetchWithTimeout).not.toHaveBeenCalled();
  });

  it("bloque sur quota épuisé (429) et comptabilise une seule fois le streaming SSE", async () => {
    mockRequireUser.mockResolvedValue({ user: FREE_USER, userId: "42" });
    mockReserveWeeklyTokenQuota.mockResolvedValueOnce({
      release: vi.fn().mockResolvedValue(undefined),
      reserved: 0,
      response: errorResponse("quota_exceeded", {
        message: "Votre limite hebdomadaire est atteinte.",
      }),
    });

    const quotaRes = await chatCompletionsPost(
      new Request("https://mai.test/api/code/v1/chat/completions", {
        body: JSON.stringify({
          messages: [{ content: "Test", role: "user" }],
          model: "mai-2",
        }),
        headers: {
          Authorization: "Bearer valid.jwt.token",
          "Content-Type": "application/json",
        },
        method: "POST",
      })
    );
    expect(quotaRes.status).toBe(429);
    expect(mockFetchWithTimeout).not.toHaveBeenCalled();

    // Flux SSE valide -> comptage unique via recordTokenUsage
    const ssePayload = [
      'data: {"choices":[{"index":0,"delta":{"content":"OK"}}]}',
      "",
      'data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":20,"total_tokens":120}}',
      "",
      "data: [DONE]\n",
    ].join("\n");
    mockFetchWithTimeout.mockResolvedValueOnce(
      new Response(ssePayload, {
        headers: { "Content-Type": "text/event-stream" },
        status: 200,
      })
    );

    const streamRes = await chatCompletionsPost(
      new Request("https://mai.test/api/code/v1/chat/completions", {
        body: JSON.stringify({
          api_key: "sk-evil-override",
          messages: [{ content: "Écris un test", role: "user" }],
          model: "mai-2",
          stream: true,
        }),
        headers: {
          Authorization: "Bearer valid.jwt.token",
          "Content-Type": "application/json",
        },
        method: "POST",
      })
    );
    expect(streamRes.status).toBe(200);
    const bodyText = await streamRes.text();
    expect(bodyText).toContain("OK");
    expect(mockRecordTokenUsage).toHaveBeenCalledTimes(1);
    expect(mockRecordTokenUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        inputTokens: 100,
        model: "mai-2",
        outputTokens: 20,
        totalTokens: 120,
        userId: "42",
      })
    );
  });
});
