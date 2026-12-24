import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireCodeBearerUser,
  mockEnforceChatRateLimit,
  mockEnforceApiRateLimit,
  mockGetPluginInstallationsByUserId,
  mockInstallPlugin,
  mockSetPluginEnabled,
  mockUninstallPlugin,
  mockListUserPlugins,
  mockUpdateUserPlugin,
  mockDeleteUserPlugin,
  mockListActiveConnections,
  mockGetMcpServersByUserId,
  mockGetMcpServerById,
  mockUpdateMcpServer,
  mockDeleteMcpServer,
  mockGetUserMcpPrefs,
  mockInstallMcpTemplate,
  mockLoadMcpSecretDescriptors,
  mockUpsertMcpServerSecret,
  mockConnectIntegrationWithToken,
  mockDisconnectIntegrationProvider,
} = vi.hoisted(() => ({
  mockConnectIntegrationWithToken: vi.fn(),
  mockDeleteMcpServer: vi.fn(),
  mockDeleteUserPlugin: vi.fn(),
  mockDisconnectIntegrationProvider: vi.fn(),
  mockEnforceApiRateLimit: vi.fn(),
  mockEnforceChatRateLimit: vi.fn(),
  mockGetMcpServerById: vi.fn(),
  mockGetMcpServersByUserId: vi.fn(),
  mockGetPluginInstallationsByUserId: vi.fn(),
  mockGetUserMcpPrefs: vi.fn(),
  mockInstallMcpTemplate: vi.fn(),
  mockInstallPlugin: vi.fn(),
  mockListActiveConnections: vi.fn(),
  mockListUserPlugins: vi.fn(),
  mockLoadMcpSecretDescriptors: vi.fn(),
  mockRequireCodeBearerUser: vi.fn(),
  mockSetPluginEnabled: vi.fn(),
  mockUninstallPlugin: vi.fn(),
  mockUpdateMcpServer: vi.fn(),
  mockUpdateUserPlugin: vi.fn(),
  mockUpsertMcpServerSecret: vi.fn(),
}));

vi.mock("@/lib/code/auth-bearer", () => ({
  requireCodeBearerUser: mockRequireCodeBearerUser,
}));

vi.mock("@/lib/chat/auth", () => ({
  enforceChatRateLimit: mockEnforceChatRateLimit,
  resolveEffectiveUserTier: vi.fn(async (user: { tier?: string | null }) => ({
    ok: true as const,
    tier: (user?.tier?.toLowerCase() || "free") as
      | "free"
      | "plus"
      | "pro"
      | "max",
  })),
}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforceApiRateLimit: mockEnforceApiRateLimit,
}));

vi.mock("@/lib/db/queries", () => ({
  deleteMcpServer: mockDeleteMcpServer,
  getMcpServerById: mockGetMcpServerById,
  getMcpServersByUserId: mockGetMcpServersByUserId,
  getPluginInstallationsByUserId: mockGetPluginInstallationsByUserId,
  getUserMcpPrefs: mockGetUserMcpPrefs,
  installPlugin: mockInstallPlugin,
  setPluginEnabled: mockSetPluginEnabled,
  uninstallPlugin: mockUninstallPlugin,
  updateMcpServer: mockUpdateMcpServer,
  upsertMcpServerSecret: mockUpsertMcpServerSecret,
}));

vi.mock("@/lib/plugins/core/user-plugin-store", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/plugins/core/user-plugin-store")
  >("@/lib/plugins/core/user-plugin-store");
  return {
    ...actual,
    deleteUserPlugin: mockDeleteUserPlugin,
    listUserPlugins: mockListUserPlugins,
    updateUserPlugin: mockUpdateUserPlugin,
  };
});

vi.mock("@/lib/integrations/repository", () => ({
  listActiveConnections: mockListActiveConnections,
}));

vi.mock("@/lib/integrations/token-connection", () => ({
  connectIntegrationWithToken: mockConnectIntegrationWithToken,
  disconnectIntegrationProvider: mockDisconnectIntegrationProvider,
}));

vi.mock("@/lib/mcp-templates/install", () => ({
  installMcpTemplate: mockInstallMcpTemplate,
}));

vi.mock("@/lib/mcp/secrets-config", () => ({
  isSecretConfigured: (
    descriptors: ReadonlyArray<{ key: string }>,
    key: string
  ) => descriptors.some((d) => d.key === key),
  loadMcpSecretDescriptors: mockLoadMcpSecretDescriptors,
}));

vi.mock("@/lib/mcp/encryption", () => ({
  encrypt: (value: string) => `enc:${value}`,
  isEncryptionConfigured: () => true,
  mcpSecretContext: ({ serverId }: { serverId: string }) => serverId,
}));

import {
  DELETE as deleteMcpRoute,
  PATCH as patchMcpRoute,
} from "@/app/api/code/mcp-templates/[id]/route";
import {
  GET as getMcpTemplatesRoute,
  POST as postMcpTemplatesRoute,
} from "@/app/api/code/mcp-templates/route";
import {
  DELETE as deletePluginRoute,
  PATCH as patchPluginRoute,
} from "@/app/api/code/plugins/[id]/route";
import {
  GET as getPluginsRoute,
  POST as postPluginsRoute,
} from "@/app/api/code/plugins/route";
import { MCP_TEMPLATE_LIST } from "@/lib/mcp-templates/catalog";
import { PLUGIN_MANIFEST_LIST } from "@/lib/plugins/core/catalog";
import {
  MAI_CODE_BUILTIN_PLUGINS,
  MAI_CODE_MCP_TEMPLATES,
} from "../../apps/code/packages/auth/src/catalog.generated";

describe("Routes API mAI Code pour lib/plugins et lib/mcp-templates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireCodeBearerUser.mockResolvedValue({
      ok: true,
      token: "tok-1",
      user: { email: "dev@mai.local", id: "user-1", tier: "pro" },
      userId: "user-1",
    });
    mockEnforceChatRateLimit.mockResolvedValue(undefined);
    mockEnforceApiRateLimit.mockResolvedValue(null);
    mockGetPluginInstallationsByUserId.mockResolvedValue([
      { isEnabled: true, pluginId: "weather", version: "1.2.0" },
    ]);
    mockListUserPlugins.mockResolvedValue([
      {
        connected: true,
        connectedAccount: "dev@mai.local",
        description: "Plugin OAuth interne",
        hasSecret: true,
        hosts: ["api.exemple.com"],
        icon: "Puzzle",
        id: "user-plug-1",
        isEnabled: true,
        kind: "oauth",
        mcpServerId: null,
        name: "Interne",
        tools: [],
        version: "1.0.0",
      },
    ]);
    mockListActiveConnections.mockResolvedValue([
      {
        accountLabel: "octocat",
        isPrimary: true,
        provider: "github",
      },
    ]);
    mockGetMcpServersByUserId.mockResolvedValue([
      {
        authType: "none",
        description: "Documentation Next.js",
        id: "srv-1",
        isEnabled: true,
        name: "Context7",
        templateId: "context7",
        toolsCache: [{ name: "query-docs" }],
        transport: "http",
        uptimeStatus: "online",
      },
    ]);
    mockGetMcpServerById.mockResolvedValue({
      args: [],
      authType: "bearer",
      command: null,
      env: {},
      id: "srv-github",
      isEnabled: false,
      name: "GitHub MCP",
      templateId: "github",
      transport: "http",
    });
    mockGetUserMcpPrefs.mockResolvedValue({
      allowStdio: false,
      globalKillSwitch: false,
    });
    mockLoadMcpSecretDescriptors.mockResolvedValue([]);
  });

  it("refuse les appels sans jeton Bearer", async () => {
    mockRequireCodeBearerUser.mockResolvedValue({
      ok: false,
      response: Response.json({ error: "Non autorisé" }, { status: 401 }),
    });

    const pRes = await getPluginsRoute(
      new Request("https://mai.local/api/code/plugins")
    );
    expect(pRes.status).toBe(401);

    const mRes = await getMcpTemplatesRoute(
      new Request("https://mai.local/api/code/mcp-templates")
    );
    expect(mRes.status).toBe(401);
  });

  it("retourne le catalogue lib/plugins avec statut installé et intégrations sans exposer de secret", async () => {
    const res = await getPluginsRoute(
      new Request("https://mai.local/api/code/plugins")
    );
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.vaultConfigured).toBe(true);
    expect(data.categories.length).toBeGreaterThan(3);
    expect(data.personal).toHaveLength(1);

    const weather = data.catalog.find(
      (p: { id: string }) => p.id === "weather"
    );
    expect(weather).toMatchObject({
      enabled: true,
      id: "weather",
      installed: true,
    });

    const github = data.catalog.find((p: { id: string }) => p.id === "github");
    expect(github.integration).toMatchObject({
      accountLabel: "octocat",
      connected: true,
      providerId: "github",
    });
  });

  it("installe, connecte un jeton, bascule et désinstalle un plugin", async () => {
    mockInstallPlugin.mockResolvedValue(undefined);
    const installRes = await postPluginsRoute(
      new Request("https://mai.local/api/code/plugins", {
        body: JSON.stringify({ pluginId: "github" }),
        method: "POST",
      })
    );
    expect(installRes.status).toBe(200);
    expect(mockInstallPlugin).toHaveBeenCalledWith(
      expect.objectContaining({ pluginId: "github", userId: "user-1" })
    );

    mockConnectIntegrationWithToken.mockResolvedValue({
      accountLabel: "octocat",
      descriptor: { id: "github", label: "GitHub" },
      ok: true,
    });
    const tokenRes = await patchPluginRoute(
      new Request("https://mai.local/api/code/plugins/github", {
        body: JSON.stringify({ token: "ghp_valid_token_1234567890" }),
        method: "PATCH",
      }),
      { params: Promise.resolve({ id: "github" }) }
    );
    expect(tokenRes.status).toBe(200);
    expect(mockConnectIntegrationWithToken).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "github",
        token: "ghp_valid_token_1234567890",
        userId: "user-1",
      })
    );

    const toggleRes = await patchPluginRoute(
      new Request("https://mai.local/api/code/plugins/weather", {
        body: JSON.stringify({ isEnabled: false }),
        method: "PATCH",
      }),
      { params: Promise.resolve({ id: "weather" }) }
    );
    expect(toggleRes.status).toBe(200);
    expect(mockSetPluginEnabled).toHaveBeenCalledWith({
      isEnabled: false,
      pluginId: "weather",
      userId: "user-1",
    });

    const deleteRes = await deletePluginRoute(
      new Request("https://mai.local/api/code/plugins/weather", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: "weather" }) }
    );
    expect(deleteRes.status).toBe(200);
    expect(mockUninstallPlugin).toHaveBeenCalledWith({
      pluginId: "weather",
      userId: "user-1",
    });
  });

  it("expose et gère le catalogue lib/mcp-templates depuis mAI Code", async () => {
    const getRes = await getMcpTemplatesRoute(
      new Request("https://mai.local/api/code/mcp-templates")
    );
    expect(getRes.status).toBe(200);
    const listData = await getRes.json();
    expect(listData.templates.length).toBeGreaterThan(3);
    expect(listData.servers).toHaveLength(1);

    mockInstallMcpTemplate.mockResolvedValue({
      alreadyInstalled: false,
      message: "Installé",
      ok: true,
      requiresConfiguration: false,
      server: { id: "srv-new" },
      template: { authType: "none", id: "context7", name: "Context7" },
    });
    const postRes = await postMcpTemplatesRoute(
      new Request("https://mai.local/api/code/mcp-templates", {
        body: JSON.stringify({ templateId: "context7" }),
        method: "POST",
      })
    );
    expect(postRes.status).toBe(201);
    expect(mockInstallMcpTemplate).toHaveBeenCalledWith({
      templateId: "context7",
      tier: "pro",
      userId: "user-1",
    });

    const patchRes = await patchMcpRoute(
      new Request("https://mai.local/api/code/mcp-templates/srv-github", {
        body: JSON.stringify({ isEnabled: false }),
        method: "PATCH",
      }),
      { params: Promise.resolve({ id: "srv-github" }) }
    );
    expect(patchRes.status).toBe(200);
    expect(mockUpdateMcpServer).toHaveBeenCalled();

    mockDeleteMcpServer.mockResolvedValue(true);
    const delRes = await deleteMcpRoute(
      new Request("https://mai.local/api/code/mcp-templates/srv-github", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: "srv-github" }) }
    );
    expect(delRes.status).toBe(200);
    expect(mockDeleteMcpServer).toHaveBeenCalledWith({
      id: "srv-github",
      userId: "user-1",
    });
  });

  it("maintient catalog.generated.ts synchronisé avec lib/plugins et lib/mcp-templates", () => {
    const generatedPluginIds = MAI_CODE_BUILTIN_PLUGINS.map((p) => p.id).sort();
    const libPluginIds = PLUGIN_MANIFEST_LIST.map((p) => p.id).sort();
    expect(generatedPluginIds).toEqual(libPluginIds);

    const generatedMcpIds = MAI_CODE_MCP_TEMPLATES.map((t) => t.id).sort();
    const libMcpIds = MCP_TEMPLATE_LIST.map((t) => t.id).sort();
    expect(generatedMcpIds).toEqual(libMcpIds);
  });
});
