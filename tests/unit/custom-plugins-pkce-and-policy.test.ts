import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  mcpPluginCreateSchema,
  oauthPluginCreateSchema,
} from "@/lib/plugins/core/user-plugin-input";
import {
  appManifestSchema,
  COMMUNITY_APP_LIMITS,
} from "@/lib/tools-platform/manifest";
import { evaluateToolAccess } from "@/lib/tools-platform/permissions";

describe("Plugins personnalisés — PKCE, caps serveur et règles de mode", () => {
  it("autorise un plugin OAuth2 PKCE sans clientSecret", () => {
    const parsed = oauthPluginCreateSchema.safeParse({
      apiBaseUrl: "https://api.exemple.com/v1",
      authorizeUrl: "https://auth.exemple.com/authorize",
      clientId: "public-client-123",
      hosts: ["api.exemple.com"],
      kind: "oauth",
      name: "Mon service PKCE",
      pkceEnabled: true,
      scopes: "read:items",
      tokenUrl: "https://auth.exemple.com/token",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.clientSecret).toBeUndefined();
      expect(parsed.data.pkceEnabled).toBe(true);
    }
  });

  it("refuse les dépassements des caps serveur (30 s / 60 req/min)", () => {
    expect(COMMUNITY_APP_LIMITS.maxTimeoutMs).toBe(30_000);
    expect(COMMUNITY_APP_LIMITS.maxRequestBytes).toBe(1_048_576);
    expect(COMMUNITY_APP_LIMITS.maxResponseBytes).toBe(2_097_152);
    expect(COMMUNITY_APP_LIMITS.maxRateLimitPerMin).toBe(60);

    const tooSlow = mcpPluginCreateSchema.safeParse({
      authType: "none",
      kind: "mcp",
      name: "MCP lent",
      rateLimitPerMin: 60,
      timeoutMs: 60_000,
      transport: "http",
      url: "https://mcp.exemple.com",
    });
    expect(tooSlow.success).toBe(false);

    const tooFast = mcpPluginCreateSchema.safeParse({
      authType: "none",
      kind: "mcp",
      name: "MCP spam",
      rateLimitPerMin: 120,
      timeoutMs: 15_000,
      transport: "http",
      url: "https://mcp.exemple.com",
    });
    expect(tooFast.success).toBe(false);
  });

  it("supporte oauth2_pkce dans appManifestSchema et bloque toute écriture en mode Plan", () => {
    const manifest = appManifestSchema.safeParse({
      auth: {
        apiBaseUrl: "https://api.exemple.com",
        isPublicClient: true,
        kind: "oauth2_pkce",
        scopes: ["read"],
      },
      author: "Moi",
      category: "outils",
      description: "Plugin personnalisé de démonstration.",
      environments: ["cloud"],
      icon: { name: "Puzzle", type: "lucide" },
      id: "community:demo-pkce",
      kind: "community",
      manifestVersion: "1.0.0",
      minTier: "free",
      name: "Démo PKCE",
      network: {
        hosts: ["api.exemple.com"],
        maxTimeoutMs: 15_000,
        rateLimitPerMin: 30,
      },
      permissions: ["read", "write", "network"],
      settingsSchema: [],
      slug: "demo-pkce",
      supportedModes: ["chat", "agent", "plan", "may"],
      tags: ["demo"],
      tools: [
        {
          description: "Écrit une note.",
          effects: ["write"],
          http: { method: "POST", pathTemplate: "/notes" },
          id: "create_note",
          inputSchema: { type: "object" },
          label: "Créer une note",
          outputSchema: { type: "object" },
          requiredPermissions: ["write", "network"],
        },
      ],
      ui: { mode: "none" },
      version: "1.0.0",
    });
    expect(manifest.success).toBe(true);

    const planDecision = evaluateToolAccess({
      effects: ["write"],
      environments: ["cloud"],
      mode: "plan",
      modelSupportsTools: true,
      requiredPermissions: ["write", "network"],
      runtime: "cloud",
    });
    expect(planDecision).toEqual({
      allowed: false,
      reason: "mode_readonly_violation",
    });
  });
});
