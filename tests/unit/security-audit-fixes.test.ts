import { createECDH, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("F1 — May read_url utilise safeFetchText et wrapUntrustedContent", () => {
  it("remplace fetch brut par safeFetchText borné et encadre le contenu", () => {
    const src = readFileSync(join(process.cwd(), "lib/may/runtime.ts"), "utf8");
    expect(src).toContain("safeFetchText");
    expect(src).toContain("maxRedirects: 3");
    expect(src).toContain("MAY_READ_URL_MAX_BYTES = 500_000");
    expect(src).toContain("wrapUntrustedContent");
    expect(src).not.toContain('redirect: "follow"');
  });
});

describe("F2 & F3 — POST /api/plan valide le catalogue et l'accès projet", () => {
  const saveChatMock = vi.fn(async () => undefined);
  const saveMessagesMock = vi.fn(async () => undefined);
  const getLanguageModelMock = vi.fn(() => ({}) as never);
  const getProjectAccessMock = vi.fn(async () => null);
  const fetchUserModelsMock = vi.fn(async () => [
    {
      fournisseur: "openrouter",
      id: "mai-2-mini",
      isFree: true,
      name: "mAI-2 Mini",
    },
  ]);

  beforeEach(() => {
    vi.resetModules();
    saveChatMock.mockClear();
    saveMessagesMock.mockClear();
    getLanguageModelMock.mockClear();
    getProjectAccessMock.mockClear();
    fetchUserModelsMock.mockClear();

    vi.doMock("@/lib/security/origine-confiance", () => ({
      refuserMutationCrossOrigin: () => null,
    }));
    vi.doMock("@/lib/auth/plan-guard", () => ({
      planGuardResponse: () => new Response("denied", { status: 403 }),
      requireAuthenticatedTier: async () => ({
        allowed: true,
        tier: "free",
        user: { email: "free@example.com", id: "u-free", tier: "free" },
      }),
    }));
    vi.doMock("@/lib/auth/session", () => ({
      getMaiSessionToken: async () => "tok-1",
    }));
    vi.doMock("@/lib/chat/auth", () => ({
      enforceChatRateLimit: async () => undefined,
      reserveWeeklyTokenQuota: async () => ({
        markCommitted: vi.fn(),
        release: vi.fn(async () => undefined),
        reservedTokens: 1024,
        response: null,
      }),
    }));
    vi.doMock("@/lib/ai/models.server", () => ({
      fetchUserModels: fetchUserModelsMock,
    }));
    vi.doMock("@/lib/ai/providers", () => ({
      getLanguageModel: getLanguageModelMock,
      resolveTierCompatibleModelId: (id: string) => id,
    }));
    vi.doMock("@/lib/projects/access", () => ({
      getProjectAccess: getProjectAccessMock,
    }));
    vi.doMock("@/lib/db/queries", () => ({
      recordTokenUsage: vi.fn(async () => undefined),
      saveChat: saveChatMock,
      saveMessages: saveMessagesMock,
    }));
    vi.doMock("@/lib/db/queries/connection", () => ({
      getDb: () => ({}),
    }));
    vi.doMock("@/lib/db/queries/users", () => ({
      getUserPreferences: async () => null,
    }));
    vi.doMock("@/lib/chat/memory", () => ({
      buildMemoryContext: async () => ({}),
      joinMemoryBlocks: () => "",
    }));
    vi.doMock("@/lib/tools-platform/registry", () => ({
      resolveAuthorizedAppTools: async () => [],
    }));
  });

  it("refuse un modelId absent du catalogue du compte (403)", async () => {
    const { POST } = await import("@/app/(chat)/api/plan/route");
    const res = await POST(
      new Request("http://localhost/api/plan", {
        body: JSON.stringify({
          modelId: "anthropic/claude-opus-4",
          prompt: "Écris un plan.",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );
    expect(res.status).toBe(403);
    expect(getLanguageModelMock).not.toHaveBeenCalled();
    expect(saveChatMock).not.toHaveBeenCalled();
  });

  it("refuse le rattachement à un projet étranger (non-membre + projectId existant)", async () => {
    const { POST } = await import("@/app/(chat)/api/plan/route");
    const res = await POST(
      new Request("http://localhost/api/plan", {
        body: JSON.stringify({
          modelId: "mai-2-mini",
          projectId: "11111111-1111-4111-8111-111111111111",
          prompt: "Écris un plan.",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );
    expect(res.status).toBe(403);
    expect(getProjectAccessMock).toHaveBeenCalledWith({
      projectId: "11111111-1111-4111-8111-111111111111",
      userEmail: "free@example.com",
      userId: "u-free",
    });
    expect(saveChatMock).not.toHaveBeenCalled();
  });
});

describe("F4 — Support désactive la correspondance e-mail hors CHAT_OWNER_LEGACY_MATCH", () => {
  const ORIGINAL = process.env.CHAT_OWNER_LEGACY_MATCH;

  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.CHAT_OWNER_LEGACY_MATCH;
    else process.env.CHAT_OWNER_LEGACY_MATCH = ORIGINAL;
  });

  it("passe allowLegacy=false dans les requêtes SQL de liste/stats/dashboard par défaut", async () => {
    delete process.env.CHAT_OWNER_LEGACY_MATCH;
    const { createSupportService, supportOwnerLegacyAllowed } = await import(
      "@/lib/support/core"
    );
    const actor = {
      email: "new-owner@example.com",
      id: "u-new",
      isAdmin: false,
      name: "New",
      tier: "Free",
    };
    expect(supportOwnerLegacyAllowed(actor)).toBe(false);

    const capturedValues: unknown[][] = [];
    const sql = async (strings: TemplateStringsArray, ...values: unknown[]) => {
      if (strings.join("?").includes("support_tickets")) {
        capturedValues.push(values);
      }
      return [];
    };

    const service = createSupportService({
      actor,
      adminEmail: null,
      appUrl: "https://m-ai.fr",
      buildAttachmentUrl: (id) => `/api/support/download?id=${id}`,
      sql,
    });

    await service.getTicketsList({});
    await service.getSupportDashboardData();
    await service.getSupportStats();

    expect(capturedValues.length).toBeGreaterThanOrEqual(5);
    for (const values of capturedValues) {
      expect(values).toContain(false);
    }
  });
});

describe("F5 — GET /api/settings vérifie la session avant de servir le cache", () => {
  it("refuse (401) un jeton révoqué même si le cache contient une entrée", async () => {
    vi.resetModules();
    const { setCachedSettings, getCachedSettings } = await import(
      "@/lib/account/settings-cache"
    );
    setCachedSettings("revoked-token", {
      user: { email: "victim@example.com", id: "u-1" },
    } as never);

    vi.doMock("@/lib/auth/session", () => ({
      getMaiSessionToken: async () => "revoked-token",
      getMaiUser: async () => null,
      invalidateMaiUserCache: vi.fn(),
    }));
    vi.doMock("@/lib/account/usage", () => ({
      fetchUsageBundle: vi.fn(),
    }));

    const { GET } = await import("@/app/(chat)/api/settings/route");
    const req = new Request("http://localhost/api/settings");
    const res = await GET(req as never);
    expect(res.status).toBe(401);
    expect(getCachedSettings("revoked-token")).toBeNull();
  });
});

describe("F6 — Web Push refuse les hôtes résolvant vers une adresse privée", () => {
  const ORIG_PUB = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const ORIG_PRIV = process.env.VAPID_PRIVATE_KEY;
  const ORIG_MCP = process.env.MCP_ENCRYPTION_KEY;

  beforeEach(() => {
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = ecdh
      .getPublicKey()
      .toString("base64url");
    process.env.VAPID_PRIVATE_KEY = ecdh.getPrivateKey().toString("base64url");
    process.env.MCP_ENCRYPTION_KEY =
      "cle-maitresse-push-test-minimum-32-octets!!";
  });

  afterEach(() => {
    if (ORIG_PUB === undefined) delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    else process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = ORIG_PUB;
    if (ORIG_PRIV === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = ORIG_PRIV;
    if (ORIG_MCP === undefined) delete process.env.MCP_ENCRYPTION_KEY;
    else process.env.MCP_ENCRYPTION_KEY = ORIG_MCP;
    vi.restoreAllMocks();
  });

  it("bloque un endpoint public qui résout vers 127.0.0.1 avant l'envoi", async () => {
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    const { encrypt } = await import("@/lib/mcp/encryption");
    const encryptedKeys = encrypt(
      JSON.stringify({
        auth: randomBytes(16).toString("base64url"),
        p256dh: ecdh.getPublicKey().toString("base64url"),
      }),
      "push-sub:user-ssrf"
    );

    vi.resetModules();
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: async () => ({
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [
                {
                  disabledAt: null,
                  endpoint: "https://evil-rebinding.example/push",
                  id: "sub-ssrf",
                  keysEncrypted: encryptedKeys,
                  userId: "user-ssrf",
                },
              ],
            }),
          }),
        }),
      }),
    }));

    const { sendWebPushToUser } = await import("@/lib/notifications/push");
    const fetchMock = vi.fn(async () => new Response(null, { status: 201 }));
    const res = await sendWebPushToUser({
      fetchImpl: fetchMock as unknown as typeof fetch,
      resolver: async () => ["127.0.0.1"],
      title: "Test",
      userId: "user-ssrf",
    });

    expect(res.failed).toBe(1);
    expect(res.sent).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("F7 — Cycle de publication des Community Apps", () => {
  it("promeut publishedVersion sans élargissement et conserve publishedVersion pendant la revue avec élargissement", async () => {
    vi.resetModules();
    const updatedAppPayloads: Record<string, unknown>[] = [];
    const updatedInstallPayloads: Record<string, unknown>[] = [];

    const makeManifest = (version: string, permissions: string[]) => ({
      auth: { kind: "none" as const, scopes: [] },
      author: "Auteur",
      category: "outils",
      description: "Une application de test complète.",
      environments: ["cloud" as const],
      icon: { name: "Puzzle", type: "lucide" as const },
      id: "community:app-1",
      kind: "community" as const,
      manifestVersion: "1.0.0",
      minTier: "free" as const,
      name: "App Test",
      network: { hosts: [], maxTimeoutMs: 10_000, rateLimitPerMin: 30 },
      permissions,
      settingsSchema: [],
      slug: "app-test",
      supportedModes: ["chat" as const],
      tags: [],
      tools: [],
      ui: { mode: "none" as const },
      version,
    });

    const appState = {
      id: "app-1",
      latestVersion: "1.0.0",
      ownerUserId: "owner-1",
      pendingVersion: null as string | null,
      publishedVersion: "1.0.0",
      reviewStatus: "published" as const,
      visibility: "public" as const,
    };

    const versions: Record<string, unknown> = {
      "1.0.0": { manifest: makeManifest("1.0.0", ["read"]) },
    };

    let selectCount = 0;
    const mockDb = {
      insert: () => ({
        values: async (val: Record<string, unknown>) => {
          versions[String(val.version)] = { manifest: val.manifest };
        },
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => {
              selectCount += 1;
              if (selectCount % 2 === 1) return [{ ...appState }];
              return [versions[appState.publishedVersion]];
            },
          }),
        }),
      }),
      update: () => ({
        set: (payload: Record<string, unknown>) => ({
          where: () => {
            if (
              "installedVersion" in payload ||
              "pendingUpdateVersion" in payload
            ) {
              updatedInstallPayloads.push(payload);
              return Promise.resolve([]);
            }
            updatedAppPayloads.push(payload);
            Object.assign(appState, payload);
            return { returning: async () => [{ ...appState }] };
          },
        }),
      }),
    };

    vi.doMock("@/lib/db/queries/connection", () => ({
      getDb: () => mockDb,
    }));

    const { publishNewCommunityAppVersion, reviewCommunityApp } = await import(
      "@/lib/tools-platform/community-store"
    );

    // 1. Mise à jour sans élargissement : publishedVersion avance avec installedVersion
    await publishNewCommunityAppVersion({
      appId: "app-1",
      manifest: makeManifest("1.0.1", ["read"]),
      ownerUserId: "owner-1",
    });
    expect(updatedAppPayloads[0]).toMatchObject({
      latestVersion: "1.0.1",
      pendingVersion: null,
      publishedVersion: "1.0.1",
      reviewStatus: "published",
    });
    expect(updatedInstallPayloads[0]).toMatchObject({
      installedVersion: "1.0.1",
      pendingUpdateVersion: null,
    });

    // 2. Mise à jour avec élargissement : publishedVersion reste à 1.0.1 et reviewStatus reste published
    await publishNewCommunityAppVersion({
      appId: "app-1",
      manifest: makeManifest("2.0.0", ["read", "network"]),
      ownerUserId: "owner-1",
    });
    expect(updatedAppPayloads[1]).toMatchObject({
      latestVersion: "2.0.0",
      pendingVersion: "2.0.0",
      reviewStatus: "published",
    });
    expect(appState.publishedVersion).toBe("1.0.1");
    expect(updatedInstallPayloads[1]).toMatchObject({
      pendingUpdateVersion: "2.0.0",
    });

    // 3. Rejet de la mise à jour : la version 1.0.1 reste publiée en ligne
    await reviewCommunityApp({
      appId: "app-1",
      decision: "rejected",
      reviewerUserId: "admin-1",
    });
    expect(appState.reviewStatus).toBe("published");
    expect(appState.publishedVersion).toBe("1.0.1");
    expect(appState.pendingVersion).toBeNull();
  });
});

describe("F8 — resolveAdminIdentity reconnaît users.role = 'admin'", () => {
  const ORIG_EMAILS = process.env.MAI_ADMIN_EMAILS;
  const ORIG_IDS = process.env.MAI_ADMIN_USER_IDS;

  beforeEach(() => {
    delete process.env.MAI_ADMIN_EMAILS;
    delete process.env.MAI_ADMIN_USER_IDS;
  });

  afterEach(() => {
    if (ORIG_EMAILS === undefined) delete process.env.MAI_ADMIN_EMAILS;
    else process.env.MAI_ADMIN_EMAILS = ORIG_EMAILS;
    if (ORIG_IDS === undefined) delete process.env.MAI_ADMIN_USER_IDS;
    else process.env.MAI_ADMIN_USER_IDS = ORIG_IDS;
    vi.restoreAllMocks();
  });

  it("accorde l'accès si users.role='admin' en base et échoue fermé sinon", async () => {
    vi.resetModules();
    let dbRole: string | null = "admin";
    vi.doMock("@/lib/db/queries/connection", () => ({
      getRawClient: () => async () => [{ role: dbRole }],
    }));
    const { isResolvedAdminUser } = await import(
      "@/lib/auth/admin-policy.server"
    );

    await expect(
      isResolvedAdminUser({ email: "boss@example.com", userId: "u-boss" })
    ).resolves.toBe(true);

    dbRole = "user";
    await expect(
      isResolvedAdminUser({ email: "regular@example.com", userId: "u-reg" })
    ).resolves.toBe(false);
  });
});
