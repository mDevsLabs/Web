// Contrat d'activation d'un plugin OAuth (BUG-U03).
//
// `PATCH /api/user-plugins/[id]` acceptait `enabled: true` sans jeton, alors
// que `readUserOauthResource` refuse ensuite tout appel : l'interface affichait
// « Activé » sur un plugin inutilisable. Le store refuse désormais l'activation
// et la route répond 409 avec le code `OAUTH_CONNECTION_REQUIRED`.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { errorResponse } from "@/lib/api/error-response";

const state = vi.hoisted(() => ({
  fetchCalls: 0,
  plugin: null as Record<string, unknown> | null,
  secrets: [] as {
    encryptedValue: string;
    key: string;
    pluginId: string;
  }[],
  updates: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/db/queries", async () => {
  const schema = await import("@/lib/db/schema");
  const rowsFor = (table: unknown) => {
    if (table === schema.userPlugin) {
      return state.plugin ? [state.plugin] : [];
    }
    if (table === schema.userPluginSecret) {
      return state.secrets;
    }
    return [];
  };
  const chain = (rows: unknown[]) =>
    Object.assign(Promise.resolve(rows), { limit: async () => rows });
  return {
    createMcpServer: vi.fn(),
    deleteMcpServer: vi.fn(async () => undefined),
    getDb: async () => ({
      delete: () => ({ where: async () => undefined }),
      insert: () => ({
        values: () => ({
          onConflictDoUpdate: async () => undefined,
          returning: async () => [],
        }),
      }),
      select: () => ({
        from: (table: unknown) => ({ where: () => chain(rowsFor(table)) }),
      }),
      update: () => ({
        set: (patch: Record<string, unknown>) => {
          state.updates.push(patch);
          // Le faux store reflète la modification, comme le ferait Postgres.
          state.plugin = state.plugin ? { ...state.plugin, ...patch } : null;
          return { where: async () => undefined };
        },
      }),
    }),
    updateMcpServer: vi.fn(async () => undefined),
  };
});

vi.mock("@/lib/mcp/encryption", () => ({
  decrypt: (value: string) => value,
  decryptWithLegacyContextInfo: (value: string) => ({
    plain: value,
    usedFallbackContext: false,
  }),
  encrypt: (value: string) => value,
  isEncryptionConfigured: () => true,
  needsReencrypt: () => false,
  pluginSecretContext: ({
    pluginId,
    userId,
  }: {
    pluginId: string;
    userId: string;
  }) => `plugin:${pluginId}:${userId}`,
}));

vi.mock("@/lib/mcp/secrets-write", () => ({
  persistInlineMcpSecrets: vi.fn(async () => undefined),
}));

vi.mock("@/lib/web/ssrf", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/web/ssrf")>();
  return {
    ...actual,
    validateAndResolveUrl: vi.fn(async (raw: string) => ({
      host: { addresses: ["93.184.216.34"], url: new URL(raw) },
    })),
  };
});

vi.mock("@/lib/web/safe-fetch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/web/safe-fetch")>();
  return {
    ...actual,
    safeFetchText: vi.fn(async (url: string) => {
      state.fetchCalls += 1;
      const text = JSON.stringify({ hello: "monde" });
      return {
        bytes: Buffer.byteLength(text, "utf8"),
        contentType: "application/json",
        finalUrl: url,
        ok: true as const,
        status: 200,
        text,
        truncated: false,
      };
    }),
  };
});

const {
  OAuthConnectionRequiredError,
  readUserOauthResource,
  updateUserPlugin,
} = await import("@/lib/plugins/core/user-plugin-store");

function oauthRow(overrides: Record<string, unknown> = {}) {
  return {
    apiBaseUrl: "https://api.exemple.com",
    authType: null,
    authorizeUrl: "https://auth.exemple.com/authorize",
    clientId: "client-1",
    connectedAccount: null,
    description: "",
    hosts: ["api.exemple.com"],
    icon: "Puzzle",
    id: "plugin-1",
    isEnabled: false,
    kind: "oauth",
    mcpServerId: null,
    name: "Exemple",
    rateLimitPerMin: 60,
    requireApproval: "write_only",
    scopes: "",
    tokenUrl: "https://auth.exemple.com/token",
    transport: null,
    url: null,
    userId: "user-1",
    version: "1.0.0",
    ...overrides,
  };
}

beforeEach(() => {
  state.fetchCalls = 0;
  state.plugin = oauthRow();
  state.secrets = [];
  state.updates = [];
});

describe("activation d'un plugin OAuth", () => {
  it("refuse l'activation tant qu'aucun jeton n'est stocké", async () => {
    await expect(
      updateUserPlugin("user-1", "plugin-1", { isEnabled: true })
    ).rejects.toBeInstanceOf(OAuthConnectionRequiredError);
    expect(state.updates).toHaveLength(0);
    expect(state.fetchCalls).toBe(0);
  });

  it("accepte l'activation quand le jeton existe", async () => {
    state.secrets = [
      {
        encryptedValue: "jeton",
        key: "access_token",
        pluginId: "plugin-1",
      },
    ];

    const view = await updateUserPlugin("user-1", "plugin-1", {
      isEnabled: true,
    });

    expect(view?.isEnabled).toBe(true);
    expect(view?.connected).toBe(true);
    expect(state.updates).toHaveLength(1);
  });

  it("n'exige aucun jeton pour une simple modification de libellé", async () => {
    await expect(
      updateUserPlugin("user-1", "plugin-1", { name: "Autre nom" })
    ).resolves.toMatchObject({ name: "Autre nom" });
  });
});

describe("readUserOauthResource suit le même contrat", () => {
  it("refuse un plugin activé sans jeton, ce qui justifie la garde d'activation", async () => {
    state.plugin = oauthRow({ isEnabled: true });

    const result = await readUserOauthResource({
      path: "/rapport",
      pluginId: "plugin-1",
      userId: "user-1",
    });

    expect(result).toMatchObject({
      error: expect.stringContaining("n'est pas connecté"),
    });
    expect(state.fetchCalls).toBe(0);
  });

  it("appelle l'API du plugin dès qu'un jeton est stocké", async () => {
    state.plugin = oauthRow({ isEnabled: true });
    state.secrets = [
      {
        encryptedValue: "jeton",
        key: "access_token",
        pluginId: "plugin-1",
      },
    ];

    const result = await readUserOauthResource({
      path: "/rapport",
      pluginId: "plugin-1",
      userId: "user-1",
    });

    expect(result).toMatchObject({
      plugin: "Exemple",
      result: { hello: "monde" },
    });
    expect(state.fetchCalls).toBe(1);
  });
});

describe("réponse HTTP du refus", () => {
  it("porte le statut 409 et le code explicite OAUTH_CONNECTION_REQUIRED", async () => {
    const response = errorResponse("OAUTH_CONNECTION_REQUIRED", {
      message: "Le plugin n'est pas connecté.",
    });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      code: "OAUTH_CONNECTION_REQUIRED",
      message: "Le plugin n'est pas connecté.",
      status: 409,
    });
  });
});
