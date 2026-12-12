/** @jsxImportSource @opentui/solid */
import { testRender } from "@opentui/solid"
import { expect, test } from "bun:test"
import { onMount } from "solid-js"
import { DialogIntegration } from "../../../src/component/dialog-integration"
import { ConfigProvider } from "../../../src/config"
import { ClientProvider } from "../../../src/context/client"
import { DataProvider, useData } from "../../../src/context/data"
import { Keymap } from "../../../src/context/keymap"
import { LocationProvider } from "../../../src/context/location"
import { ThemeProvider } from "../../../src/context/theme"
import { DialogProvider, useDialog } from "../../../src/ui/dialog"
import { ToastProvider } from "../../../src/ui/toast"
import { emptyThemeSource } from "../../fixture/fixture"
import { createApi, createFetch, json } from "../../fixture/tui-client"
import { TestTuiContexts } from "../../fixture/tui-environment"
import { createTuiResolvedConfig } from "../../fixture/tui-runtime"

test("affiche uniquement le Compte mAI sans integrationID (sans fournisseurs tiers ni clé API)", async () => {
  const previousNoProxy = process.env.NO_PROXY
  const previousNoProxyLower = process.env.no_proxy
  process.env.NO_PROXY = "127.0.0.1,localhost,::1"
  process.env.no_proxy = "127.0.0.1,localhost,::1"
  let usageCount = 0
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      const url = new URL(req.url)
      if (url.pathname === "/mai-auth/status") {
        return new Response(
          JSON.stringify({
            authenticated: true,
            email: "bob@mai.dev",
            username: "bob",
            tier: "Pro",
            apiBase: "https://mai-officiel.vercel.app/api/code",
            source: "session",
          }),
          { headers: { "Content-Type": "application/json" } },
        )
      }
      if (url.pathname === "/mai-auth/usage") {
        usageCount += 1
        return new Response(
          JSON.stringify({
            ok: true,
            tier: "Pro",
            tokensUsed: 1200,
            limit: 5000000,
          }),
          { headers: { "Content-Type": "application/json" } },
        )
      }
      return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } })
    },
  })

  const calls = createFetch(async () => undefined)
  function Probe() {
    const dialog = useDialog()
    onMount(() => {
      dialog.replace(() => <DialogIntegration />)
    })
    return null
  }

  const app = await testRender(
    () => (
      <TestTuiContexts>
        <ConfigProvider config={createTuiResolvedConfig()}>
          <Keymap.Provider>
            <ToastProvider>
              <ClientProvider api={createApi(calls.fetch)} url={`http://127.0.0.1:${server.port}`}>
                <DataProvider directory={process.cwd()}>
                  <LocationProvider>
                    <ThemeProvider mode="dark" source={emptyThemeSource}>
                      <DialogProvider>
                        <Probe />
                      </DialogProvider>
                    </ThemeProvider>
                  </LocationProvider>
                </DataProvider>
              </ClientProvider>
            </ToastProvider>
          </Keymap.Provider>
        </ConfigProvider>
      </TestTuiContexts>
    ),
    { width: 100, height: 30, kittyKeyboard: true, targetFps: 60 },
  )

  app.renderer.start()
  try {
    const frame = await app.waitForFrame(
      (value) => value.includes("Compte mAI") && value.includes("bob@mai.dev"),
    )
    expect(usageCount).toBeGreaterThanOrEqual(1)
    expect(frame).toContain("Forfait : Pro")
    expect(frame).not.toContain("OPENAI_API_KEY")
    expect(frame).not.toContain("Anthropic")
  } finally {
    app.renderer.destroy()
    await server.stop(true)
    if (previousNoProxy === undefined) delete process.env.NO_PROXY
    else process.env.NO_PROXY = previousNoProxy
    if (previousNoProxyLower === undefined) delete process.env.no_proxy
    else process.env.no_proxy = previousNoProxyLower
  }
})

test("leaves a blank row between the OAuth title and its instructions under new designs", async () => {
  await using fixture = await renderOAuth({ paste: true, newDesigns: true })
  const frame = await fixture.app.waitForFrame((frame) => frame.includes("Redirect URL"))
  const lines = frame.split("\n")
  const title = lines.findIndex((line) => line.includes("opensend") && line.includes("esc"))

  expect(lines[title + 1]?.trim()).toBe("")
  expect(lines[title + 2]).toContain("Authorize opensend in your browser.")
})

test("keeps the OAuth paste prompt layout without new designs", async () => {
  await using fixture = await renderOAuth({ paste: true, newDesigns: false })
  const frame = await fixture.app.waitForFrame((frame) => frame.includes("Redirect URL"))
  const lines = frame.split("\n")
  const title = lines.findIndex((line) => line.includes("opensend") && line.includes("esc"))

  expect(lines[title + 1]?.trim()).toBe("")
  expect(lines[title + 2]).toContain("Authorize opensend in your browser.")
  expect(frame.split("Authorize opensend in your browser.").length).toBe(2)
})

async function renderOAuth(input: { paste?: true; newDesigns: boolean }) {
  const calls = createFetch(async (url, request) => {
    const directory = decodeURIComponent(request.headers.get("x-mai-directory") ?? process.cwd())
    const location = { directory, project: { id: "proj_test", directory, canonical: directory } }
    if (url.pathname === "/api/integration")
      return json({
        location,
        data: [
          {
            id: "opensend",
            name: "opensend",
            methods: [{ type: "oauth", id: "mcp", label: "opensend" }],
            connections: [],
            metadata: { source: "mcp" },
          },
        ],
      })
    if (request.method === "POST" && url.pathname === "/api/integration/opensend/connect/oauth")
      return json({
        location,
        data: {
          attemptID: "att_test",
          url: "https://opensend.example.com/api/auth/oauth2/authorize?response_type=code",
          instructions: "Authorize opensend in your browser. This window will close automatically.",
          mode: "auto",
          ...(input.paste ? { paste: true } : {}),
          time: { created: Date.now(), expires: Date.now() + 60_000 },
        },
      })
    if (request.method === "DELETE" && url.pathname === "/api/integration/opensend/connect/oauth/att_test")
      return new Response(null, { status: 204 })
    if (url.pathname === "/api/integration/opensend/connect/oauth/att_test")
      return json({ location, data: { status: "pending" } })
    return undefined
  })

  function Probe() {
    const data = useData()
    const dialog = useDialog()
    onMount(() => {
      void data.location.integration
        .sync()
        .then(() => dialog.replace(() => <DialogIntegration integrationID="opensend" autoConnect />))
    })
    return null
  }

  const app = await testRender(
    () => (
      <TestTuiContexts>
        <ConfigProvider config={createTuiResolvedConfig({ experimental: { "new-designs": input.newDesigns } })}>
          <Keymap.Provider>
            <ToastProvider>
              <ClientProvider api={createApi(calls.fetch)}>
                <DataProvider directory={process.cwd()}>
                  <LocationProvider>
                    <ThemeProvider mode="dark" source={emptyThemeSource}>
                      <DialogProvider>
                        <Probe />
                      </DialogProvider>
                    </ThemeProvider>
                  </LocationProvider>
                </DataProvider>
              </ClientProvider>
            </ToastProvider>
          </Keymap.Provider>
        </ConfigProvider>
      </TestTuiContexts>
    ),
    { width: 100, height: 30, kittyKeyboard: true, targetFps: 60 },
  )
  app.renderer.start()

  return {
    app,
    [Symbol.asyncDispose]: async () => app.renderer.destroy(),
  }
}
