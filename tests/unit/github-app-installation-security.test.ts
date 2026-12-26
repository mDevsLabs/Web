import { readFileSync } from "node:fs";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { integrationConnection } from "@/lib/db/schema";
import {
  anonymizeAccountId,
  buildDuplicateInstallationReport,
} from "@/scripts/audit-github-installation-duplicates";

vi.mock("server-only", () => ({}));

const ROOT = path.resolve(import.meta.dirname, "..", "..");

const mockRequireUser = vi.fn();
const mockOpenNonceCookie = vi.fn();
const mockOpenState = vi.fn();
const mockConsumeOauthNonce = vi.fn();
const mockSealNonceCookie = vi.fn(() => "sealed-nonce-step2");
const mockConsumeConnectorOAuthTransaction = vi.fn();
const mockBuildConnectorAuthorizationUrl = vi.fn();
const mockExchangeConnectorOAuthCode = vi.fn();
const mockFetchGitHubInstallationDetails = vi.fn();
const mockVerifyGitHubUserInstallationAccess = vi.fn();
const mockFindActiveUsersByGitHubInstallationId = vi.fn();
const mockGetGitHubInstallationAccessToken = vi.fn();
const mockStoreConnection = vi.fn();
const mockGetConnectionByRef = vi.fn();

const { MockInstallationConflictError } = vi.hoisted(() => ({
  MockInstallationConflictError: class MockInstallationConflictError extends Error {
    readonly code = "installation_already_linked";
    constructor(
      message = "Cette installation est déjà liée à un autre compte."
    ) {
      super(message);
      this.name = "IntegrationInstallationConflictError";
    }
  },
}));

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: () => mockRequireUser(),
}));
vi.mock("@/lib/plugins/core/oauth-state", () => ({
  STATE_COOKIE_MAX_AGE_S: 600,
  consumeOauthNonce: (n: string) => mockConsumeOauthNonce(n),
  openNonceCookie: (c: unknown, opts: unknown) => mockOpenNonceCookie(c, opts),
  openState: (s: unknown, opts: unknown) => mockOpenState(s, opts),
  sealNonceCookie: () => mockSealNonceCookie(),
  stateCookieName: (k: string) => `mai_oauth_${k}`,
}));
vi.mock("@/lib/connectors/oauth-engine", () => ({
  buildConnectorAuthorizationUrl: (p: unknown) =>
    mockBuildConnectorAuthorizationUrl(p),
  connectorCallbackUrl: () =>
    "https://example.com/api/integration/github/oauth/callback",
  consumeConnectorOAuthTransaction: (p: unknown) =>
    mockConsumeConnectorOAuthTransaction(p),
  exchangeConnectorOAuthCode: (p: unknown) => mockExchangeConnectorOAuthCode(p),
}));
vi.mock("@/lib/connectors/github/app-auth", () => ({
  fetchGitHubInstallationDetails: (id: string) =>
    mockFetchGitHubInstallationDetails(id),
  findActiveUsersByGitHubInstallationId: (id: string) =>
    mockFindActiveUsersByGitHubInstallationId(id),
  getGitHubInstallationAccessToken: (id: string) =>
    mockGetGitHubInstallationAccessToken(id),
  verifyGitHubUserInstallationAccess: (p: unknown) =>
    mockVerifyGitHubUserInstallationAccess(p),
}));
vi.mock("@/lib/integrations/repository", () => ({
  IntegrationInstallationConflictError: MockInstallationConflictError,
  readAccessToken: vi.fn(),
  storeConnection: (p: unknown) => mockStoreConnection(p),
}));
vi.mock("@/lib/integrations/accounts", () => ({
  getConnectionByRef: (p: unknown) => mockGetConnectionByRef(p),
}));

import { GET } from "@/app/(chat)/api/integration/[provider]/oauth/callback/route";
import { accessTokenForProvider } from "@/lib/integrations/tokens";

describe("R-01 — Sécurité des liaisons GitHub App", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of [
      "MCP_ENCRYPTION_KEY",
      "GITHUB_APP_CLIENT_ID",
      "GITHUB_APP_CLIENT_SECRET",
    ]) {
      savedEnv[key] = process.env[key];
    }
    process.env.MCP_ENCRYPTION_KEY = Buffer.alloc(32, 3).toString("base64");
    process.env.GITHUB_APP_CLIENT_ID = "gh-app-client-id";
    process.env.GITHUB_APP_CLIENT_SECRET = "gh-app-client-secret";

    mockRequireUser.mockReset().mockResolvedValue({ userId: "user-attacker" });
    mockOpenNonceCookie.mockReset().mockReturnValue("nonce-1");
    mockOpenState.mockReset().mockReturnValue({
      i: "github-app",
      n: "nonce-1",
      p: "connector:github",
      r: "/tools/plugins/github",
      u: "user-attacker",
      x: Date.now() + 60_000,
    });
    mockConsumeOauthNonce.mockReset().mockResolvedValue(true);
    mockConsumeConnectorOAuthTransaction.mockReset();
    mockBuildConnectorAuthorizationUrl.mockReset();
    mockExchangeConnectorOAuthCode.mockReset();
    mockFetchGitHubInstallationDetails.mockReset().mockResolvedValue({
      accountLogin: "org-victime",
      repositorySelection: "all",
    });
    mockVerifyGitHubUserInstallationAccess.mockReset();
    mockFindActiveUsersByGitHubInstallationId.mockReset();
    mockGetGitHubInstallationAccessToken.mockReset();
    mockStoreConnection.mockReset().mockResolvedValue({ id: "conn-1" });
    mockGetConnectionByRef.mockReset();
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    vi.clearAllMocks();
  });

  it("R-01a : refuse la liaison d'un installation_id tiers non accessible par le jeton OAuth utilisateur", async () => {
    mockExchangeConnectorOAuthCode.mockResolvedValue({
      accessToken: "ghu_attacker_token",
      expiresAt: null,
      rawPayload: {},
      refreshToken: null,
      scopes: [],
    });
    mockVerifyGitHubUserInstallationAccess.mockResolvedValue({
      ok: false,
      reason: "not_accessible",
    });

    const req = new NextRequest(
      "https://example.com/api/integration/github/oauth/callback?installation_id=999999&code=oauth-code&state=sealed",
      { headers: { cookie: "mai_oauth_connector_github=cookie-val" } }
    );
    const res = await GET(req, {
      params: Promise.resolve({ provider: "github" }),
    });

    expect(res.status).toBe(307);
    const loc = new URL(res.headers.get("location") ?? "");
    expect(loc.searchParams.get("error")).toBeTruthy();
    expect(loc.searchParams.get("connected")).toBeNull();
    expect(mockStoreConnection).not.toHaveBeenCalled();
  });

  it("R-01a (flux hybride 2 temps) : si code est absent, redirige vers OAuth utilisateur avec installation_id scellé en Redis", async () => {
    mockBuildConnectorAuthorizationUrl.mockResolvedValue({
      authorizeUrl:
        "https://github.com/login/oauth/authorize?client_id=gh-app-client-id&state=step2",
      nonce: "nonce-step2",
      redirectUri: "https://example.com/api/integration/github/oauth/callback",
    });

    const req = new NextRequest(
      "https://example.com/api/integration/github/oauth/callback?installation_id=123456&state=sealed",
      { headers: { cookie: "mai_oauth_connector_github=cookie-val" } }
    );
    const res = await GET(req, {
      params: Promise.resolve({ provider: "github" }),
    });

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain(
      "https://github.com/login/oauth/authorize"
    );
    expect(mockBuildConnectorAuthorizationUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        pendingGitHubInstallationId: "123456",
        userId: "user-attacker",
      })
    );
    expect(mockStoreConnection).not.toHaveBeenCalled();
  });

  it("R-01b : refuse si l'installation est déjà liée à un autre compte mAI actif", async () => {
    mockExchangeConnectorOAuthCode.mockResolvedValue({
      accessToken: "ghu_valid_token",
      expiresAt: null,
      rawPayload: {},
      refreshToken: null,
      scopes: [],
    });
    mockVerifyGitHubUserInstallationAccess.mockResolvedValue({
      accountLogin: "shared-org",
      ok: true,
      repositorySelection: "all",
    });
    mockStoreConnection.mockRejectedValueOnce(
      new MockInstallationConflictError()
    );

    const req = new NextRequest(
      "https://example.com/api/integration/github/oauth/callback?installation_id=555555&code=valid-code&state=sealed",
      { headers: { cookie: "mai_oauth_connector_github=cookie-val" } }
    );
    const res = await GET(req, {
      params: Promise.resolve({ provider: "github" }),
    });

    expect(res.status).toBe(307);
    const loc = new URL(res.headers.get("location") ?? "");
    expect(loc.searchParams.get("error")).toContain("autre compte");
    expect(loc.searchParams.get("connected")).toBeNull();
  });

  it("R-01a : autorise la liaison d'une installation légitime accessible à l'utilisateur", async () => {
    mockRequireUser.mockResolvedValue({ userId: "user-legit" });
    mockOpenState.mockReturnValue({
      i: "github-app",
      n: "nonce-1",
      p: "connector:github",
      r: "/tools/plugins/github",
      u: "user-legit",
      x: Date.now() + 60_000,
    });
    mockExchangeConnectorOAuthCode.mockResolvedValue({
      accessToken: "ghu_legit_token",
      expiresAt: null,
      rawPayload: {},
      refreshToken: null,
      scopes: [],
    });
    mockVerifyGitHubUserInstallationAccess.mockResolvedValue({
      accountLogin: "org-legit",
      ok: true,
      repositorySelection: "selected",
    });
    mockFetchGitHubInstallationDetails.mockResolvedValue({
      accountLogin: "org-legit",
      repositorySelection: "selected",
    });

    const req = new NextRequest(
      "https://example.com/api/integration/github/oauth/callback?installation_id=777777&code=legit-code&state=sealed",
      { headers: { cookie: "mai_oauth_connector_github=cookie-val" } }
    );
    const res = await GET(req, {
      params: Promise.resolve({ provider: "github" }),
    });

    expect(res.status).toBe(307);
    const loc = new URL(res.headers.get("location") ?? "");
    expect(loc.searchParams.get("connected")).toBe("1");
    expect(mockStoreConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        authKind: "github_app",
        installationId: "777777",
        provider: "github",
        providerAccountId: "inst:777777",
        userId: "user-legit",
      })
    );
  });

  it("R-01e : refuse d'émettre un jeton d'installation si plusieurs utilisateurs actifs possèdent la même installation", async () => {
    mockGetConnectionByRef.mockResolvedValue({
      authKind: "github_app",
      id: "conn-1",
      installationId: "888888",
      provider: "github",
      scopes: "all",
      userId: "user-a",
    });
    mockFindActiveUsersByGitHubInstallationId.mockResolvedValue([
      { id: "conn-1", userId: "user-a" },
      { id: "conn-2", userId: "user-b" },
    ]);

    const outcome = await accessTokenForProvider({
      provider: "github",
      userId: "user-a",
    });

    expect(outcome.accessToken).toBeNull();
    expect(outcome.revoked).toBe(true);
    expect(mockGetGitHubInstallationAccessToken).not.toHaveBeenCalled();
  });

  it("R-01e : émet le jeton d'installation lorsque la ligne est l'unique propriétaire actif", async () => {
    mockGetConnectionByRef.mockResolvedValue({
      authKind: "github_app",
      id: "conn-1",
      installationId: "888888",
      provider: "github",
      scopes: "all",
      userId: "user-a",
    });
    mockFindActiveUsersByGitHubInstallationId.mockResolvedValue([
      { id: "conn-1", userId: "user-a" },
    ]);
    mockGetGitHubInstallationAccessToken.mockResolvedValue({
      expiresAt: null,
      repositorySelection: "all",
      token: "ghs_ephemeral_ok",
    });

    const outcome = await accessTokenForProvider({
      provider: "github",
      userId: "user-a",
    });

    expect(outcome.accessToken).toBe("ghs_ephemeral_ok");
    expect(outcome.revoked).toBe(false);
  });

  it("R-01c : déclare l'index unique partiel dans le schéma Drizzle et la migration 0153 (sans suppression)", () => {
    const config = getTableConfig(integrationConnection);
    const idx = config.indexes.find(
      (i) =>
        i.config.name === "IntegrationConnection_github_installation_active_key"
    );
    expect(idx).toBeDefined();
    expect(idx?.config.unique).toBe(true);
    expect(idx?.config.where).toBeDefined();

    const journal = JSON.parse(
      readFileSync(
        path.join(ROOT, "lib/db/migrations/meta/_journal.json"),
        "utf8"
      )
    ) as { entries: Array<{ tag: string; when: number }> };
    const entry = journal.entries.find(
      (candidate) => candidate.tag === "0153_github_installation_unique_active"
    );
    expect(entry).toBeDefined();

    const sqlText = readFileSync(
      path.join(
        ROOT,
        "lib/db/migrations/0153_github_installation_unique_active.sql"
      ),
      "utf8"
    );
    expect(sqlText).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "IntegrationConnection_github_installation_active_key"'
    );
    expect(sqlText.toUpperCase()).not.toContain("DELETE FROM");
    expect(sqlText.toUpperCase()).not.toContain("UPDATE ");
  });

  it("R-01d : construit un rapport anonymisé des liaisons croisées et propose de conserver le plus ancien", () => {
    const report = buildDuplicateInstallationReport([
      {
        accountLabel: "acme-org",
        connectionId: "c-new",
        createdAt: "2026-12-20T10:00:00Z",
        installationId: "4242",
        userId: "user-second",
      },
      {
        accountLabel: "acme-org",
        connectionId: "c-old",
        createdAt: "2026-11-01T10:00:00Z",
        installationId: "4242",
        userId: "user-first",
      },
      {
        accountLabel: "solo-org",
        connectionId: "c-solo",
        createdAt: "2026-12-01T10:00:00Z",
        installationId: "9999",
        userId: "user-solo",
      },
    ]);

    expect(report.duplicateInstallationCount).toBe(1);
    expect(report.proposedRevocationCount).toBe(1);
    expect(report.installations[0]?.installationId).toBe("4242");
    expect(report.installations[0]?.activeConnections[0]?.proposedAction).toBe(
      "keep_oldest"
    );
    expect(report.installations[0]?.activeConnections[0]?.accountHash).toBe(
      anonymizeAccountId("user-first")
    );
    expect(report.installations[0]?.activeConnections[1]?.proposedAction).toBe(
      "revoke_pending_approval"
    );
    expect(JSON.stringify(report)).not.toContain("user-first");
    expect(JSON.stringify(report)).not.toContain("user-second");
  });
});
