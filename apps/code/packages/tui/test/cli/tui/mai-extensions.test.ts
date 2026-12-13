import { describe, expect, test } from "bun:test"
import { createMaiExtensionsClient } from "../../../src/util/mai-extensions"

describe("createMaiExtensionsClient", () => {
  test("signale un serveur local indisponible lorsque url est absente", async () => {
    const client = createMaiExtensionsClient({})
    expect(client.canQuery()).toBe(false)
    const result = await client.fetchPlugins()
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.unauthenticated).toBe(true)
    }
  })

  test("relaie la lecture, l’installation, la mise à jour et la suppression de plugins et templates MCP", async () => {
    const calls: string[] = []
    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url)
        calls.push(`${req.method} ${url.pathname}${url.search}`)
        if (req.method === "GET" && url.pathname === "/mai-auth/plugins") {
          return Response.json({
            ok: true,
            tier: "pro",
            categories: [{ id: "dev", name: "Développement" }],
            catalog: [
              {
                id: "github",
                name: "GitHub",
                description: "Dépôts GitHub",
                category: "dev",
                categoryLabel: "Développement",
                tools: [],
                minTier: "free",
                tierAllowed: true,
                installed: false,
                enabled: false,
                integration: null,
              },
            ],
            customPlugins: [],
            userPlugins: [],
          })
        }
        if (req.method === "POST" && url.pathname === "/mai-auth/mcp-templates") {
          const body = (await req.json()) as { templateId?: string; credentials?: Record<string, string> }
          expect(body.templateId).toBe("context7")
          expect(body.credentials?.apiKey).toBe("secret-key")
          return Response.json({
            ok: true,
            tier: "pro",
            vaultConfigured: true,
            categories: [],
            templates: [],
            servers: [],
          })
        }
        if (req.method === "DELETE" && url.pathname === "/mai-auth/plugins/github") {
          expect(url.searchParams.get("kind")).toBe("builtin")
          return Response.json({
            ok: true,
            tier: "pro",
            categories: [],
            catalog: [],
            customPlugins: [],
            userPlugins: [],
          })
        }
        return Response.json({ ok: false, error: "Non authentifié", requiresRelogin: true }, { status: 401 })
      },
    })

    try {
      const client = createMaiExtensionsClient({
        url: server.url.toString(),
        headers: { "x-test": "1" },
      })
      expect(client.canQuery()).toBe(true)

      const list = await client.fetchPlugins()
      expect(list.ok).toBe(true)
      if (list.ok) {
        expect(list.data.catalog[0]?.id).toBe("github")
      }

      const installedMcp = await client.installMcpTemplate("context7", { apiKey: "secret-key" })
      expect(installedMcp.ok).toBe(true)

      const removedPlugin = await client.removePlugin("github", "builtin")
      expect(removedPlugin.ok).toBe(true)

      const unauth = await client.fetchMcpTemplates()
      expect(unauth.ok).toBe(false)
      if (!unauth.ok) {
        expect(unauth.unauthenticated).toBe(true)
      }

      expect(calls).toEqual([
        "GET /mai-auth/plugins",
        "POST /mai-auth/mcp-templates",
        "DELETE /mai-auth/plugins/github?kind=builtin",
        "GET /mai-auth/mcp-templates",
      ])
    } finally {
      await server.stop(true)
    }
  })
})
