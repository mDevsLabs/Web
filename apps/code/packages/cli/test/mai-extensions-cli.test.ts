import { describe, expect, test } from "bun:test"
import path from "node:path"
import type { MaiMcpTemplatesSnapshot, MaiPluginsSnapshot } from "@mdevs/mai-auth"
import {
  formatMaiMcpTemplatesTable,
  formatMaiPluginsTable,
  isWebOnlyOauthPlugin,
  looksLikeNpmOrLocalPluginSpec,
  resolveMaiMcpServerMatch,
  resolveMaiMcpTemplateMatch,
  resolveMaiPluginCatalogMatch,
  resolveMaiUserPluginMatch,
} from "../src/commands/handlers/auth/mai-extensions"

const pluginsFixture: MaiPluginsSnapshot = {
  categories: [{ id: "dev", name: "Développement" }],
  catalog: [
    {
      author: "mAI",
      id: "github",
      name: "GitHub",
      description: "Dépôts GitHub",
      category: "dev",
      categoryLabel: "Développement",
      permissions: { allowWrite: false },
      tags: ["git"],
      tools: [],
      version: "1.0.0",
      installedVersion: "1.0.0",
      installed: true,
      enabled: true,
      integration: {
        providerId: "github",
        label: "Personal Access Token",
        placeholder: "ghp_...",
        helpUrl: "https://github.com/settings/tokens",
        fields: [],
        accountLabel: "@demo",
        connected: true,
      },
    },
  ],
  personal: [
    {
      id: "usr_1",
      name: "Mon Script Perso",
      description: "Utilitaire",
      slug: "mon-script",
      isEnabled: false,
      kind: "webhook",
    },
  ],
  vaultConfigured: true,
}

const mcpFixture: MaiMcpTemplatesSnapshot = {
  vaultConfigured: true,
  categories: [{ id: "docs", label: "Documentation" }],
  templates: [
    {
      activation: "manual",
      author: "Context7",
      id: "context7",
      name: "Context7",
      description: "Docs à jour",
      category: "docs",
      categoryLabel: "Documentation",
      authType: "api_key",
      transport: "streamable_http",
      minTier: "free",
      tierAllowed: true,
      docsUrl: "https://context7.com",
      setupInstructions: [],
      credentials: [],
      oauthSupported: false,
      readOnly: true,
      requireApproval: "ask_permission",
      tags: [],
      verifiedAt: "2026-01-01",
      installed: true,
      installedServerId: "srv_ctx7",
      enabled: true,
      missingRequiredCredentials: false,
    },
  ],
  servers: [
    {
      id: "srv_ctx7",
      name: "Context7",
      templateId: "context7",
      transport: "streamable_http",
      authType: "api_key",
      isEnabled: true,
      missingRequiredCredentials: false,
      cachedToolCount: 3,
      description: null,
      uptimeStatus: null,
    },
  ],
}

describe("cli mai-extensions helpers", () => {
  test("distingue les ID du catalogue mAI des paquets npm/Git/locaux", () => {
    expect(looksLikeNpmOrLocalPluginSpec("github")).toBe(false)
    expect(looksLikeNpmOrLocalPluginSpec("stripe")).toBe(false)
    expect(looksLikeNpmOrLocalPluginSpec("@scope/plugin")).toBe(true)
    expect(looksLikeNpmOrLocalPluginSpec("./local-plugin")).toBe(true)
    expect(looksLikeNpmOrLocalPluginSpec("git+ssh://git@github.com/a/b.git")).toBe(true)
  })

  test("résout et formate les plugins catalogue & personnels", () => {
    expect(resolveMaiPluginCatalogMatch(pluginsFixture, "GitHub")?.id).toBe("github")
    expect(resolveMaiUserPluginMatch(pluginsFixture, "mon-script")?.id).toBe("usr_1")

    const table = formatMaiPluginsTable(pluginsFixture)
    expect(table).toContain("github")
    expect(table).toContain("Connecté (@demo)")
    expect(table).toContain("Mon Script Perso")
  })

  test("détecte les plugins OAuth réservés au Web et affiche le nombre de comptes", () => {
    const oauthItem: MaiPluginsSnapshot["catalog"][number] = {
      ...pluginsFixture.catalog[0]!,
      id: "google",
      name: "Google",
      integration: {
        providerId: "google",
        label: "Compte Google",
        placeholder: "",
        helpUrl: "",
        fields: [],
        accountCount: 2,
        accountLabel: "travail@exemple.fr",
        authMode: "oauth",
        connected: true,
        webOnlyAuth: true,
      },
    }
    const disconnectedOauth: MaiPluginsSnapshot["catalog"][number] = {
      ...oauthItem,
      integration: {
        ...oauthItem.integration!,
        accountCount: 0,
        accountLabel: undefined,
        connected: false,
      },
    }
    expect(isWebOnlyOauthPlugin(pluginsFixture.catalog[0]!)).toBe(false)
    expect(isWebOnlyOauthPlugin(oauthItem)).toBe(true)

    const snapshot: MaiPluginsSnapshot = {
      ...pluginsFixture,
      catalog: [oauthItem, disconnectedOauth],
      personal: [
        {
          id: "usr_oauth",
          name: "API OAuth Perso",
          description: "",
          slug: "api-oauth",
          isEnabled: true,
          kind: "oauth",
          webOnlyAuth: true,
        },
      ],
    }
    const table = formatMaiPluginsTable(snapshot)
    expect(table).toContain("Connecté (2 comptes) (travail@exemple.fr)")
    expect(table).toContain("OAuth (Web uniquement → synchro)")
  })

  test("résout et formate les modèles et serveurs MCP mAI Web", () => {
    expect(resolveMaiMcpTemplateMatch(mcpFixture, "Context7")?.id).toBe("context7")
    expect(resolveMaiMcpServerMatch(mcpFixture, "context7")?.id).toBe("srv_ctx7")

    const table = formatMaiMcpTemplatesTable(mcpFixture.templates, mcpFixture.servers)
    expect(table).toContain("context7")
    expect(table).toContain("Activé ✓")
  })

  test("expose l’aide française des nouvelles sous-commandes mcp et plugin", async () => {
    const cliDir = path.join(import.meta.dir, "..")
    const mcpHelp = Bun.spawn([process.execPath, "run", "src/index.ts", "mcp", "--help"], {
      cwd: cliDir,
      stdout: "pipe",
      stderr: "pipe",
    })
    const mcpStdout = await new Response(mcpHelp.stdout).text()
    expect(await mcpHelp.exited).toBe(0)
    expect(mcpStdout).toContain("templates")
    expect(mcpStdout).toContain("install")
    expect(mcpStdout).toContain("enable")
    expect(mcpStdout).toContain("disable")
    expect(mcpStdout).toContain("remove")

    const pluginHelp = Bun.spawn([process.execPath, "run", "src/index.ts", "plugin", "--help"], {
      cwd: cliDir,
      stdout: "pipe",
      stderr: "pipe",
    })
    const pluginStdout = await new Response(pluginHelp.stdout).text()
    expect(await pluginHelp.exited).toBe(0)
    expect(pluginStdout).toContain("enable")
    expect(pluginStdout).toContain("disable")
  }, 30_000)
})
