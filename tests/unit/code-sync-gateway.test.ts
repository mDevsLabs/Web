import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const {
  mockRequireCodeBearerUser,
  mockGetPluginInstallationsByUserId,
  mockListUserPlugins,
  mockGetMcpServersByUserId,
  mockGetMcpServerById,
  mockGetUserMcpPrefs,
  mockGetSkillsByUserId,
  mockGetPluginManifest,
  mockCreatePluginTools,
  mockCustomPluginChatTools,
  mockCreateIntegrationSecretResolver,
  mockLoadMcpSecretDescriptors,
  mockMergeMcpSecrets,
  mockEnsureFreshMcpOAuthAccessToken,
  mockValidateMcpConfig,
  mockFetchMcpTools,
  mockCallMcpTool,
  mockLogMcpExecution,
  mockUpdateMcpServerStats,
} = vi.hoisted(() => ({
  mockCallMcpTool: vi.fn(),
  mockCreateIntegrationSecretResolver: vi.fn(),
  mockCreatePluginTools: vi.fn(),
  mockCustomPluginChatTools: vi.fn(),
  mockEnsureFreshMcpOAuthAccessToken: vi.fn(),
  mockFetchMcpTools: vi.fn(),
  mockGetMcpServerById: vi.fn(),
  mockGetMcpServersByUserId: vi.fn(),
  mockGetPluginInstallationsByUserId: vi.fn(),
  mockGetPluginManifest: vi.fn(),
  mockGetSkillsByUserId: vi.fn(),
  mockGetUserMcpPrefs: vi.fn(),
  mockListUserPlugins: vi.fn(),
  mockLoadMcpSecretDescriptors: vi.fn(),
  mockLogMcpExecution: vi.fn(),
  mockMergeMcpSecrets: vi.fn(),
  mockRequireCodeBearerUser: vi.fn(),
  mockUpdateMcpServerStats: vi.fn(),
  mockValidateMcpConfig: vi.fn(),
}));

vi.mock("@/lib/code/auth-bearer", () => ({
  requireCodeBearerUser: mockRequireCodeBearerUser,
}));

vi.mock("@/lib/db/queries/planning", () => ({
  getPluginInstallationsByUserId: mockGetPluginInstallationsByUserId,
}));

vi.mock("@/lib/db/queries/skills", () => ({
  getSkillsByUserId: mockGetSkillsByUserId,
}));

vi.mock("@/lib/db/queries/mcp", () => ({
  getMcpServerById: mockGetMcpServerById,
  getMcpServersByUserId: mockGetMcpServersByUserId,
  getUserMcpPrefs: mockGetUserMcpPrefs,
  logMcpExecution: mockLogMcpExecution,
  updateMcpServerStats: mockUpdateMcpServerStats,
}));

vi.mock("@/lib/plugins/core/catalog", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/plugins/core/catalog")
  >("@/lib/plugins/core/catalog");
  return {
    getPluginManifest: mockGetPluginManifest,
    resolvePluginId: actual.resolvePluginId,
  };
});

vi.mock("@/lib/plugins/core/server", () => ({
  createPluginTools: mockCreatePluginTools,
}));

vi.mock("@/lib/plugins/core/user-plugin-store", () => ({
  listUserPlugins: mockListUserPlugins,
}));

vi.mock("@/lib/plugins/core/user-plugin-tools", () => ({
  customPluginChatTools: mockCustomPluginChatTools,
}));

vi.mock("@/lib/integrations/tokens", () => ({
  createIntegrationSecretResolver: mockCreateIntegrationSecretResolver,
}));

vi.mock("@/lib/mcp/secrets-config", () => ({
  loadMcpSecretDescriptors: mockLoadMcpSecretDescriptors,
  mergeMcpSecrets: mockMergeMcpSecrets,
}));

vi.mock("@/lib/mcp/oauth", () => ({
  ensureFreshMcpOAuthAccessToken: mockEnsureFreshMcpOAuthAccessToken,
}));

vi.mock("@/lib/mcp/client", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/mcp/client")>(
      "@/lib/mcp/client"
    );
  return {
    ...actual,
    callMcpTool: mockCallMcpTool,
    fetchMcpTools: mockFetchMcpTools,
    validateMcpConfig: mockValidateMcpConfig,
  };
});

import {
  DELETE as deleteMcpTargetRoute,
  GET as getMcpTargetRoute,
  POST as postMcpTargetRoute,
} from "@/app/api/code/mcp/[target]/route";
import { GET as getSyncRoute } from "@/app/api/code/sync/route";
import { buildCodeSyncBundle } from "@/lib/code/sync";

const SERVER_UUID = "11111111-1111-4111-8111-111111111111";
const STDIO_UUID = "22222222-2222-4222-8222-222222222222";

describe("Synchronisation mAI Web -> mAI Code et passerelle MCP", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireCodeBearerUser.mockResolvedValue({
      ok: true,
      token: "tok-123",
      user: { email: "dev@mai.local", id: "user-1", tier: "pro" },
      userId: "user-1",
    });
    mockCreateIntegrationSecretResolver.mockReturnValue(vi.fn());
    mockGetUserMcpPrefs.mockResolvedValue({
      allowStdio: false,
      globalKillSwitch: false,
    });
    mockLogMcpExecution.mockResolvedValue(undefined);
    mockUpdateMcpServerStats.mockResolvedValue(undefined);
    mockValidateMcpConfig.mockImplementation(() => undefined);
  });

  it("synchronise uniquement les plugins, MCP et skills autorisés sans fuite de secrets", async () => {
    mockGetPluginInstallationsByUserId.mockResolvedValue([
      { isEnabled: true, pluginId: "github-read", version: "1.2.0" },
      { isEnabled: false, pluginId: "disabled-plugin", version: "1.0.0" },
    ]);
    mockGetPluginManifest.mockImplementation((id: string) =>
      id === "github-read"
        ? {
            category: "dev",
            description: "Lecture de dépôts GitHub",
            id: "github-read",
            name: "GitHub",
            tools: [{ id: "github_search" }],
          }
        : undefined
    );
    mockListUserPlugins.mockResolvedValue([
      {
        connected: true,
        description: "CRM interne",
        id: "plug-oauth-1",
        isEnabled: true,
        kind: "oauth",
        name: "CRM",
      },
      {
        connected: true,
        description: "Plug MCP redondant",
        id: "plug-mcp-1",
        isEnabled: true,
        kind: "mcp",
        name: "Notion",
      },
    ]);
    mockGetMcpServersByUserId.mockResolvedValue([
      {
        authConfig: { token: "super-secret-ne-pas-exposer" },
        authType: "bearer",
        command: null,
        id: SERVER_UUID,
        isEnabled: true,
        name: "Linear Prod",
        toolsCache: [{ name: "list_issues" }],
        transport: "http",
        uptimeStatus: "online",
        url: "https://mcp.linear.app/mcp",
      },
      {
        authConfig: {},
        authType: "none",
        command: "npx",
        id: STDIO_UUID,
        isEnabled: true,
        name: "Local Stdio",
        toolsCache: [],
        transport: "stdio",
        url: null,
      },
    ]);
    mockGetSkillsByUserId.mockResolvedValue([
      {
        description: "Audit sécurité TypeScript",
        id: "skill-1",
        instructions: "Vérifier le typage strict et les entrées Zod.",
        name: "Audit Sécurité",
        parameters: [{ description: "Cible", name: "path", required: true }],
        tags: ["ts", "secu"],
        tools: ["github_search"],
        updatedAt: new Date("2026-12-01T10:00:00Z"),
      },
    ]);

    const bundle = await buildCodeSyncBundle({ userId: "user-1" });

    expect(bundle.endpoints.pluginsMcpPath).toBe("/api/code/mcp/plugins");
    expect(bundle.plugins).toHaveLength(2);
    expect(bundle.plugins[0]).toMatchObject({
      endpointPath: "/api/code/mcp/plugin-github-read",
      id: "github-read",
      kind: "builtin",
      mcpTarget: "plugin-github-read",
      slug: "github-read",
      toolIds: ["github_search"],
    });
    expect(bundle.plugins[1]).toMatchObject({
      endpointPath: "/api/code/mcp/plugin-plug-oauth-1",
      hasToken: true,
      id: "plug-oauth-1",
      kind: "oauth",
      mcpTarget: "plugin-plug-oauth-1",
    });

    // Le serveur stdio est écarté quand allowStdio=false, le serveur HTTP est exposé sans secret
    expect(bundle.mcpServers).toHaveLength(1);
    expect(bundle.mcpServers[0]).toEqual({
      authType: "bearer",
      cachedToolCount: 1,
      endpointPath: `/api/code/mcp/server-${SERVER_UUID}`,
      gatewayTarget: `server-${SERVER_UUID}`,
      id: SERVER_UUID,
      name: "Linear Prod",
      slug: "mai-linear-prod",
      transport: "http",
      uptimeStatus: "online",
    });
    expect(JSON.stringify(bundle)).not.toContain("super-secret-ne-pas-exposer");

    expect(bundle.skills).toHaveLength(1);
    expect(bundle.skills[0]?.slug).toBe("mai-audit-securite");
    expect(bundle.skills[0]?.markdown).toContain("## Instructions");
    expect(bundle.skills[0]?.markdown).toContain("- `github_search`");
  });

  it("refuse les appels non authentifiés sur /api/code/sync et /api/code/mcp/[target]", async () => {
    mockRequireCodeBearerUser.mockResolvedValue({
      ok: false,
      response: Response.json({ error: "Non autorisé" }, { status: 401 }),
    });

    const syncRes = await getSyncRoute(
      new Request("https://mai.local/api/code/sync")
    );
    expect(syncRes.status).toBe(401);

    const mcpRes = await postMcpTargetRoute(
      new Request("https://mai.local/api/code/mcp/plugins", { method: "POST" }),
      { params: Promise.resolve({ target: "plugins" }) }
    );
    expect(mcpRes.status).toBe(401);
  });

  it("sert les plugins activés via Streamable HTTP JSON-RPC sur /api/code/mcp/plugins", async () => {
    mockGetPluginInstallationsByUserId.mockResolvedValue([
      { isEnabled: true, pluginId: "weather", version: "1.0.0" },
    ]);
    mockCreatePluginTools.mockReturnValue({
      get_weather: {
        description: "Météo actuelle",
        execute: vi.fn().mockResolvedValue({ city: "Paris", tempC: 14 }),
        inputSchema: z.object({ city: z.string() }),
      },
    });
    mockCustomPluginChatTools.mockResolvedValue({
      addendum: "",
      ids: [],
      tools: {},
    });

    const listRes = await postMcpTargetRoute(
      new Request("https://mai.local/api/code/mcp/plugins", {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
      { params: Promise.resolve({ target: "plugins" }) }
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      result: {
        tools: Array<{ inputSchema: Record<string, unknown>; name: string }>;
      };
    };
    expect(listJson.result.tools).toHaveLength(1);
    expect(listJson.result.tools[0]?.name).toBe("get_weather");
    expect(listJson.result.tools[0]?.inputSchema).toMatchObject({
      type: "object",
    });

    const callRes = await postMcpTargetRoute(
      new Request("https://mai.local/api/code/mcp/plugins", {
        body: JSON.stringify({
          id: 2,
          jsonrpc: "2.0",
          method: "tools/call",
          params: { arguments: { city: "Paris" }, name: "get_weather" },
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
      { params: Promise.resolve({ target: "plugins" }) }
    );
    expect(callRes.status).toBe(200);
    const callJson = (await callRes.json()) as {
      result: { content: Array<{ text: string }> };
    };
    expect(callJson.result.content[0]?.text).toContain("Paris");
  });

  it("expose un plugin unique via /api/code/mcp/plugin-<id> sans mélanger les autres plugins", async () => {
    mockGetPluginInstallationsByUserId.mockResolvedValue([
      { isEnabled: true, pluginId: "weather", version: "1.2.0" },
      { isEnabled: true, pluginId: "chess", version: "1.0.0" },
    ]);
    mockCustomPluginChatTools.mockResolvedValue({
      addendum: "",
      ids: [],
      tools: {},
    });
    mockCreatePluginTools.mockImplementation(
      (_deps: unknown, pluginIds?: string[]) => {
        const result: Record<string, unknown> = {};
        if (pluginIds?.includes("meteo")) {
          result.get_weather = {
            description: "Météo actuelle",
            execute: async () => "Ensoleillé",
            inputSchema: z.object({ city: z.string() }),
          };
        }
        if (pluginIds?.includes("chess")) {
          result.play_chess = {
            description: "Jouer aux échecs",
            execute: async () => "e2e4",
            inputSchema: z.object({ move: z.string() }),
          };
        }
        return result;
      }
    );

    const listRes = await postMcpTargetRoute(
      new Request("https://mai.local/api/code/mcp/plugin-weather", {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
      { params: Promise.resolve({ target: "plugin-weather" }) }
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    expect(mockCreatePluginTools).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1" }),
      ["meteo"]
    );
    expect(listJson.result.tools.map((t) => t.name)).toEqual(["get_weather"]);
  });

  it("relaye un serveur MCP personnel avec secrets déchiffrés côté serveur uniquement", async () => {
    mockGetMcpServerById.mockResolvedValue({
      args: [],
      authConfig: {},
      authType: "bearer",
      command: null,
      env: {},
      headers: {},
      id: SERVER_UUID,
      isEnabled: true,
      name: "Linear",
      rateLimitPerMin: 60,
      requireApproval: "always_allow",
      timeoutMs: 10_000,
      toolOverrides: { disabled_tool: { enabled: false } },
      toolsCache: [],
      transport: "http",
      url: "https://mcp.linear.app/mcp",
    });
    mockLoadMcpSecretDescriptors.mockResolvedValue([
      { key: "token", kind: "auth", value: "lin_secret_xyz" },
    ]);
    mockMergeMcpSecrets.mockReturnValue({
      authConfig: { token: "lin_secret_xyz" },
      env: {},
      headers: {},
    });
    mockFetchMcpTools.mockResolvedValue([
      { description: "Lister les tickets", name: "list_issues" },
      { description: "Désactivé", name: "disabled_tool" },
    ]);
    mockCallMcpTool.mockResolvedValue({
      content: [{ text: "Issue LIN-1 ouverte", type: "text" }],
      isError: false,
    });

    const listRes = await postMcpTargetRoute(
      new Request(`https://mai.local/api/code/mcp/server-${SERVER_UUID}`, {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
      { params: Promise.resolve({ target: `server-${SERVER_UUID}` }) }
    );
    const listJson = (await listRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    expect(listJson.result.tools.map((t) => t.name)).toEqual(["list_issues"]);

    const callRes = await postMcpTargetRoute(
      new Request(`https://mai.local/api/code/mcp/server-${SERVER_UUID}`, {
        body: JSON.stringify({
          id: 2,
          jsonrpc: "2.0",
          method: "tools/call",
          params: { arguments: {}, name: "list_issues" },
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
      { params: Promise.resolve({ target: `server-${SERVER_UUID}` }) }
    );
    expect(callRes.status).toBe(200);
    expect(mockCallMcpTool).toHaveBeenCalledWith(
      expect.objectContaining({
        authConfig: { token: "lin_secret_xyz" },
        id: SERVER_UUID,
      }),
      "list_issues",
      {}
    );

    const getRes = await getMcpTargetRoute(
      new Request("https://mai.local/api/code/mcp/plugins")
    );
    expect(getRes.status).toBe(405);

    const delRes = await deleteMcpTargetRoute(
      new Request("https://mai.local/api/code/mcp/plugins", {
        method: "DELETE",
      })
    );
    expect(delRes.status).toBe(204);
  });
});
