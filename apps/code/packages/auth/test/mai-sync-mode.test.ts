import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  consumeMaiSyncRefreshRequest,
  fetchMaiSync,
  invalidateMaiSyncCache,
  requestMaiSyncRefresh,
  type MaiSyncBundle,
} from "../src/index.js"

function makeBundle(suffix: string): MaiSyncBundle {
  return {
    endpoints: { pluginsMcpPath: `/api/code/plugins/${suffix}/mcp` },
    mcpServers: [
      {
        authType: "bearer",
        cachedToolCount: 1,
        endpointPath: `/api/code/mcp/${suffix}`,
        gatewayTarget: suffix,
        id: `mcp-${suffix}`,
        name: `MCP ${suffix}`,
        slug: `mcp-${suffix}`,
        transport: "streamable-http",
        uptimeStatus: "up",
      },
    ],
    plugins: [],
    skills: [],
    syncedAt: "2026-12-15T18:00:00.000Z",
  }
}

describe("@mdevs/mai-auth sync modes et rafraîchissement forcé", () => {
  test("transmet ?mode=plan|agent, isole le cache sync-plan et purge tous les modes via invalidateMaiSyncCache", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mai-sync-mode-"))
    const env = { ...process.env, XDG_DATA_HOME: tmpRoot }
    const token = "header.payload.signature"
    const apiBase = "https://mai.test/api/code"

    try {
      const requestedUrls: string[] = []
      const fakeFetch = (async (input: string | URL) => {
        const url = String(input)
        requestedUrls.push(url)
        const mode = url.includes("mode=plan") ? "plan" : "agent"
        return new Response(JSON.stringify(makeBundle(mode)), { status: 200 })
      }) as typeof fetch

      const planRes = await fetchMaiSync(token, {
        apiBase,
        cache: true,
        env,
        fetchImpl: fakeFetch,
        mode: "plan",
      })
      expect(planRes.ok).toBe(true)
      if (planRes.ok) {
        expect(planRes.bundle.mcpServers[0]?.slug).toBe("mcp-plan")
      }

      const agentRes = await fetchMaiSync(token, {
        apiBase,
        cache: true,
        env,
        fetchImpl: fakeFetch,
        mode: "agent",
      })
      expect(agentRes.ok).toBe(true)
      if (agentRes.ok) {
        expect(agentRes.bundle.mcpServers[0]?.slug).toBe("mcp-agent")
      }

      const defaultRes = await fetchMaiSync(token, {
        apiBase,
        cache: true,
        env,
        fetchImpl: fakeFetch,
      })
      expect(defaultRes.ok).toBe(true)

      expect(requestedUrls).toEqual([
        "https://mai.test/api/code/sync?mode=plan",
        "https://mai.test/api/code/sync?mode=agent",
        "https://mai.test/api/code/sync",
      ])

      const dataDir = path.join(tmpRoot, "mai")
      expect(fs.existsSync(path.join(dataDir, "sync-plan-cache.json"))).toBe(true)
      expect(fs.existsSync(path.join(dataDir, "sync-cache.json"))).toBe(true)

      // Hit en cache isolé par mode sans nouvel appel réseau
      const callsBeforeCacheHit = requestedUrls.length
      const cachedPlan = await fetchMaiSync(token, {
        apiBase,
        cache: true,
        env,
        fetchImpl: fakeFetch,
        mode: "plan",
      })
      expect(requestedUrls.length).toBe(callsBeforeCacheHit)
      expect(cachedPlan.ok).toBe(true)
      if (cachedPlan.ok) {
        expect(cachedPlan.bundle.mcpServers[0]?.slug).toBe("mcp-plan")
      }

      // L'invalidation supprime les entrées sync (défaut + agent) et sync-plan
      invalidateMaiSyncCache(token, { apiBase, env })
      await fetchMaiSync(token, {
        apiBase,
        cache: true,
        env,
        fetchImpl: fakeFetch,
        mode: "plan",
      })
      await fetchMaiSync(token, {
        apiBase,
        cache: true,
        env,
        fetchImpl: fakeFetch,
        mode: "agent",
      })
      expect(requestedUrls.slice(callsBeforeCacheHit)).toEqual([
        "https://mai.test/api/code/sync?mode=plan",
        "https://mai.test/api/code/sync?mode=agent",
      ])
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  })

  test("requestMaiSyncRefresh et consumeMaiSyncRefreshRequest agissent comme un drapeau à consommation unique", () => {
    consumeMaiSyncRefreshRequest()
    expect(consumeMaiSyncRefreshRequest()).toBe(false)
    requestMaiSyncRefresh()
    expect(consumeMaiSyncRefreshRequest()).toBe(true)
    expect(consumeMaiSyncRefreshRequest()).toBe(false)
  })
})
