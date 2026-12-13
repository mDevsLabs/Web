import { describe, expect, test } from "bun:test"
import { createMaiAccountClient } from "./mai-auth-client"

describe("createMaiAccountClient", () => {
  test("returns explicit network error instead of throwing when server is unreachable", async () => {
    const client = createMaiAccountClient({
      baseUrl: "http://127.0.0.1:4096",
      fetchFn: async () => {
        throw new Error("ECONNREFUSED")
      },
    })

    const status = await client.status()
    expect(status.ok).toBe(false)
    expect(status.message).toContain("ECONNREFUSED")
  })

  test("synthesizes explicit message for non-JSON HTTP error responses", async () => {
    const client = createMaiAccountClient({
      baseUrl: "http://127.0.0.1:4096",
      fetchFn: async () => new Response("<html>Bad Gateway</html>", { status: 502 }),
    })

    const login = await client.login("alice@mai.dev", "secret")
    expect(login.ok).toBe(false)
    expect(login.status).toBe(502)
    expect(login.message).toContain("502")
  })

  test("reloads catalog on immediate login authentication and surfaces logout errors", async () => {
    let reloads = 0
    const client = createMaiAccountClient({
      baseUrl: "http://127.0.0.1:4096",
      onReload: async () => {
        reloads += 1
      },
      fetchFn: async (url) => {
        if (String(url).endsWith("/mai-auth/login")) {
          return new Response(JSON.stringify({ ok: true, status: "authenticated", tier: "pro" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        }
        return new Response(JSON.stringify({ ok: false, message: "Server offline" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        })
      },
    })

    const login = await client.login("alice@mai.dev", "secret")
    expect(login).toMatchObject({ ok: true, status: "authenticated", tier: "pro" })
    expect(reloads).toBe(1)

    const logout = await client.logout()
    expect(logout).toMatchObject({ ok: false, message: "Server offline" })
  })

  test("rejects HTTP 200 HTML fallback responses with explicit invalid_response error", async () => {
    const client = createMaiAccountClient({
      baseUrl: "http://127.0.0.1:4096",
      fetchFn: async () =>
        new Response("<!doctype html><html><body>Web UI</body></html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        }),
    })

    const status = await client.status()
    expect(status.ok).toBe(false)
    expect(status.code).toBe("invalid_response")
    expect(status.message).toContain("non JSON")
  })
})
