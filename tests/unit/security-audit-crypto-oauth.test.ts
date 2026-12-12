import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// ── Reproduction F-04 : Multipart borné sans confiance dans Content-Length ────
describe("Reproduction F-04 — Multipart stream borné (chunked 413)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  function oversizedChunkedStream(chunkSize: number, count: number) {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulled >= count) {
          controller.close();
          return;
        }
        pulled += 1;
        controller.enqueue(new Uint8Array(chunkSize).fill(0x61));
      },
    });
    return { getPulls: () => pulled, stream };
  }

  it("support/upload rejette en 413 un multipart chunked > plafond sans tout allouer", {
    timeout: 15_000,
  }, async () => {
    vi.doMock("@/lib/site/session-auth", () => ({
      authenticateSession: vi.fn(async () => ({
        identity: { userId: "user-1" },
        ok: true,
      })),
    }));

    const { POST } = await import("@/app/(chat)/api/site/support/upload/route");

    const { getPulls, stream } = oversizedChunkedStream(1024 * 1024, 15);
    const req = new NextRequest("https://mai.example/api/site/support/upload", {
      body: stream,
      duplex: "half",
      headers: {
        "content-type": "multipart/form-data; boundary=----repro",
      },
      method: "POST",
    } as unknown as ConstructorParameters<typeof NextRequest>[1]);

    const res = await POST(req);
    expect(res.status).toBe(413);
    // Max ~9 Mo + 1 Mo => ne doit pas avoir tiré les 15 chunks (15 Mo)
    expect(getPulls()).toBeLessThan(12);
  });

  it("site/backend rejette en 413 un multipart chunked > 16 Mo sans tout allouer", async () => {
    vi.doMock("@/lib/auth/session", () => ({
      getMaiSessionToken: vi.fn(async () => "jwt-token"),
      removeMaiSessionToken: vi.fn(),
      setMaiSessionToken: vi.fn(),
    }));

    const { POST } = await import(
      "@/app/(chat)/api/site/backend/[...path]/route"
    );

    const { getPulls, stream } = oversizedChunkedStream(2 * 1024 * 1024, 12);
    const req = new NextRequest(
      "https://mai.example/api/site/backend/upload-avatar",
      {
        body: stream,
        duplex: "half",
        headers: {
          "content-type": "multipart/form-data; boundary=----repro",
          host: "mai.example",
          origin: "https://mai.example",
        },
        method: "POST",
      } as unknown as ConstructorParameters<typeof NextRequest>[1]
    );

    const res = await POST(req, {
      params: Promise.resolve({ path: ["upload-avatar"] }),
    });
    expect(res.status).toBe(413);
    expect(getPulls()).toBeLessThan(11);
  });
});

// ── Reproduction F-12 : OAuth callback session binding + nonce signé ──────────
describe("Reproduction F-12 — Callback OAuth plugin lié à la session et nonce signé", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.MCP_ENCRYPTION_KEY = "cle-de-test-chiffrement-oauth-32-oct";
    process.env.APP_URL = "https://mai.example";
  });

  afterEach(() => {
    delete process.env.MCP_ENCRYPTION_KEY;
    delete process.env.APP_URL;
    vi.restoreAllMocks();
  });

  it("refuse en 403 un callback initié par A et rejoué dans la session de B", {
    timeout: 15_000,
  }, async () => {
    vi.doMock("@/lib/auth/require-user", () => ({
      requireUser: vi.fn(async () => ({
        user: { id: "user-B", tier: "free" },
        userId: "user-B",
      })),
    }));
    vi.doMock("@/lib/cache/redis-client", () => ({
      getRedisClient: vi.fn(async () => ({
        del: vi.fn(async () => 1),
        isReady: true,
        set: vi.fn(async () => "OK"),
      })),
    }));

    const oauthState = await import("@/lib/plugins/core/oauth-state");
    const nonce = oauthState.newNonce();
    const state = oauthState.sealState({
      i: "plugin-1",
      n: nonce,
      p: "userplugin",
      r: "/tools/plugins/custom/plugin-1",
      u: "user-A",
      x: Date.now() + 60_000,
    });

    const { GET } = await import(
      "@/app/(chat)/api/user-plugins/[id]/callback/route"
    );

    const url = new URL(
      "https://mai.example/api/user-plugins/plugin-1/callback"
    );
    url.searchParams.set("state", state);
    url.searchParams.set("code", "auth-code-123");

    const req = new NextRequest(url, {
      headers: {
        cookie: `${oauthState.stateCookieName("userplugin")}=${nonce}`,
      },
    });

    const res = await GET(req, {
      params: Promise.resolve({ id: "plugin-1" }),
    });
    expect(res.status).toBe(403);
  });

  it("rejette un cookie nonce brut non signé quand la session correspond à A", async () => {
    const oauthState = await import("@/lib/plugins/core/oauth-state");
    expect(typeof oauthState.sealNonceCookie).toBe("function");
    expect(typeof oauthState.openNonceCookie).toBe("function");

    const nonce = oauthState.newNonce();
    expect(
      oauthState.openNonceCookie(nonce, {
        pluginId: "plugin-1",
        provider: "userplugin",
        userId: "user-A",
      })
    ).toBeNull();

    const sealed = oauthState.sealNonceCookie({
      nonce,
      pluginId: "plugin-1",
      provider: "userplugin",
      userId: "user-A",
    });
    expect(
      oauthState.openNonceCookie(sealed, {
        pluginId: "plugin-1",
        provider: "userplugin",
        userId: "user-A",
      })
    ).toBe(nonce);
    expect(
      oauthState.openNonceCookie(sealed, {
        pluginId: "plugin-1",
        provider: "userplugin",
        userId: "user-B",
      })
    ).toBeNull();
  });
});

// ── Tests S-08 : Garde origineConfiance sur MCP / intégrations / plugins ──────
describe("S-08 — Garde origineConfiance sur mutations MCP, intégrations et plugins", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("rejette en 403 un POST avec Origin non approuvé sur /api/mcp, /api/mcp/test et /api/integration/[provider]/token", async () => {
    const mcpRoute = await import("@/app/(chat)/api/mcp/route");
    const mcpTestRoute = await import("@/app/(chat)/api/mcp/test/route");
    const tokenRoute = await import(
      "@/app/(chat)/api/integration/[provider]/token/route"
    );

    const headers = {
      "content-type": "application/json",
      origin: "https://sub.evil.example",
    };

    const r1 = await mcpRoute.POST(
      new NextRequest("https://mai.example/api/mcp", {
        body: JSON.stringify({ name: "x" }),
        headers,
        method: "POST",
      })
    );
    expect(r1.status).toBe(403);

    const r2 = await mcpTestRoute.POST(
      new NextRequest("https://mai.example/api/mcp/test", {
        body: JSON.stringify({ url: "https://mcp.example" }),
        headers,
        method: "POST",
      })
    );
    expect(r2.status).toBe(403);

    const r3 = await tokenRoute.POST(
      new NextRequest("https://mai.example/api/integration/vercel/token", {
        body: JSON.stringify({ token: "secret" }),
        headers,
        method: "POST",
      }),
      { params: Promise.resolve({ provider: "vercel" }) }
    );
    expect(r3.status).toBe(403);
  });

  it("rejette en 403 un GET cross-site sur /api/user-plugins/[id]/connect", async () => {
    const connectRoute = await import(
      "@/app/(chat)/api/user-plugins/[id]/connect/route"
    );
    const res = await connectRoute.GET(
      new NextRequest("https://mai.example/api/user-plugins/p1/connect", {
        headers: { "sec-fetch-site": "cross-site" },
      }),
      { params: Promise.resolve({ id: "p1" }) }
    );
    expect(res.status).toBe(403);
  });
});

// ── Reproduction F-13 : Secrets de plugins chiffrés avec AAD plugin+user ──────
describe("Reproduction F-13 — AAD contextuel sur secrets de plugins", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.MCP_ENCRYPTION_KEY = "cle-de-test-chiffrement-oauth-32-oct";
  });

  afterEach(() => {
    delete process.env.MCP_ENCRYPTION_KEY;
    vi.restoreAllMocks();
  });

  it("chiffre avec pluginSecretContext et empêche le déchiffrement sous user-2", async () => {
    const storedSecrets: Array<{
      encryptedValue: string;
      key: string;
      kind: string;
      pluginId: string;
      userId: string;
    }> = [];

    vi.doMock("@/lib/db/queries", async () => {
      const schema = await import("@/lib/db/schema");
      return {
        createMcpServer: vi.fn(),
        deleteMcpServer: vi.fn(),
        getDb: async () => ({
          delete: () => ({ where: async () => undefined }),
          insert: () => ({
            values: (val: any) => {
              storedSecrets.push(val);
              return {
                onConflictDoUpdate: async () => undefined,
                returning: async () => [val],
              };
            },
          }),
          select: () => ({
            from: (table: unknown) => ({
              where: () => ({
                limit: async () =>
                  table === schema.userPluginSecret ? storedSecrets : [],
              }),
            }),
          }),
          update: () => ({
            set: () => ({ where: async () => undefined }),
          }),
        }),
        updateMcpServer: vi.fn(),
      };
    });

    const { storeOauthAccessToken } = await import(
      "@/lib/plugins/core/user-plugin-store"
    );
    const { decrypt, pluginSecretContext } = await import(
      "@/lib/mcp/encryption"
    );

    await storeOauthAccessToken({
      accessToken: "oauth-secret-user-1",
      accountLabel: "User 1",
      pluginId: "plugin-A",
      userId: "user-1",
    });

    expect(storedSecrets).toHaveLength(1);
    const cipher = storedSecrets[0].encryptedValue;

    // Doit être déchiffrable avec le contexte exact (plugin-A, user-1)
    expect(
      decrypt(
        cipher,
        pluginSecretContext({ pluginId: "plugin-A", userId: "user-1" })
      )
    ).toBe("oauth-secret-user-1");

    // Doit échouer sous user-2 ou plugin-B
    expect(
      decrypt(
        cipher,
        pluginSecretContext({ pluginId: "plugin-A", userId: "user-2" })
      )
    ).toBe("");
    expect(
      decrypt(
        cipher,
        pluginSecretContext({ pluginId: "plugin-B", userId: "user-1" })
      )
    ).toBe("");
  });
});

// ── Reproduction F-14 : Ré-encodage auto intégrations au format contextuel ────
describe("Reproduction F-14 — Migration auto contexte global -> contextuel", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.MCP_ENCRYPTION_KEY = "cle-de-test-chiffrement-oauth-32-oct";
  });

  afterEach(() => {
    delete process.env.MCP_ENCRYPTION_KEY;
    vi.restoreAllMocks();
  });

  it("ré-encode et persiste au format contextuel lors de la lecture d'un jeton global", async () => {
    const {
      DEFAULT_ENCRYPTION_CONTEXT,
      decrypt,
      encrypt,
      integrationSecretContext,
    } = await import("@/lib/mcp/encryption");

    const globalCipher = encrypt(
      "legacy-access-token",
      DEFAULT_ENCRYPTION_CONTEXT
    );
    const persistedUpdates: Record<string, unknown>[] = [];

    vi.doMock("@/lib/db/queries", () => ({
      getDb: async () => ({
        update: () => ({
          set: (patch: Record<string, unknown>) => {
            persistedUpdates.push(patch);
            return {
              where: () => ({
                returning: async () => [{ id: "conn-1" }],
              }),
            };
          },
        }),
      }),
    }));

    const { readAccessToken } = await import("@/lib/integrations/repository");
    const plain = await readAccessToken({
      accessToken: globalCipher,
      accountEmail: null,
      accountLabel: null,
      createdAt: new Date(),
      expiresAt: null,
      id: "conn-1",
      isPrimary: true,
      lastRefreshedAt: null,
      provider: "github",
      providerAccountId: "acct-1",
      refreshToken: null,
      revokedAt: null,
      scopes: "",
      updatedAt: new Date(),
      userId: "user-1",
    });

    expect(plain).toBe("legacy-access-token");
    expect(persistedUpdates.length).toBeGreaterThanOrEqual(1);
    const migratedCipher = String(persistedUpdates[0].accessToken ?? "");
    expect(migratedCipher).not.toBe(globalCipher);
    expect(
      decrypt(
        migratedCipher,
        integrationSecretContext({ provider: "github", userId: "user-1" })
      )
    ).toBe("legacy-access-token");
  });
});
