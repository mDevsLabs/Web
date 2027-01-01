import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockRedisStore = new Map<string, string>();
const mockRedis = {
  del: vi.fn(async (key: string) => (mockRedisStore.delete(key) ? 1 : 0)),
  getDel: vi.fn(async (key: string) => {
    const val = mockRedisStore.get(key) ?? null;
    mockRedisStore.delete(key);
    return val;
  }),
  isReady: true,
  set: vi.fn(
    async (
      key: string,
      val: string,
      options?: { EX?: number; NX?: boolean }
    ) => {
      if (options?.NX && mockRedisStore.has(key)) {
        return null;
      }
      mockRedisStore.set(key, val);
      return "OK";
    }
  ),
  ttl: vi.fn(async () => 45),
};

const mockCookieJar = new Map<string, string>();
const mockGetUserTotpStatus = vi.fn();
const mockGetActiveUserPasskeyCredentials = vi.fn();
const mockListUserOAuthAccounts = vi.fn();
const mockLinkOAuthAccount = vi.fn();
const mockListConfiguredAuthOAuthProviders = vi.fn();
const mockGenerateVerificationCode = vi.fn(
  async (_email: string, _action: string) => "654321"
);
const mockVerifyVerificationCode = vi.fn();
const mockSendVerificationEmail = vi.fn(
  async (
    _email: string,
    _code: string,
    _action: string,
    _extraInfo?: unknown
  ) => true
);
const mockCompleteTotpLoginSession = vi.fn();
const mockSetMaiSessionToken = vi.fn(async (_token: string) => undefined);
const mockSetLastLoginMethodCookie = vi.fn(
  async (_method: string) => undefined
);
const mockFindOAuthAccount = vi.fn();
const mockTouchOAuthAccountLastUsed = vi.fn(async (_id: string) => undefined);
const mockFindUserPasskeyByCredentialId = vi.fn();
const mockRecordPasskeyUsage = vi.fn(async (_p: unknown) => undefined);
const mockConsumeAuthOAuthCallbackState = vi.fn();
const mockExchangeAuthOAuthCode = vi.fn();
const mockResolveAuthOAuthIdentity = vi.fn();
const mockGetAuthOAuthProviderSpec = vi.fn();
const mockApplyLastLoginMethodCookie = vi.fn();

const mockCheckAuthRateLimit = vi.fn(async (_p: unknown) => ({
  allowed: true as const,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    delete: (name: string) => mockCookieJar.delete(name),
    get: (name: string) => {
      const value = mockCookieJar.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set: (name: string, value: string) => mockCookieJar.set(name, value),
  }),
}));
vi.mock("@/lib/cache/redis-client", () => ({
  getRedisClient: async () => mockRedis,
}));
vi.mock("@/lib/auth/totp", () => ({
  getUserTotpStatus: (id: string) => mockGetUserTotpStatus(id),
}));
vi.mock("@/lib/auth/passkey/store", () => ({
  findUserPasskeyByCredentialId: (userId: string, credentialId: string) =>
    mockFindUserPasskeyByCredentialId(userId, credentialId),
  getActiveUserPasskeyCredentials: (id: string) =>
    mockGetActiveUserPasskeyCredentials(id),
  recordPasskeyUsage: (p: unknown) => mockRecordPasskeyUsage(p),
}));
vi.mock("@/lib/auth/oauth/config", () => ({
  getAuthOAuthProviderSpec: (p: string) => mockGetAuthOAuthProviderSpec(p),
  listConfiguredAuthOAuthProviders: () =>
    mockListConfiguredAuthOAuthProviders(),
}));
vi.mock("@/lib/auth/oauth/repository", () => ({
  findOAuthAccount: (provider: string, accountId: string) =>
    mockFindOAuthAccount(provider, accountId),
  linkOAuthAccount: (p: unknown) => mockLinkOAuthAccount(p),
  listUserOAuthAccounts: (id: string) => mockListUserOAuthAccounts(id),
  touchOAuthAccountLastUsed: (id: string) => mockTouchOAuthAccountLastUsed(id),
}));
vi.mock("@/lib/auth/oauth/exchange", () => ({
  exchangeAuthOAuthCode: (p: unknown) => mockExchangeAuthOAuthCode(p),
}));
vi.mock("@/lib/auth/oauth/identity", () => ({
  resolveAuthOAuthIdentity: (p: unknown) => mockResolveAuthOAuthIdentity(p),
}));
vi.mock("@/lib/auth/oauth/state", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/auth/oauth/state")>();
  return {
    ...actual,
    authCallbackUrl: () => "https://m-ai.fr/api/auth/oauth/github/callback",
    consumeAuthOAuthCallbackState: (p: unknown) =>
      mockConsumeAuthOAuthCallbackState(p),
  };
});
vi.mock("@/lib/auth/verification", () => ({
  generateVerificationCode: (email: string, action: string) =>
    mockGenerateVerificationCode(email, action),
  verifyVerificationCode: (email: string, code: string, action: string) =>
    mockVerifyVerificationCode(email, code, action),
}));
vi.mock("@/lib/site/email", () => ({
  maskEmail: (email: string) => {
    const [local, domain] = email.split("@");
    return `${local.slice(0, 2)}***@${domain}`;
  },
  sendVerificationEmail: (...args: [string, string, string, unknown?]) =>
    mockSendVerificationEmail(...args),
}));
vi.mock("@/lib/auth/server-auth", () => ({
  completeTotpLoginSession: (p: unknown) => mockCompleteTotpLoginSession(p),
}));
vi.mock("@/lib/auth/session", () => ({
  MAI_SESSION_MAX_AGE_SECONDS: 86_400,
  setMaiSessionToken: (token: string) => mockSetMaiSessionToken(token),
}));
vi.mock("@/lib/auth/oauth/last-method.server", () => ({
  applyLastLoginMethodCookie: (res: unknown, method: string) =>
    mockApplyLastLoginMethodCookie(res, method),
  setLastLoginMethodCookie: (method: string) =>
    mockSetLastLoginMethodCookie(method),
}));
vi.mock("@/lib/ratelimit", () => ({
  checkAuthRateLimit: (p: unknown) => mockCheckAuthRateLimit(p),
}));
vi.mock("@/lib/security/origine-confiance", () => ({
  refuserMutationCrossOrigin: () => null,
}));

import { GET as oauthCallbackGet } from "@/app/(auth)/api/auth/oauth/[provider]/callback/route";
import { POST as emailSendPost } from "@/app/(auth)/api/auth/verification/email/send/route";
import { POST as emailVerifyPost } from "@/app/(auth)/api/auth/verification/email/verify/route";
import { GET as methodsGet } from "@/app/(auth)/api/auth/verification/methods/route";
import { POST as passkeyOptionsPost } from "@/app/(auth)/api/auth/verification/passkey/options/route";
import {
  createLoginVerifyChallengeToken,
  createTotpChallengeToken,
  LOGIN_VERIFY_COOKIE,
  storePendingOAuthTotpLink,
  TOTP_CHALLENGE_COOKIE,
} from "@/lib/auth/otp-challenge";
import { MAI_SESSION_COOKIE } from "@/lib/constants";

describe("Vérification d'étape 2 — « Autres méthodes de connexion »", () => {
  const savedJwt = process.env.MAI_JWT_SECRET;
  const savedEnc = process.env.MCP_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.MAI_JWT_SECRET =
      "secret-jwt-verify-methods-test-32-chars-minimum!";
    process.env.MCP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    mockRedisStore.clear();
    mockCookieJar.clear();
    mockGetUserTotpStatus.mockReset().mockResolvedValue({
      backupCodesRemaining: 8,
      enrolled: true,
      recoveryCodesTotal: 10,
      vaultConfigured: true,
      verified: true,
      verifiedAt: "2026-01-01T00:00:00.000Z",
    });
    mockGetActiveUserPasskeyCredentials.mockReset().mockResolvedValue({
      credentials: [{ credentialId: "cred-1", id: "pk-1", transports: [] }],
      enabled: true,
    });
    mockListConfiguredAuthOAuthProviders
      .mockReset()
      .mockReturnValue(["google", "github"]);
    mockListUserOAuthAccounts.mockReset().mockResolvedValue([
      {
        createdAt: "2026-01-01T00:00:00.000Z",
        emailVerified: true,
        lastUsedAt: null,
        provider: "google",
        providerEmail: "alice@gmail.com",
        providerLabel: "Alice",
      },
      {
        createdAt: "2026-01-01T00:00:00.000Z",
        emailVerified: true,
        lastUsedAt: null,
        provider: "github",
        providerEmail: "alice@github.com",
        providerLabel: "alice-dev",
      },
    ]);
    mockLinkOAuthAccount.mockReset().mockResolvedValue({ ok: true });
    mockGenerateVerificationCode.mockClear();
    mockVerifyVerificationCode.mockReset().mockResolvedValue(true);
    mockSendVerificationEmail.mockClear();
    mockCompleteTotpLoginSession.mockReset().mockResolvedValue({
      success: true,
      tier: "Pro",
      token: "session-jwt-final",
    });
    mockSetMaiSessionToken.mockClear();
    mockSetLastLoginMethodCookie.mockClear();
    mockCheckAuthRateLimit.mockReset().mockResolvedValue({ allowed: true });
    mockFindOAuthAccount.mockReset().mockResolvedValue(null);
    mockTouchOAuthAccountLastUsed.mockClear();
    mockFindUserPasskeyByCredentialId.mockReset().mockResolvedValue(null);
    mockRecordPasskeyUsage.mockClear();
    mockApplyLastLoginMethodCookie.mockClear();
    mockGetAuthOAuthProviderSpec.mockReturnValue({
      authorizeUrl: "https://github.com/login/oauth/authorize",
      clientId: "cid",
      clientSecret: "csec",
      id: "github",
      scopes: ["read:user", "user:email"],
      tokenUrl: "https://github.com/login/oauth/access_token",
      usePkce: true,
    });
    mockExchangeAuthOAuthCode.mockResolvedValue({
      accessToken: "gh-token",
      rawPayload: {},
    });
    mockResolveAuthOAuthIdentity.mockResolvedValue({
      email: "alice@github.com",
      emailVerified: true,
      label: "alice-dev",
      providerAccountId: "gh-sub-1",
    });
    mockConsumeAuthOAuthCallbackState.mockResolvedValue({
      codeVerifier: "verifier",
      mode: "verify",
      ok: true,
      returnTo: "/settings",
      userId: "user-alice",
    });
  });

  afterEach(() => {
    if (savedJwt === undefined) delete process.env.MAI_JWT_SECRET;
    else process.env.MAI_JWT_SECRET = savedJwt;
    if (savedEnc === undefined) delete process.env.MCP_ENCRYPTION_KEY;
    else process.env.MCP_ENCRYPTION_KEY = savedEnc;
    vi.clearAllMocks();
  });

  it("refuse GET /api/auth/verification/methods sans challenge actif (401)", async () => {
    const res = await methodsGet();
    expect(res.status).toBe(401);
  });

  it("liste toutes les méthodes actives et exclut le fournisseur OAuth déjà utilisé au facteur 1", async () => {
    const token = await createTotpChallengeToken({
      email: "alice@exemple.fr",
      loginMethod: "google",
      userId: "user-alice",
    });
    if (!token) {
      throw new Error("Jeton de challenge TOTP manquant");
    }
    mockCookieJar.set(TOTP_CHALLENGE_COOKIE, token);

    const res = await methodsGet();
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.initialMethod).toBe("totp");
    expect(body.methods.emailOtp.available).toBe(true);
    expect("magicLink" in body.methods).toBe(false);
    expect(body.methods.totp.available).toBe(true);
    expect(body.methods.recoveryCode).toEqual({
      available: true,
      remainingCount: 8,
    });
    expect(body.methods.passkey).toEqual({
      available: true,
      count: 1,
    });
    // Google (facteur 1) est exclu ; seul GitHub reste proposé comme facteur 2.
    expect(body.methods.oauth.available).toBe(true);
    expect(body.methods.oauth.providers).toHaveLength(1);
    expect(body.methods.oauth.providers[0].id).toBe("github");
  });

  it("masque les clés d'accès quand le système est désactivé dans les paramètres", async () => {
    mockGetActiveUserPasskeyCredentials.mockResolvedValueOnce({
      credentials: [],
      enabled: false,
    });
    const token = await createLoginVerifyChallengeToken({
      email: "alice@exemple.fr",
      initialStep: "email_otp",
      loginMethod: "email",
      userId: "user-alice",
    });
    if (!token) {
      throw new Error("Jeton de vérification manquant");
    }
    mockCookieJar.set(LOGIN_VERIFY_COOKIE, token);

    const res = await methodsGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.methods.passkey).toEqual({ available: false, count: 0 });
  });

  it("autorise la bascule d'un challenge TOTP vers un code par e-mail avec cooldown 60s et liaison OAuth différée R-02b", async () => {
    const jti = "jti-pending-link-1";
    await storePendingOAuthTotpLink({
      jti,
      link: {
        emailVerified: true,
        provider: "github",
        providerAccountId: "gh-123",
        providerEmail: "alice@exemple.fr",
        providerLabel: "alice-dev",
      },
      userId: "user-alice",
    });
    const token = await createTotpChallengeToken({
      email: "alice@exemple.fr",
      hasPendingOAuthLink: true,
      jti,
      loginMethod: "github",
      returnTo: "/settings",
      userId: "user-alice",
    });
    if (!token) {
      throw new Error("Jeton TOTP manquant");
    }
    mockCookieJar.set(TOTP_CHALLENGE_COOKIE, token);

    // Envoi à la demande du code OTP par e-mail
    const sendRes = await emailSendPost(
      new Request("https://m-ai.fr/api/auth/verification/email/send", {
        method: "POST",
      })
    );
    expect(sendRes.status).toBe(200);
    expect(mockGenerateVerificationCode).toHaveBeenCalledWith(
      "alice@exemple.fr",
      "login"
    );
    expect(mockSendVerificationEmail).toHaveBeenCalledWith(
      "alice@exemple.fr",
      "654321",
      "login"
    );

    // Cooldown anti-spam immédiat (429)
    const spamRes = await emailSendPost(
      new Request("https://m-ai.fr/api/auth/verification/email/send", {
        method: "POST",
      })
    );
    expect(spamRes.status).toBe(429);

    // Validation du code e-mail → liaison OAuth R-02b + session finale
    const verifyRes = await emailVerifyPost(
      new Request("https://m-ai.fr/api/auth/verification/email/verify", {
        body: JSON.stringify({ code: "654321" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );
    expect(verifyRes.status).toBe(200);
    expect(mockLinkOAuthAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "github",
        providerAccountId: "gh-123",
        userId: "user-alice",
      })
    );
    expect(mockSetMaiSessionToken).toHaveBeenCalledWith("session-jwt-final");
    expect(mockCookieJar.has(TOTP_CHALLENGE_COOKIE)).toBe(false);
  });

  it("refuse les options passkey si les clés d'accès sont désactivées et les émet quand activées", async () => {
    const token = await createLoginVerifyChallengeToken({
      email: "alice@exemple.fr",
      initialStep: "email_otp",
      loginMethod: "email",
      userId: "user-alice",
    });
    if (!token) {
      throw new Error("Jeton de vérification manquant");
    }
    mockCookieJar.set(LOGIN_VERIFY_COOKIE, token);

    mockGetActiveUserPasskeyCredentials.mockResolvedValueOnce({
      credentials: [],
      enabled: false,
    });
    const disabledRes = await passkeyOptionsPost(
      new Request("https://m-ai.fr/api/auth/verification/passkey/options", {
        method: "POST",
      })
    );
    expect(disabledRes.status).toBe(400);

    const okRes = await passkeyOptionsPost(
      new Request("https://m-ai.fr/api/auth/verification/passkey/options", {
        method: "POST",
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.challengeId).toBeTruthy();
    expect(okJson.options.rpId).toBe("m-ai.fr");
    expect(okJson.options.userVerification).toBe("required");
    expect(okJson.options.allowCredentials).toEqual([
      { id: "cred-1", type: "public-key" },
    ]);
  });

  it("callback OAuth mode=verify : rejette un compte externe d'un autre utilisateur et connecte directement si lié au compte cible", async () => {
    // Compte externe appartenant à un autre utilisateur → refus sans session
    mockFindOAuthAccount.mockResolvedValueOnce({
      id: "oauth-other",
      provider: "github",
      providerAccountId: "gh-sub-1",
      userId: "user-bob",
    });
    const mismatchRes = await oauthCallbackGet(
      new NextRequest(
        "https://m-ai.fr/api/auth/oauth/github/callback?code=abc&state=xyz"
      ),
      { params: Promise.resolve({ provider: "github" }) }
    );
    expect(mismatchRes.status).toBe(307);
    const mismatchUrl = new URL(mismatchRes.headers.get("location") ?? "");
    expect(mismatchUrl.pathname).toBe("/login");
    expect(mismatchUrl.searchParams.get("oauthError")).toBe(
      "verify_account_mismatch"
    );
    expect(mismatchRes.cookies.get(MAI_SESSION_COOKIE)?.value).toBeFalsy();

    // Compte externe appartenant au compte en cours de vérification → session finale directe
    mockFindOAuthAccount.mockResolvedValueOnce({
      id: "oauth-alice",
      provider: "github",
      providerAccountId: "gh-sub-1",
      userId: "user-alice",
    });
    const okRes = await oauthCallbackGet(
      new NextRequest(
        "https://m-ai.fr/api/auth/oauth/github/callback?code=abc&state=xyz"
      ),
      { params: Promise.resolve({ provider: "github" }) }
    );
    expect(okRes.status).toBe(307);
    const okUrl = new URL(okRes.headers.get("location") ?? "");
    expect(okUrl.pathname).toBe("/settings");
    expect(okRes.cookies.get(MAI_SESSION_COOKIE)?.value).toBe(
      "session-jwt-final"
    );
  });
});
