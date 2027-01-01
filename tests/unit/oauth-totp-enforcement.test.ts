import { readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const ROOT = path.resolve(import.meta.dirname, "..", "..");

const mockRedisStore = new Map<string, string>();
const mockRedis = {
  del: vi.fn(async (key: string) => (mockRedisStore.delete(key) ? 1 : 0)),
  getDel: vi.fn(async (key: string) => {
    const val = mockRedisStore.get(key) ?? null;
    mockRedisStore.delete(key);
    return val;
  }),
  isReady: true,
  set: vi.fn(async (key: string, val: string) => {
    mockRedisStore.set(key, val);
    return "OK";
  }),
};

const mockIsUserTotpEnabled = vi.fn();
const mockVerifyUserTotpOrBackupCode = vi.fn();
const mockFindOAuthAccount = vi.fn();
const mockLinkOAuthAccount = vi.fn();
const mockTouchOAuthAccountLastUsed = vi.fn(async (_id: string) => undefined);
const mockHasLocalPassword = vi.fn();
const mockRequireSensitiveUser = vi.fn();
const mockVerifyUserPasswordById = vi.fn();
const mockCompleteTotpLoginSession = vi.fn();
const mockSetMaiSessionToken = vi.fn(async (_t: string) => undefined);
const mockSetLastLoginMethodCookie = vi.fn(async (_m: string) => undefined);
const mockCookieValues = new Map<string, string>();
const mockCheckAuthRateLimit = vi.fn(async (_p: unknown) => ({
  allowed: true,
  retryAfterSeconds: 0,
}));
const mockEnforceApiRateLimit = vi.fn(async (_p: unknown) => null);
const mockConsumeAuthOAuthCallbackState = vi.fn();
const mockExchangeAuthOAuthCode = vi.fn();
const mockResolveAuthOAuthIdentity = vi.fn();
const mockGetAuthOAuthProviderSpec = vi.fn();

const userRow = {
  avatar_url: null,
  email: "alice@exemple.fr",
  id: "user-alice",
  is_blocked: false,
  phone: null,
  tier: "Pro",
  token_version: 1,
  username: "alice",
};

vi.mock("next/headers", () => ({
  cookies: async () => ({
    delete: (name: string) => mockCookieValues.delete(name),
    get: (name: string) => {
      const value = mockCookieValues.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set: (name: string, value: string) => mockCookieValues.set(name, value),
  }),
}));
vi.mock("@/lib/cache/redis-client", () => ({
  getRedisClient: async () => mockRedis,
}));
vi.mock("@/lib/auth/totp", () => ({
  isUserTotpEnabled: (id: string) => mockIsUserTotpEnabled(id),
  verifyUserTotpOrBackupCode: (p: unknown) => mockVerifyUserTotpOrBackupCode(p),
}));
vi.mock("@/lib/auth/oauth/repository", () => ({
  extractPgErrorInfo: () => ({}),
  findOAuthAccount: (p: string, id: string) => mockFindOAuthAccount(p, id),
  hasLocalPassword: (id: string) => mockHasLocalPassword(id),
  linkOAuthAccount: (p: unknown) => mockLinkOAuthAccount(p),
  touchOAuthAccountLastUsed: (id: string) => mockTouchOAuthAccountLastUsed(id),
}));
vi.mock("@/lib/auth/account-state", () => ({
  syncAccountState: vi.fn(async () => undefined),
}));
vi.mock("@/lib/auth/server/session", () => ({
  signUserToken: vi.fn(async () => "signed-session-jwt"),
}));
vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: async () => undefined,
  getRawClient: () => async () => [userRow],
}));
vi.mock("@/lib/auth/require-user", () => ({
  requireSensitiveUser: () => mockRequireSensitiveUser(),
}));
vi.mock("@/lib/auth/server-auth", () => ({
  completeTotpLoginSession: (p: unknown) => mockCompleteTotpLoginSession(p),
  verifyUserPasswordById: (id: string, pwd: string) =>
    mockVerifyUserPasswordById(id, pwd),
}));
vi.mock("@/lib/auth/session", () => ({
  MAI_SESSION_MAX_AGE_SECONDS: 86_400,
  setMaiSessionToken: (t: string) => mockSetMaiSessionToken(t),
}));
vi.mock("@/lib/auth/oauth/last-method.server", () => ({
  applyLastLoginMethodCookie: vi.fn(),
  setLastLoginMethodCookie: (m: string) => mockSetLastLoginMethodCookie(m),
}));
vi.mock("@/lib/ratelimit", () => ({
  checkAuthRateLimit: (p: unknown) => mockCheckAuthRateLimit(p),
}));
vi.mock("@/lib/api/rate-limit", () => ({
  enforceApiRateLimit: (p: unknown) => mockEnforceApiRateLimit(p),
}));
vi.mock("@/lib/security/origine-confiance", () => ({
  refuserMutationCrossOrigin: () => null,
}));
vi.mock("@/lib/auth/oauth/config", () => ({
  getAuthOAuthProviderSpec: (p: string) => mockGetAuthOAuthProviderSpec(p),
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
    authCallbackUrl: () => "https://example.com/api/auth/oauth/google/callback",
    consumeAuthOAuthCallbackState: (p: unknown) =>
      mockConsumeAuthOAuthCallbackState(p),
  };
});

import { GET as oauthCallbackGet } from "@/app/(auth)/api/auth/oauth/[provider]/callback/route";
import { POST as linkPreparePost } from "@/app/(auth)/api/auth/oauth/[provider]/link/prepare/route";
import { POST as totpChallengePost } from "@/app/(auth)/api/auth/totp/challenge/route";
import { resolveOAuthLogin } from "@/lib/auth/oauth/account-resolver";
import { TOTP_CHALLENGE_COOKIE } from "@/lib/auth/otp-challenge";
import { MAI_SESSION_COOKIE } from "@/lib/constants";

describe("R-02 — Application stricte de la 2FA TOTP sur les flux OAuth", () => {
  const savedJwtSecret = process.env.MAI_JWT_SECRET;
  const savedEncKey = process.env.MCP_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.MAI_JWT_SECRET =
      "secret-jwt-oauth-totp-test-minimum-32-chars!!!!!!";
    process.env.MCP_ENCRYPTION_KEY = Buffer.alloc(32, 8).toString("base64");
    mockRedisStore.clear();
    mockCookieValues.clear();
    mockIsUserTotpEnabled.mockReset().mockResolvedValue(true);
    mockVerifyUserTotpOrBackupCode
      .mockReset()
      .mockResolvedValue({ method: "totp", valid: true });
    mockFindOAuthAccount.mockReset().mockResolvedValue(null);
    mockLinkOAuthAccount.mockReset().mockResolvedValue({ ok: true });
    mockHasLocalPassword.mockReset().mockResolvedValue(true);
    mockRequireSensitiveUser.mockReset().mockResolvedValue({
      user: { email: "alice@exemple.fr", id: "user-alice" },
      userId: "user-alice",
    });
    mockVerifyUserPasswordById.mockReset().mockResolvedValue(true);
    mockCompleteTotpLoginSession.mockReset().mockResolvedValue({
      success: true,
      tier: "Pro",
      token: "final-session-token",
    });
    mockSetMaiSessionToken.mockClear();
    mockSetLastLoginMethodCookie.mockClear();
    mockGetAuthOAuthProviderSpec.mockReturnValue({
      authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
      clientId: "cid",
      clientSecret: "csec",
      id: "google",
      scopes: ["openid", "email"],
      tokenUrl: "https://oauth2.googleapis.com/token",
      usePkce: true,
    });
    mockExchangeAuthOAuthCode.mockResolvedValue({
      accessToken: "google-access-token",
      rawPayload: {},
    });
    mockResolveAuthOAuthIdentity.mockResolvedValue({
      email: "alice@exemple.fr",
      emailVerified: true,
      label: "Alice",
      providerAccountId: "google-sub-1",
    });
    mockConsumeAuthOAuthCallbackState.mockResolvedValue({
      codeVerifier: "verifier",
      mode: "login",
      ok: true,
      returnTo: "/settings",
    });
  });

  afterEach(() => {
    if (savedJwtSecret === undefined) delete process.env.MAI_JWT_SECRET;
    else process.env.MAI_JWT_SECRET = savedJwtSecret;
    if (savedEncKey === undefined) delete process.env.MCP_ENCRYPTION_KEY;
    else process.env.MCP_ENCRYPTION_KEY = savedEncKey;
    vi.clearAllMocks();
  });

  it("R-02a : compte TOTP + OAuth déjà lié → pas de cookie session, challenge TOTP exigé, session uniquement après code valide", async () => {
    mockFindOAuthAccount.mockResolvedValue({
      id: "oauth-row-1",
      provider: "google",
      providerAccountId: "google-sub-1",
      userId: "user-alice",
    });

    const req = new NextRequest(
      "https://example.com/api/auth/oauth/google/callback?code=abc&state=xyz"
    );
    const res = await oauthCallbackGet(req, {
      params: Promise.resolve({ provider: "google" }),
    });

    expect(res.status).toBe(307);
    const location = new URL(res.headers.get("location") ?? "");
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("totp")).toBe("1");
    expect(res.cookies.get(MAI_SESSION_COOKIE)?.value).toBeFalsy();
    const challengeCookie = res.cookies.get(TOTP_CHALLENGE_COOKIE)?.value;
    expect(challengeCookie).toBeTruthy();

    // Code invalide → 401, aucune session émise
    mockCookieValues.set(TOTP_CHALLENGE_COOKIE, challengeCookie!);
    mockVerifyUserTotpOrBackupCode.mockResolvedValueOnce({ valid: false });
    const badRes = await totpChallengePost(
      new Request("https://example.com/api/auth/totp/challenge", {
        body: JSON.stringify({ code: "000000" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );
    expect(badRes.status).toBe(401);
    expect(mockSetMaiSessionToken).not.toHaveBeenCalled();

    // Code valide → session émise + méthode OAuth enregistrée
    mockVerifyUserTotpOrBackupCode.mockResolvedValueOnce({
      method: "totp",
      valid: true,
    });
    const okRes = await totpChallengePost(
      new Request("https://example.com/api/auth/totp/challenge", {
        body: JSON.stringify({ code: "123456" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );
    expect(okRes.status).toBe(200);
    expect(mockSetMaiSessionToken).toHaveBeenCalledWith("final-session-token");
    expect(mockSetLastLoginMethodCookie).toHaveBeenCalledWith("google");
  });

  it("R-02b : liaison auto par e-mail vérifié sur compte TOTP → aucune liaison avant validation TOTP", async () => {
    mockFindOAuthAccount.mockResolvedValue(null);

    const resolved = await resolveOAuthLogin({
      identity: {
        email: "alice@exemple.fr",
        emailVerified: true,
        label: "Alice",
        providerAccountId: "google-sub-new",
      },
      provider: "google",
      returnTo: "/projects",
    });

    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.status).toBe("totp_required");
    }
    expect(mockLinkOAuthAccount).not.toHaveBeenCalled();

    // Validation TOTP → déclenche enfin linkOAuthAccount puis la session
    if (resolved.ok && resolved.status === "totp_required") {
      mockCookieValues.set(TOTP_CHALLENGE_COOKIE, resolved.totpChallengeToken);
      const okRes = await totpChallengePost(
        new Request("https://example.com/api/auth/totp/challenge", {
          body: JSON.stringify({ code: "654321" }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        })
      );
      expect(okRes.status).toBe(200);
      expect(mockLinkOAuthAccount).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: "google",
          providerAccountId: "google-sub-new",
          userId: "user-alice",
        })
      );
      expect(mockSetMaiSessionToken).toHaveBeenCalledWith(
        "final-session-token"
      );
    }
  });

  it("R-02a : compte sans TOTP → connexion OAuth directe inchangée", async () => {
    mockIsUserTotpEnabled.mockResolvedValue(false);
    mockFindOAuthAccount.mockResolvedValue({
      id: "oauth-row-1",
      provider: "google",
      providerAccountId: "google-sub-1",
      userId: "user-alice",
    });

    const resolved = await resolveOAuthLogin({
      identity: {
        email: "alice@exemple.fr",
        emailVerified: true,
        label: "Alice",
        providerAccountId: "google-sub-1",
      },
      provider: "google",
    });

    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.status).toBe("authenticated");
      expect("token" in resolved && resolved.token).toBe("signed-session-jwt");
    }
  });

  it("R-02a (fail-closed) : refuse en service_unavailable si l'état TOTP est illisible", async () => {
    mockIsUserTotpEnabled.mockRejectedValueOnce(new Error("db_down"));
    mockFindOAuthAccount.mockResolvedValue({
      id: "oauth-row-1",
      provider: "google",
      providerAccountId: "google-sub-1",
      userId: "user-alice",
    });

    const resolved = await resolveOAuthLogin({
      identity: {
        email: "alice@exemple.fr",
        emailVerified: true,
        label: "Alice",
        providerAccountId: "google-sub-1",
      },
      provider: "google",
    });

    expect(resolved).toEqual({
      errorCode: "service_unavailable",
      ok: false,
    });
  });

  it("R-02c : ajout de fournisseur depuis Paramètres exige le code TOTP quand la 2FA est active", async () => {
    mockHasLocalPassword.mockResolvedValue(true);
    mockIsUserTotpEnabled.mockResolvedValue(true);

    // Sans totpCode → refus 400
    const missingTotpRes = await linkPreparePost(
      new NextRequest(
        "https://example.com/api/auth/oauth/google/link/prepare",
        {
          body: JSON.stringify({ currentPassword: "ValidPassword123!" }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      ),
      { params: Promise.resolve({ provider: "google" }) }
    );
    expect(missingTotpRes.status).toBe(400);

    // Avec mot de passe + code TOTP valide → 200 + cookie reauth posé
    const okRes = await linkPreparePost(
      new NextRequest(
        "https://example.com/api/auth/oauth/google/link/prepare",
        {
          body: JSON.stringify({
            currentPassword: "ValidPassword123!",
            totpCode: "123456",
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      ),
      { params: Promise.resolve({ provider: "google" }) }
    );
    expect(okRes.status).toBe(200);

    // Défense en profondeur au callback mode link sans stepUpTotpVerified → refus
    mockConsumeAuthOAuthCallbackState.mockResolvedValueOnce({
      codeVerifier: "v",
      mode: "link",
      ok: true,
      returnTo: "/settings",
      stepUpTotpVerified: false,
      userId: "user-alice",
    });
    const cbRes = await oauthCallbackGet(
      new NextRequest(
        "https://example.com/api/auth/oauth/google/callback?code=abc&state=xyz"
      ),
      { params: Promise.resolve({ provider: "google" }) }
    );
    expect(cbRes.status).toBe(307);
    const cbLoc = new URL(cbRes.headers.get("location") ?? "");
    expect(cbLoc.searchParams.get("oauthError")).toBe("totp_reauth_required");
    expect(mockLinkOAuthAccount).not.toHaveBeenCalled();
  });

  it("R-02d : retire les commentaires promettant une connexion OAuth sans 2FA TOTP", () => {
    const resolverSrc = readFileSync(
      path.join(ROOT, "lib/auth/oauth/account-resolver.ts"),
      "utf8"
    );
    const callbackSrc = readFileSync(
      path.join(ROOT, "app/(auth)/api/auth/oauth/[provider]/callback/route.ts"),
      "utf8"
    );
    expect(resolverSrc).not.toContain("sans OTP e-mail ni 2FA TOTP");
    expect(callbackSrc).not.toContain("sans OTP e-mail ni 2FA TOTP");
  });
});
