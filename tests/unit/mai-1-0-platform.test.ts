import { describe, expect, it } from "vitest";
import { AGENT_MODES, isAgentMode } from "@/lib/agent/channel";
import { resolveChatExperience } from "@/lib/agent/mode-gate";
import { type RegisteredAgentTool, toolSuccess } from "@/lib/agent/types";
import {
  APP_CATALOG,
  APP_MENU_ORDER,
  MAI_TOOLS_NAV_ENTRY,
} from "@/lib/apps/catalog";
import { parseCodeGatewayMode } from "@/lib/code/mcp-gateway";
import { parseCodeSyncMode } from "@/lib/code/sync";
import {
  filterToolsForPlanMode,
  isToolAllowedInPlanMode,
} from "@/lib/plan/read-only-policy";
import {
  extractSafeIframeOrigin,
  MAI_APP_IFRAME_SANDBOX,
  validateIframeMessage,
} from "@/lib/tools-platform/iframe-bridge";
import {
  appManifestSchema,
  COMMUNITY_APP_LIMITS,
} from "@/lib/tools-platform/manifest";
import {
  diffPermissions,
  evaluateToolAccess,
  resolveEffectiveToolPolicy,
} from "@/lib/tools-platform/permissions";

function makeTool(
  overrides: Partial<RegisteredAgentTool> & { id: string }
): RegisteredAgentTool {
  return {
    availability: { categories: ["internal"], requires: { tools: true } },
    category: "internal",
    description: "test",
    execute: async () => toolSuccess("ok"),
    name: overrides.id,
    permissions: { default: "auto", impact: "read", readOnly: true },
    schema: {} as RegisteredAgentTool["schema"],
    source: "internal",
    ...overrides,
  };
}

describe("mAI 1.0.0 — Navigation, Modes & Runtimes", () => {
  it("expose les 4 modes canoniques Chat, Agent, Plan et May", () => {
    expect(AGENT_MODES).toEqual(["chat", "agent", "plan", "may"]);
    expect(isAgentMode("plan")).toBe(true);
    expect(isAgentMode("may")).toBe(true);
    expect(isAgentMode("unknown")).toBe(false);
  });

  it("retire mAI Code et mAI CLI du sélecteur principal et affiche BlackWorld", () => {
    const keys = APP_MENU_ORDER.map((item) => item.entry.key);
    expect(keys).toEqual(["mai", "vibe", "blackline", "quizzly"]);
    expect(APP_CATALOG.blackline.label).toBe("BlackWorld");
    expect(APP_CATALOG.blackline.path).toBe("/blackline");
    expect(MAI_TOOLS_NAV_ENTRY.path).toBe("/tools");
  });

  it("réserve Agent et Plan aux forfaits payants sur Web et Desktop (Free = Chat uniquement)", () => {
    for (const isDesktop of [false, true]) {
      expect(
        resolveChatExperience({
          agentEnabled: true,
          isDesktop,
          mode: "agent",
          tier: "free",
        })
      ).toEqual({ reason: "plan", status: "blocked" });

      expect(
        resolveChatExperience({
          agentEnabled: true,
          isDesktop,
          mode: "plan",
          tier: "free",
        })
      ).toEqual({ reason: "plan", status: "blocked" });

      expect(
        resolveChatExperience({
          agentEnabled: true,
          isDesktop,
          mode: "chat",
          tier: "free",
        })
      ).toEqual({ status: "chat" });
    }
  });
});

describe("mAI 1.0.0 — Mode Plan strictement lecture seule & passerelle Code", () => {
  it("bloque toute écriture, mémoire, média et exécution de code en Plan Cloud", () => {
    const readTool = makeTool({ category: "web", id: "search_web" });
    const artifactTool = makeTool({
      category: "artifact",
      id: "create_artifact",
      permissions: { default: "auto", impact: "local_creation" },
    });
    const memoryTool = makeTool({
      category: "internal",
      id: "manage_memory",
      permissions: {
        default: "auto",
        impact: "local_creation",
        readOnly: false,
      },
    });
    const pyodideTool = makeTool({
      category: "internal",
      id: "code_execution",
      permissions: {
        default: "auto",
        impact: "local_creation",
        readOnly: false,
      },
    });
    const writePlugin = makeTool({
      category: "plugins",
      id: "githubCreateIssue",
      permissions: {
        default: "ask",
        impact: "external_mutation",
        readOnly: false,
      },
    });
    const deleteTool = makeTool({
      category: "mcp",
      id: "mcp_delete_repo",
      permissions: {
        default: "ask",
        destructive: true,
        impact: "deletion",
        readOnly: false,
      },
    });

    const filtered = filterToolsForPlanMode([
      readTool,
      artifactTool,
      memoryTool,
      pyodideTool,
      writePlugin,
      deleteTool,
    ]);
    expect(filtered.map((t) => t.id)).toEqual([
      "search_web",
      "create_artifact",
    ]);
    expect(isToolAllowedInPlanMode(memoryTool)).toBe(false);
    expect(isToolAllowedInPlanMode(pyodideTool)).toBe(false);
    expect(isToolAllowedInPlanMode(writePlugin)).toBe(false);
    expect(isToolAllowedInPlanMode(deleteTool)).toBe(false);
  });

  it("parse correctement le mode de synchronisation et de passerelle MCP", () => {
    expect(parseCodeSyncMode("plan")).toBe("plan");
    expect(parseCodeSyncMode("PLAN")).toBe("plan");
    expect(parseCodeSyncMode("agent")).toBe("agent");
    expect(parseCodeSyncMode(null)).toBe("agent");

    expect(parseCodeGatewayMode("plan")).toBe("plan");
    expect(parseCodeGatewayMode("other")).toBe("agent");
  });
});

describe("mAI 1.0.0 — mAI Tools, Permissions granulaires & Isolation", () => {
  it("applique les règles de permissions granulaires, révocation dynamique et refus destructif auto", () => {
    expect(
      resolveEffectiveToolPolicy({
        effects: ["delete"],
        userPolicy: "session_allow",
      })
    ).toBe("always_ask");

    expect(
      resolveEffectiveToolPolicy({
        effects: ["sensitive"],
        userPolicy: "session_allow",
      })
    ).toBe("always_ask");

    expect(
      resolveEffectiveToolPolicy({
        effects: ["write"],
        userPolicy: "session_allow",
      })
    ).toBe("session_allow");

    // Plan refuse tout outil non-read
    expect(
      evaluateToolAccess({
        effects: ["write"],
        environments: ["cloud"],
        mode: "plan",
        modelSupportsTools: true,
        requiredPermissions: ["write"],
        runtime: "cloud",
      })
    ).toEqual({ allowed: false, reason: "mode_readonly_violation" });

    // Révocation dynamique bloque l'outil
    expect(
      evaluateToolAccess({
        effects: ["read"],
        environments: ["cloud"],
        mode: "agent",
        modelSupportsTools: true,
        requiredPermissions: ["read", "network"],
        revokedPermissions: ["network"],
        runtime: "cloud",
      })
    ).toEqual({ allowed: false, reason: "permission_revoked" });

    // Cloud refuse les permissions desktop_local
    expect(
      evaluateToolAccess({
        effects: ["read"],
        environments: ["cloud", "local"],
        mode: "agent",
        modelSupportsTools: true,
        requiredPermissions: ["read", "desktop_local"],
        runtime: "cloud",
      })
    ).toEqual({ allowed: false, reason: "runtime_incompatible" });
  });

  it("détecte l'élargissement de permissions lors d'une mise à jour de version", () => {
    const noExpansion = diffPermissions({
      next: ["read"],
      previous: ["read", "network"],
    });
    expect(noExpansion.expanded).toBe(false);
    expect(noExpansion.removed).toEqual(["network"]);

    const expanded = diffPermissions({
      next: ["read", "network", "write"],
      previous: ["read", "network"],
    });
    expect(expanded.expanded).toBe(true);
    expect(expanded.added).toEqual(["write"]);
  });

  it("valide le manifeste d'application de la communauté et applique les plafonds serveur (30s, 60 req/min)", () => {
    const valid = appManifestSchema.safeParse({
      description: "App de test",
      id: "community:test",
      name: "Test App",
      network: {
        hosts: ["api.example.com"],
        maxTimeoutMs: COMMUNITY_APP_LIMITS.maxTimeoutMs,
        rateLimitPerMin: COMMUNITY_APP_LIMITS.maxRateLimitPerMin,
      },
      slug: "test-app",
      version: "1.0.0",
    });
    expect(valid.success).toBe(true);

    const tooSlow = appManifestSchema.safeParse({
      description: "App invalide",
      id: "community:bad",
      name: "Bad App",
      network: {
        hosts: ["api.example.com"],
        maxTimeoutMs: 90_000,
        rateLimitPerMin: 60,
      },
      slug: "bad-app",
      version: "1.0.0",
    });
    expect(tooSlow.success).toBe(false);
  });

  it("isole strictement les iframes HTTPS et rejette les origines ou sources non concordantes", () => {
    expect(MAI_APP_IFRAME_SANDBOX).toBe("allow-scripts allow-forms");
    expect(extractSafeIframeOrigin("https://app.example.com/ui")).toBe(
      "https://app.example.com"
    );
    expect(extractSafeIframeOrigin("http://app.example.com/ui")).toBeNull();

    const fakeWin = {} as Window;
    const otherWin = {} as Window;

    expect(
      validateIframeMessage({
        event: {
          data: { protocol: "mai-app-bridge/1", type: "mai:ready" },
          origin: "https://app.example.com",
          source: fakeWin,
        } as unknown as MessageEvent,
        expectedOrigin: "https://app.example.com",
        iframeWindow: fakeWin,
      })
    ).toEqual({ protocol: "mai-app-bridge/1", type: "mai:ready" });

    // Mauvaise source ou mauvaise origine -> refusé
    expect(
      validateIframeMessage({
        event: {
          data: { protocol: "mai-app-bridge/1", type: "mai:ready" },
          origin: "https://evil.example.com",
          source: fakeWin,
        } as unknown as MessageEvent,
        expectedOrigin: "https://app.example.com",
        iframeWindow: fakeWin,
      })
    ).toBeNull();

    expect(
      validateIframeMessage({
        event: {
          data: { protocol: "mai-app-bridge/1", type: "mai:ready" },
          origin: "https://app.example.com",
          source: otherWin,
        } as unknown as MessageEvent,
        expectedOrigin: "https://app.example.com",
        iframeWindow: fakeWin,
      })
    ).toBeNull();
  });
});
