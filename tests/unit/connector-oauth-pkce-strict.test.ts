import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockRequireUser = vi.fn();
const mockOpenNonceCookie = vi.fn();
const mockOpenState = vi.fn();
const mockConsumeOauthNonce = vi.fn();
const mockConsumeConnectorOAuthTransaction = vi.fn();
const mockExchangeConnectorOAuthCode = vi.fn();
const mockStoreConnection = vi.fn();
const mockResolveAccount = vi.fn();

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: () => mockRequireUser(),
}));
vi.mock("@/lib/plugins/core/oauth-state", () => ({
  STATE_COOKIE_MAX_AGE_S: 600,
  consumeOauthNonce: (n: string) => mockConsumeOauthNonce(n),
  openNonceCookie: (c: unknown, opts: unknown) => mockOpenNonceCookie(c, opts),
  openState: (s: unknown, opts: unknown) => mockOpenState(s, opts),
  sealNonceCookie: vi.fn(),
  stateCookieName: (k: string) => `mai_oauth_${k}`,
}));
vi.mock("@/lib/connectors/oauth-engine", () => ({
  buildConnectorAuthorizationUrl: vi.fn(),
  connectorCallbackUrl: () =>
    "https://example.com/api/integration/google/oauth/callback",
  consumeConnectorOAuthTransaction: (p: unknown) =>
    mockConsumeConnectorOAuthTransaction(p),
  exchangeConnectorOAuthCode: (p: unknown) => mockExchangeConnectorOAuthCode(p),
}));
vi.mock("@/lib/integrations/repository", () => ({
  IntegrationInstallationConflictError: class extends Error {},
  storeConnection: (p: unknown) => mockStoreConnection(p),
}));
vi.mock("@/lib/integrations/account", () => ({
  resolveAccount: (d: unknown, t: string) => mockResolveAccount(d, t),
}));
vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: async () => ({
    update: () => ({
      set: () => ({
        where: async () => undefined,
      }),
    }),
  }),
}));

import { GET } from "@/app/(chat)/api/integration/[provider]/oauth/callback/route";

describe("R-03 — Refus fail-closed du callback OAuth connecteur sans transaction PKCE", () => {
  const savedClientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const savedClientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;

  beforeEach(() => {
    process.env.GOOGLE_OAUTH_CLIENT_ID = "google-cid";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "google-csec";
    mockRequireUser.mockReset().mockResolvedValue({ userId: "user-42" });
    mockOpenNonceCookie.mockReset().mockReturnValue("nonce-abc");
    mockOpenState.mockReset().mockReturnValue({
      i: "google",
      n: "nonce-abc",
      p: "connector:google",
      r: "/tools/plugins/google",
      u: "user-42",
      x: Date.now() + 60_000,
    });
    mockConsumeOauthNonce.mockReset().mockResolvedValue(true);
    mockConsumeConnectorOAuthTransaction.mockReset();
    mockExchangeConnectorOAuthCode.mockReset();
    mockStoreConnection.mockReset().mockResolvedValue({ id: "conn-1" });
    mockResolveAccount.mockReset().mockResolvedValue({
      accountEmail: "dev@exemple.fr",
      accountLabel: "Dev",
      providerAccountId: "google-sub-42",
    });
  });

  afterEach(() => {
    if (savedClientId === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    else process.env.GOOGLE_OAUTH_CLIENT_ID = savedClientId;
    if (savedClientSecret === undefined)
      delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    else process.env.GOOGLE_OAUTH_CLIENT_SECRET = savedClientSecret;
    vi.clearAllMocks();
  });

  it("refuse et n'appelle jamais exchangeConnectorOAuthCode si la transaction PKCE est absente/expirée/déjà consommée", async () => {
    mockConsumeConnectorOAuthTransaction.mockResolvedValueOnce(null);

    const req = new NextRequest(
      "https://example.com/api/integration/google/oauth/callback?code=auth-code&state=sealed"
    );
    const res = await GET(req, {
      params: Promise.resolve({ provider: "google" }),
    });

    expect(res.status).toBe(307);
    const loc = new URL(res.headers.get("location") ?? "");
    expect(loc.searchParams.get("error")).toContain("expirée");
    expect(mockExchangeConnectorOAuthCode).not.toHaveBeenCalled();
    expect(mockStoreConnection).not.toHaveBeenCalled();
  });

  it("refuse et n'appelle jamais exchangeConnectorOAuthCode si codeVerifier manque pour un fournisseur PKCE", async () => {
    mockConsumeConnectorOAuthTransaction.mockResolvedValueOnce({
      codeVerifier: undefined,
      requestedServices: ["google"],
      userId: "user-42",
    });

    const req = new NextRequest(
      "https://example.com/api/integration/google/oauth/callback?code=auth-code&state=sealed"
    );
    const res = await GET(req, {
      params: Promise.resolve({ provider: "google" }),
    });

    expect(res.status).toBe(307);
    const loc = new URL(res.headers.get("location") ?? "");
    expect(loc.searchParams.get("error")).toContain("expirée");
    expect(mockExchangeConnectorOAuthCode).not.toHaveBeenCalled();
  });

  it("échange le code avec codeVerifier lorsque la transaction PKCE est valide", async () => {
    mockConsumeConnectorOAuthTransaction.mockResolvedValueOnce({
      codeVerifier: "pkce-verifier-1234567890",
      requestedServices: ["google"],
      userId: "user-42",
    });
    mockExchangeConnectorOAuthCode.mockResolvedValueOnce({
      accessToken: "ya29.token",
      expiresAt: null,
      rawPayload: {},
      refreshToken: "1//refresh",
      scopes: ["openid"],
    });

    const req = new NextRequest(
      "https://example.com/api/integration/google/oauth/callback?code=auth-code&state=sealed"
    );
    const res = await GET(req, {
      params: Promise.resolve({ provider: "google" }),
    });

    expect(res.status).toBe(307);
    const loc = new URL(res.headers.get("location") ?? "");
    expect(loc.searchParams.get("connected")).toBe("1");
    expect(mockExchangeConnectorOAuthCode).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "auth-code",
        codeVerifier: "pkce-verifier-1234567890",
      })
    );
  });
});
