import { NextRequest, type NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decrypt, mcpSecretContext } from "@/lib/mcp/encryption";

// Tests E2E mockés du flux OAuth interactif pour modèles MCP (F-07) :
//   1. Consentement OAuth (découverte RFC 9728 / RFC 8414 + DCR RFC 7591 + PKCE S256
//      sans demander de CLIENT_ID à l'utilisateur) ;
//   2. Callback avec consommation atomique du nonce Redis et anti-rejeu ;
//   3. Stockage chiffré AES-256-GCM (HKDF + AAD par (serverId, userId)) ;
//   4. Premier appel d'outil MCP réussi + rafraîchissement/rotation sur 401/expiration ;
//   5. Révocation amont + purge locale complète + erreur explicite sans faux connecté.

type StoredSecretRow = {
  encryptedValue: string;
  key: string;
  kind: "env" | "auth" | "header" | "arg";
  serverId: string;
  userId: string;
};

type StoredServer = {
  args: string[];
  authConfig: Record<string, unknown>;
  authType: "none" | "bearer" | "basic" | "oauth2" | "custom_headers";
  avgLatencyMs: number;
  callCount: number;
  command: string | null;
  createdAt: Date;
  description: string;
  env: Record<string, string>;
  headers: Record<string, string>;
  icon: string;
  id: string;
  isEnabled: boolean;
  lastCallAt: Date | null;
  lastSyncAt: Date | null;
  name: string;
  rateLimitPerMin: number;
  requireApproval: "always_allow" | "ask_permission" | "write_only";
  templateId: string | null;
  timeoutMs: number;
  toolOverrides: Record<string, unknown>;
  toolsCache: unknown[];
  transport: "sse" | "http" | "stdio" | "websocket";
  updatedAt: Date;
  uptimeStatus: string;
  url: string | null;
  userId: string;
};

const state = {
  currentUser: {
    email: "alice@example.com",
    id: "11111111-1111-4111-8111-111111111111",
    tier: "free" as const,
  } as {
    email: string;
    id: string;
    tier: "free" | "plus" | "pro" | "max";
  } | null,
  fetchMock: vi.fn(),
  redisStore: new Map<string, string>(),
  secrets: [] as StoredSecretRow[],
  servers: [] as StoredServer[],
};

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: vi.fn(async () =>
    state.currentUser
      ? { user: state.currentUser, userId: state.currentUser.id }
      : null
  ),
}));

vi.mock("@/lib/db/users", () => ({
  getPersistedTier: vi.fn(async () =>
    state.currentUser
      ? { ok: true as const, tier: state.currentUser.tier }
      : { ok: false as const, reason: "missing" as const }
  ),
}));

vi.mock("@/lib/security/origine-confiance", () => ({
  origineConfiance: vi.fn((req: Request) => {
    const origin = req.headers.get("origin");
    return !origin || origin === "https://mai.test";
  }),
  refuserMutationCrossOrigin: vi.fn((req: Request) => {
    const origin = req.headers.get("origin");
    if (origin && origin !== "https://mai.test") {
      return Response.json(
        { code: "access_denied", message: "Cross-origin refusé" },
        { status: 403 }
      );
    }
    return null;
  }),
}));

vi.mock("@/lib/cache/redis-client", () => ({
  getRedisClient: vi.fn(async () => ({
    del: vi.fn(async (key: string) => (state.redisStore.delete(key) ? 1 : 0)),
    get: vi.fn(async (key: string) => state.redisStore.get(key) ?? null),
    isReady: true,
    set: vi.fn(async (key: string, value: string, opts?: { NX?: boolean }) => {
      if (opts?.NX && state.redisStore.has(key)) {
        return null;
      }
      state.redisStore.set(key, value);
      return "OK";
    }),
  })),
}));

vi.mock("@/lib/web/ssrf", () => ({
  validateAndResolveUrl: vi.fn(async (raw: string) => ({
    error: null,
    host: {
      addresses: ["93.184.216.34"],
      hostname: new URL(raw).hostname,
      port: 443,
      url: new URL(raw),
    },
  })),
}));

vi.mock("@/lib/web/safe-fetch", () => ({
  safeFetchText: vi.fn(
    async (url: string, init: Record<string, unknown> = {}) =>
      state.fetchMock(url, init)
  ),
}));

vi.mock("@/lib/plugins/core/user-plugin-store", () => ({
  linkMcpServerAsPlugin: vi.fn(async () => {}),
}));

vi.mock("@/lib/db/queries", () => ({
  createMcpServer: vi.fn(
    async (data: Partial<StoredServer> & { userId: string; name: string }) => {
      const server: StoredServer = {
        args: data.args ?? [],
        authConfig: data.authConfig ?? {},
        authType: data.authType ?? "none",
        avgLatencyMs: 0,
        callCount: 0,
        command: data.command ?? null,
        createdAt: new Date(),
        description: data.description ?? "",
        env: data.env ?? {},
        headers: data.headers ?? {},
        icon: data.icon ?? "server",
        id: `srv-${state.servers.length + 1}`,
        isEnabled: data.isEnabled ?? true,
        lastCallAt: null,
        lastSyncAt: null,
        name: data.name,
        rateLimitPerMin: data.rateLimitPerMin ?? 60,
        requireApproval: data.requireApproval ?? "write_only",
        templateId: data.templateId ?? null,
        timeoutMs: data.timeoutMs ?? 20_000,
        toolOverrides: {},
        toolsCache: [],
        transport: data.transport ?? "http",
        updatedAt: new Date(),
        uptimeStatus: "unknown",
        url: data.url ?? null,
        userId: data.userId,
      };
      state.servers.push(server);
      return server;
    }
  ),
  deleteMcpServerSecret: vi.fn(
    async (params: {
      key: string;
      kind: string;
      serverId: string;
      userId: string;
    }) => {
      state.secrets = state.secrets.filter(
        (s) =>
          !(
            s.serverId === params.serverId &&
            s.userId === params.userId &&
            s.kind === params.kind &&
            s.key === params.key
          )
      );
    }
  ),
  getMcpServerById: vi.fn(
    async (params: { id: string; userId: string }) =>
      state.servers.find(
        (s) => s.id === params.id && s.userId === params.userId
      ) ?? null
  ),
  getMcpServerByTemplateId: vi.fn(
    async (params: { templateId: string; userId: string }) =>
      state.servers.find(
        (s) => s.templateId === params.templateId && s.userId === params.userId
      ) ?? null
  ),
  getMcpServerSecrets: vi.fn(
    async (params: { serverId: string; userId: string }) =>
      state.secrets.filter(
        (s) => s.serverId === params.serverId && s.userId === params.userId
      )
  ),
  getUserMcpPrefs: vi.fn(async () => ({
    allowStdio: false,
    defaultRateLimitPerMin: 60,
    defaultRequireApproval: "write_only",
    defaultTimeoutMs: 15_000,
    globalKillSwitch: false,
  })),
  updateMcpServer: vi.fn(
    async (params: {
      data: Partial<StoredServer>;
      id: string;
      userId: string;
    }) => {
      const target = state.servers.find(
        (s) => s.id === params.id && s.userId === params.userId
      );
      if (!target) return null;
      Object.assign(target, params.data);
      return target;
    }
  ),
  upsertMcpServerSecret: vi.fn(async (row: StoredSecretRow) => {
    const idx = state.secrets.findIndex(
      (s) =>
        s.serverId === row.serverId && s.kind === row.kind && s.key === row.key
    );
    if (idx >= 0) {
      state.secrets[idx] = row;
    } else {
      state.secrets.push(row);
    }
    return row;
  }),
}));

describe("Flux OAuth 2.0 interactif pour templates MCP (F-07)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.currentUser = {
      email: "alice@example.com",
      id: "11111111-1111-4111-8111-111111111111",
      tier: "free",
    };
    state.redisStore.clear();
    state.secrets = [];
    state.servers = [];
    process.env.MCP_ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef";
    process.env.APP_URL = "https://mai.test";
    delete process.env.LINEAR_MCP_CLIENT_ID;
    delete process.env.LINEAR_MCP_CLIENT_SECRET;
    delete process.env.SENTRY_MCP_CLIENT_ID;
    delete process.env.SENTRY_MCP_CLIENT_SECRET;
  });

  function installLinearProviderResponses(options?: {
    accessToken?: string;
    expiresIn?: number;
    refreshToken?: string;
    refreshedAccessToken?: string;
    rotatedRefreshToken?: string;
    revokedUpstream?: boolean;
  }) {
    const accessToken = options?.accessToken ?? "lin_oauth_access_initial";
    const refreshToken = options?.refreshToken ?? "lin_oauth_refresh_initial";
    const refreshedAccessToken =
      options?.refreshedAccessToken ?? "lin_oauth_access_rotated";
    const rotatedRefreshToken =
      options?.rotatedRefreshToken ?? "lin_oauth_refresh_rotated";
    let issuedToolCount = 0;

    state.fetchMock.mockImplementation(
      async (url: string, init: Record<string, unknown>) => {
        if (url.includes("/.well-known/oauth-protected-resource")) {
          return {
            ok: true,
            status: 200,
            text: JSON.stringify({
              authorization_servers: ["https://mcp.linear.app"],
              scopes_supported: ["read", "write"],
            }),
          };
        }
        if (url.includes("/.well-known/oauth-authorization-server")) {
          return {
            ok: true,
            status: 200,
            text: JSON.stringify({
              authorization_endpoint: "https://mcp.linear.app/authorize",
              code_challenge_methods_supported: ["S256"],
              registration_endpoint: "https://mcp.linear.app/register",
              revocation_endpoint: "https://mcp.linear.app/revoke",
              token_endpoint: "https://mcp.linear.app/token",
            }),
          };
        }
        if (url === "https://mcp.linear.app/register") {
          return {
            ok: true,
            status: 201,
            text: JSON.stringify({
              client_id: "dcr-linear-client-123",
              token_endpoint_auth_method: "none",
            }),
          };
        }
        if (url === "https://mcp.linear.app/token") {
          const bodyStr = String(init.body ?? "");
          const params = new URLSearchParams(bodyStr);
          expect(init.maxRedirects).toBe(0);
          if (params.get("grant_type") === "authorization_code") {
            expect(params.get("client_id")).toBe("dcr-linear-client-123");
            expect(params.get("code")).toBe("auth-code-xyz");
            expect(params.get("code_verifier")).toBeTruthy();
            return {
              ok: true,
              status: 200,
              text: JSON.stringify({
                access_token: accessToken,
                expires_in: options?.expiresIn ?? 3600,
                refresh_token: refreshToken,
                scope: "read write",
                token_type: "Bearer",
              }),
            };
          }
          if (params.get("grant_type") === "refresh_token") {
            expect(params.get("refresh_token")).toBe(refreshToken);
            return {
              ok: true,
              status: 200,
              text: JSON.stringify({
                access_token: refreshedAccessToken,
                expires_in: 3600,
                refresh_token: rotatedRefreshToken,
                scope: "read write",
                token_type: "Bearer",
              }),
            };
          }
        }
        if (url === "https://mcp.linear.app/revoke") {
          expect(init.maxRedirects).toBe(0);
          return {
            ok: options?.revokedUpstream ?? true,
            status: options?.revokedUpstream === false ? 500 : 200,
            text: "",
          };
        }
        if (url === "https://mcp.linear.app/mcp") {
          const authHeader = (init.headers as Record<string, string>)
            ?.Authorization;
          const rpc = JSON.parse(String(init.body ?? "{}")) as {
            id: string;
            method: string;
            params?: { name?: string };
          };
          if (rpc.method === "tools/list") {
            return {
              ok: true,
              status: 200,
              text: JSON.stringify({
                id: rpc.id,
                jsonrpc: "2.0",
                result: {
                  tools: [
                    {
                      annotations: { readOnlyHint: true },
                      description: "Lister les issues Linear",
                      name: "list_issues",
                    },
                  ],
                },
              }),
            };
          }
          if (rpc.method === "tools/call") {
            issuedToolCount += 1;
            if (authHeader === "Bearer expired-token-trigger-401") {
              return {
                error: "Unauthorized",
                ok: false,
                status: 401,
                text: JSON.stringify({ error: "invalid_token" }),
              };
            }
            return {
              ok: true,
              status: 200,
              text: JSON.stringify({
                id: rpc.id,
                jsonrpc: "2.0",
                result: {
                  content: [
                    {
                      text: `OK call #${issuedToolCount} with ${authHeader}`,
                      type: "text",
                    },
                  ],
                },
              }),
            };
          }
        }
        return {
          error: `Unexpected fetch: ${url}`,
          ok: false,
          status: 404,
          text: "",
        };
      }
    );
  }

  it("exécute le parcours complet OAuth (consentement -> callback -> chiffrement -> appel MCP + refresh -> révocation)", async () => {
    installLinearProviderResponses();

    const { GET: connectGet } = await import(
      "@/app/(chat)/api/mcp/templates/[templateId]/oauth/connect/route"
    );
    const { GET: callbackGet } = await import(
      "@/app/(chat)/api/mcp/templates/[templateId]/oauth/callback/route"
    );
    const { GET: statusGet } = await import(
      "@/app/(chat)/api/mcp/[id]/oauth/status/route"
    );
    const { POST: revokePost } = await import(
      "@/app/(chat)/api/mcp/[id]/oauth/revoke/route"
    );
    const { callMcpTool } = await import("@/lib/mcp/client");
    const { mcpServerToConfig } = await import("@/lib/mcp/chat-tools");
    const { loadMcpSecretDescriptors, mergeMcpSecrets } = await import(
      "@/lib/mcp/secrets-config"
    );

    // 1. Consentement OAuth + PKCE + DCR sans demander *_CLIENT_ID
    const connectReq = new NextRequest(
      "https://mai.test/api/mcp/templates/linear/oauth/connect",
      { headers: { host: "mai.test", "x-forwarded-proto": "https" } }
    );
    const connectRes = await connectGet(connectReq, {
      params: Promise.resolve({ templateId: "linear" }),
    });
    expect(connectRes.status).toBe(307);

    const redirectLocation = new URL(connectRes.headers.get("location")!);
    expect(redirectLocation.origin + redirectLocation.pathname).toBe(
      "https://mcp.linear.app/authorize"
    );
    expect(redirectLocation.searchParams.get("client_id")).toBe(
      "dcr-linear-client-123"
    );
    expect(redirectLocation.searchParams.get("code_challenge_method")).toBe(
      "S256"
    );
    expect(redirectLocation.searchParams.get("code_challenge")).toBeTruthy();

    const stateParam = redirectLocation.searchParams.get("state")!;
    const nonceCookie = (connectRes as NextResponse).cookies.get(
      "mai_oauth_nonce-mcp-template"
    );
    expect(nonceCookie?.value).toBeTruthy();
    expect(nonceCookie?.path).toBe("/api/mcp/templates");

    // 2. Callback OAuth : échange code + stockage chiffré v2 + découverte d'outils
    const callbackUrl = new URL(
      "https://mai.test/api/mcp/templates/linear/oauth/callback"
    );
    callbackUrl.searchParams.set("code", "auth-code-xyz");
    callbackUrl.searchParams.set("state", stateParam);

    const callbackReq = new NextRequest(callbackUrl, {
      headers: {
        cookie: `mai_oauth_nonce-mcp-template=${nonceCookie!.value}`,
        host: "mai.test",
        "x-forwarded-proto": "https",
      },
    });
    const callbackRes = await callbackGet(callbackReq, {
      params: Promise.resolve({ templateId: "linear" }),
    });
    expect(callbackRes.status).toBe(307);
    const doneUrl = new URL(callbackRes.headers.get("location")!);
    expect(doneUrl.searchParams.get("connected")).toBe("1");

    // Rejeu strictement refusé (nonce consommé atomiquement)
    const replayRes = await callbackGet(callbackReq, {
      params: Promise.resolve({ templateId: "linear" }),
    });
    expect(replayRes.status).toBe(307);
    expect(
      new URL(replayRes.headers.get("location")!).searchParams.get("error")
    ).toContain("déjà utilisé");

    // 3. Vérifier le chiffrement réel (préfixe v2 + HKDF + AAD par serveur/compte)
    expect(state.servers).toHaveLength(1);
    const server = state.servers[0]!;
    expect(server.isEnabled).toBe(true);
    expect(server.authType).toBe("oauth2");

    const encryptedTokenRow = state.secrets.find(
      (s) => s.serverId === server.id && s.key === "token"
    );
    expect(encryptedTokenRow).toBeDefined();
    expect(encryptedTokenRow!.encryptedValue.startsWith("v2.")).toBe(true);
    expect(encryptedTokenRow!.encryptedValue).not.toContain(
      "lin_oauth_access_initial"
    );
    expect(
      decrypt(
        encryptedTokenRow!.encryptedValue,
        mcpSecretContext({ serverId: server.id, userId: state.currentUser!.id })
      )
    ).toBe("lin_oauth_access_initial");
    // Un autre compte ne peut jamais déchiffrer ce jeton (AAD anti-substitution).
    expect(
      decrypt(
        encryptedTokenRow!.encryptedValue,
        mcpSecretContext({ serverId: server.id, userId: "other-user" })
      )
    ).toBe("");

    // Statut réel exposé sans fuite de jeton
    const statusRes = await statusGet(
      new Request(`https://mai.test/api/mcp/${server.id}/oauth/status`),
      { params: Promise.resolve({ id: server.id }) }
    );
    const statusJson = (await statusRes.json()) as {
      oauthStatus: {
        connected: boolean;
        hasRefreshToken: boolean;
        scopes: string[];
      };
    };
    expect(statusJson.oauthStatus.connected).toBe(true);
    expect(statusJson.oauthStatus.hasRefreshToken).toBe(true);
    expect(statusJson.oauthStatus.scopes).toEqual(["read", "write"]);
    expect(JSON.stringify(statusJson)).not.toContain(
      "lin_oauth_access_initial"
    );

    // 4. Premier appel d'outil MCP réussi avec le jeton chiffré
    const descriptors = await loadMcpSecretDescriptors({
      serverId: server.id,
      userId: state.currentUser!.id,
    });
    const merged = mergeMcpSecrets({
      args: server.args,
      authConfig: server.authConfig,
      authType: server.authType,
      env: server.env,
      headers: server.headers,
      secrets: descriptors,
    });
    const runtimeConfig = {
      ...mcpServerToConfig(server),
      authConfig: merged.authConfig,
      env: merged.env,
      headers: merged.headers,
      userId: state.currentUser!.id,
    };
    const firstCall = await callMcpTool(
      runtimeConfig,
      "list_issues",
      {},
      {
        allowStdio: false,
        globalKillSwitch: false,
      }
    );
    expect(firstCall.content?.[0]).toMatchObject({
      text: expect.stringContaining("Bearer lin_oauth_access_initial"),
    });

    // 4b. Rotation automatique sur HTTP 401
    const staleConfig = {
      ...runtimeConfig,
      authConfig: { token: "expired-token-trigger-401" },
    };
    // Remplace le token chiffré courant par le jeton expiré pour que le retry utilise refresh_token
    const tokenSecret = state.secrets.find((s) => s.key === "token")!;
    const { encrypt } = await import("@/lib/mcp/encryption");
    tokenSecret.encryptedValue = encrypt(
      "expired-token-trigger-401",
      mcpSecretContext({ serverId: server.id, userId: state.currentUser!.id })
    );

    const rotatedCall = await callMcpTool(
      staleConfig,
      "list_issues",
      {},
      {
        allowStdio: false,
        globalKillSwitch: false,
      }
    );
    expect(rotatedCall.content?.[0]).toMatchObject({
      text: expect.stringContaining("Bearer lin_oauth_access_rotated"),
    });
    // Vérifie que le nouveau access_token et le nouveau refresh_token ont été persistés
    const refreshedDescriptors = await loadMcpSecretDescriptors({
      serverId: server.id,
      userId: state.currentUser!.id,
    });
    expect(refreshedDescriptors.find((d) => d.key === "token")?.value).toBe(
      "lin_oauth_access_rotated"
    );
    expect(
      refreshedDescriptors.find((d) => d.key === "refresh_token")?.value
    ).toBe("lin_oauth_refresh_rotated");

    // 5. Révocation : RFC 7009 + purge coffre + désactivation serveur
    const revokeRes = await revokePost(
      new Request(`https://mai.test/api/mcp/${server.id}/oauth/revoke`, {
        headers: { origin: "https://mai.test" },
        method: "POST",
      }),
      { params: Promise.resolve({ id: server.id }) }
    );
    expect(revokeRes.status).toBe(200);
    const revokeJson = (await revokeRes.json()) as {
      oauthStatus: { connected: boolean };
      revokedUpstream: boolean;
      success: boolean;
    };
    expect(revokeJson.success).toBe(true);
    expect(revokeJson.revokedUpstream).toBe(true);
    expect(revokeJson.oauthStatus.connected).toBe(false);
    expect(server.isEnabled).toBe(false);
    expect(state.secrets).toHaveLength(0);
  });

  it("prend aussi en charge Sentry OAuth en lecture seule et refuse les templates OAuth non câblés", async () => {
    state.fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/.well-known/oauth-protected-resource")) {
        return { ok: false, status: 404, text: "" };
      }
      if (
        url === "https://mcp.sentry.dev/.well-known/oauth-authorization-server"
      ) {
        return {
          ok: true,
          status: 200,
          text: JSON.stringify({
            authorization_endpoint: "https://mcp.sentry.dev/oauth/authorize",
            code_challenge_methods_supported: ["S256"],
            registration_endpoint: "https://mcp.sentry.dev/oauth/register",
            token_endpoint: "https://mcp.sentry.dev/oauth/token",
          }),
        };
      }
      if (url === "https://mcp.sentry.dev/oauth/register") {
        return {
          ok: true,
          status: 201,
          text: JSON.stringify({ client_id: "dcr-sentry-client" }),
        };
      }
      return { ok: false, status: 404, text: "" };
    });

    const { GET: connectGet } = await import(
      "@/app/(chat)/api/mcp/templates/[templateId]/oauth/connect/route"
    );

    const sentryRes = await connectGet(
      new NextRequest(
        "https://mai.test/api/mcp/templates/sentry/oauth/connect",
        { headers: { host: "mai.test", "x-forwarded-proto": "https" } }
      ),
      { params: Promise.resolve({ templateId: "sentry" }) }
    );
    expect(sentryRes.status).toBe(307);
    expect(sentryRes.headers.get("location")).toContain(
      "https://mcp.sentry.dev/oauth/authorize"
    );

    // Un modèle non câblé/non-OAuth doit être refusé proprement sans état actif.
    const { installMcpTemplate } = await import("@/lib/mcp-templates/install");
    const nonOAuth = await installMcpTemplate({
      templateId: "notion",
      tier: "free",
      userId: state.currentUser!.id,
    });
    expect(nonOAuth.ok).toBe(false);
  });

  it("refuse tout callback d'un autre utilisateur ou sur refus fournisseur sans jamais activer le serveur", async () => {
    installLinearProviderResponses();
    const { GET: connectGet } = await import(
      "@/app/(chat)/api/mcp/templates/[templateId]/oauth/connect/route"
    );
    const { GET: callbackGet } = await import(
      "@/app/(chat)/api/mcp/templates/[templateId]/oauth/callback/route"
    );

    const connectRes = await connectGet(
      new NextRequest(
        "https://mai.test/api/mcp/templates/linear/oauth/connect",
        { headers: { host: "mai.test", "x-forwarded-proto": "https" } }
      ),
      { params: Promise.resolve({ templateId: "linear" }) }
    );
    const stateParam = new URL(
      connectRes.headers.get("location")!
    ).searchParams.get("state")!;
    const cookieVal = (connectRes as NextResponse).cookies.get(
      "mai_oauth_nonce-mcp-template"
    )!.value;

    // 1. Autre utilisateur authentifié -> HTTP 403 strict
    state.currentUser = {
      email: "bob@example.com",
      id: "22222222-2222-4222-8222-222222222222",
      tier: "free",
    };
    const crossUserUrl = new URL(
      "https://mai.test/api/mcp/templates/linear/oauth/callback"
    );
    crossUserUrl.searchParams.set("code", "auth-code-xyz");
    crossUserUrl.searchParams.set("state", stateParam);
    const crossUserRes = await callbackGet(
      new NextRequest(crossUserUrl, {
        headers: {
          cookie: `mai_oauth_nonce-mcp-template=${cookieVal}`,
          host: "mai.test",
          "x-forwarded-proto": "https",
        },
      }),
      { params: Promise.resolve({ templateId: "linear" }) }
    );
    expect(crossUserRes.status).toBe(403);
    expect(state.servers).toHaveLength(0);

    // 2. Même utilisateur mais fournisseur retourne access_denied -> erreur explicite, aucun serveur créé
    state.currentUser = {
      email: "alice@example.com",
      id: "11111111-1111-4111-8111-111111111111",
      tier: "free",
    };
    const deniedUrl = new URL(
      "https://mai.test/api/mcp/templates/linear/oauth/callback"
    );
    deniedUrl.searchParams.set("error", "access_denied");
    deniedUrl.searchParams.set("state", stateParam);
    const deniedRes = await callbackGet(
      new NextRequest(deniedUrl, {
        headers: {
          cookie: `mai_oauth_nonce-mcp-template=${cookieVal}`,
          host: "mai.test",
          "x-forwarded-proto": "https",
        },
      }),
      { params: Promise.resolve({ templateId: "linear" }) }
    );
    expect(deniedRes.status).toBe(307);
    expect(
      new URL(deniedRes.headers.get("location")!).searchParams.get("error")
    ).toContain("refusée");
    expect(state.servers).toHaveLength(0);
    expect(state.secrets).toHaveLength(0);
  });

  it("échoue fail-closed si MCP_ENCRYPTION_KEY est absente (aucun repli DATABASE_URL)", async () => {
    delete process.env.MCP_ENCRYPTION_KEY;
    process.env.DATABASE_URL =
      "postgres://user:pass@localhost:5432/db_should_not_be_used_as_key";

    const { GET: connectGet } = await import(
      "@/app/(chat)/api/mcp/templates/[templateId]/oauth/connect/route"
    );
    const res = await connectGet(
      new NextRequest(
        "https://mai.test/api/mcp/templates/linear/oauth/connect",
        { headers: { host: "mai.test", "x-forwarded-proto": "https" } }
      ),
      { params: Promise.resolve({ templateId: "linear" }) }
    );
    expect(res.status).toBe(503);
    const body = (await res.json()) as { message: string };
    expect(body.message).toContain(
      "La connexion sécurisée est momentanément indisponible"
    );
  });

  it("désactive le serveur et purge les jetons si le rafraîchissement OAuth échoue (invalid_grant)", async () => {
    const { encrypt } = await import("@/lib/mcp/encryption");
    const { ensureFreshMcpOAuthAccessToken } = await import("@/lib/mcp/oauth");
    const serverId = "srv-expired";
    state.servers.push({
      args: [],
      authConfig: {},
      authType: "oauth2",
      avgLatencyMs: 0,
      callCount: 0,
      command: null,
      createdAt: new Date(),
      description: "",
      env: {},
      headers: {},
      icon: "target",
      id: serverId,
      isEnabled: true,
      lastCallAt: null,
      lastSyncAt: null,
      name: "Linear",
      rateLimitPerMin: 60,
      requireApproval: "write_only",
      templateId: "linear",
      timeoutMs: 20_000,
      toolOverrides: {},
      toolsCache: [],
      transport: "http",
      updatedAt: new Date(),
      uptimeStatus: "online",
      url: "https://mcp.linear.app/mcp",
      userId: state.currentUser!.id,
    });
    const ctx = mcpSecretContext({
      serverId,
      userId: state.currentUser!.id,
    });
    state.secrets.push(
      {
        encryptedValue: encrypt("expired-access", ctx),
        key: "token",
        kind: "auth",
        serverId,
        userId: state.currentUser!.id,
      },
      {
        encryptedValue: encrypt("revoked-refresh", ctx),
        key: "refresh_token",
        kind: "auth",
        serverId,
        userId: state.currentUser!.id,
      },
      {
        encryptedValue: encrypt(
          new Date(Date.now() - 10_000).toISOString(),
          ctx
        ),
        key: "oauth_expires_at",
        kind: "auth",
        serverId,
        userId: state.currentUser!.id,
      },
      {
        encryptedValue: encrypt("https://mcp.linear.app/token", ctx),
        key: "oauth_token_endpoint",
        kind: "auth",
        serverId,
        userId: state.currentUser!.id,
      },
      {
        encryptedValue: encrypt("dcr-linear-client-123", ctx),
        key: "oauth_client_id",
        kind: "auth",
        serverId,
        userId: state.currentUser!.id,
      }
    );

    state.fetchMock.mockResolvedValue({
      error: "invalid_grant",
      ok: false,
      status: 400,
      text: JSON.stringify({ error: "invalid_grant" }),
    });

    const res = await ensureFreshMcpOAuthAccessToken({
      serverId,
      userId: state.currentUser!.id,
    });
    expect(res.ok).toBe(false);
    expect(state.servers[0]!.isEnabled).toBe(false);
    expect(state.secrets.some((s) => s.key === "token")).toBe(false);
    expect(state.secrets.some((s) => s.key === "refresh_token")).toBe(false);
  });
});
