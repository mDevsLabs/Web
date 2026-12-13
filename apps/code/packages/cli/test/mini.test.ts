import { describe, expect, test } from "bun:test"
import { transpilerCache } from "./fixture/environment"
import { renderHelp } from "./fixture/help"
import { ClientError, MaiCode } from "@mdevs/mai-client/promise"
import { MAI_CODE_VERSION } from "../src/version"
import path from "node:path"
import { createMiniConnection, mergeInput as mergeInteractiveInput, resolveMiniTarget } from "../src/mini"
import { mergeInput as mergeNonInteractiveInput, parseRunModel } from "../src/run/run"
import { parseSessionTargetModel } from "../src/session-target"

const testJwt = `${Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify({ sub: "user_test", email: "test@mai.fr", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.signature-test`

async function cli(args: string[]) {
  const child = Bun.spawn([process.execPath, "run", "src/index.ts", ...args], {
    cwd: path.join(import.meta.dir, ".."),
    env: {
      ...process.env,
      BUN_RUNTIME_TRANSPILER_CACHE_PATH: transpilerCache,
      MAI_SESSION_TOKEN: testJwt,
      NO_PROXY: "127.0.0.1,localhost,::1",
      no_proxy: "127.0.0.1,localhost,::1",
    },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { stdout, stderr, exitCode }
}

describe("mini command", () => {
  test("uses piped stdin as the initial prompt", () => {
    expect(mergeInteractiveInput("from stdin", undefined)).toBe("from stdin")
    expect(mergeInteractiveInput("from stdin", "from flag")).toBe("from stdin\nfrom flag")
  })

  test("constructs a fresh authenticated client for a replacement endpoint", async () => {
    const authorization: Array<string | null> = []
    const initial = Bun.serve({
      port: 0,
      fetch() {
        return Response.json({
          version: MAI_CODE_VERSION,
          pid: process.pid,
          urls: [],
          paths: { tmp: "/tmp/mai" },
        })
      },
    })
    const replacement = Bun.serve({
      port: 0,
      fetch(request) {
        authorization.push(request.headers.get("authorization"))
        return Response.json({
          version: MAI_CODE_VERSION,
          pid: process.pid,
          urls: [],
          paths: { tmp: "/tmp/mai" },
        })
      },
    })
    const controller = new AbortController()
    let signal: AbortSignal | undefined

    try {
      const connection = createMiniConnection({
        endpoint: { url: initial.url.toString() },
        reconnect: async (next) => {
          signal = next
          return {
            url: replacement.url.toString(),
            auth: { type: "basic", username: "replacement", password: "secret" },
          }
        },
      })
      const client = await connection.reconnect?.(controller.signal)
      if (!client) throw new Error("Expected a replacement client")
      await client.server.info()

      expect(client).not.toBe(connection.sdk)
      expect(signal).toBe(controller.signal)
      expect(authorization).toEqual([`Basic ${btoa("replacement:secret")}`])
      expect(createMiniConnection({ endpoint: { url: initial.url.toString() } }).reconnect).toBeUndefined()
    } finally {
      initial.stop(true)
      replacement.stop(true)
    }
  })

  test("re-resolves a managed target when the endpoint moves before transport construction", async () => {
    const initial = MaiCode.make({ baseUrl: "https://initial.mai.test" })
    const replacement = MaiCode.make({ baseUrl: "https://replacement.mai.test" })
    const controller = new AbortController()
    const seen: (typeof initial)[] = []
    let reconnects = 0

    const result = await resolveMiniTarget({
      sdk: initial,
      reconnect: async (signal) => {
        expect(signal).toBe(controller.signal)
        reconnects++
        if (reconnects === 1) throw new Error("service still moving")
        return replacement
      },
      signal: controller.signal,
      resolve: async (sdk) => {
        seen.push(sdk)
        if (sdk === initial) throw new ClientError("Transport")
        return "ses-replacement"
      },
    })

    expect(seen).toEqual([initial, replacement])
    expect(reconnects).toBe(2)
    expect(result).toEqual({ sdk: replacement, value: "ses-replacement" })
  })

  test("merges non-interactive argument and stdin input", () => {
    expect(mergeNonInteractiveInput("from args", "from stdin")).toBe("from args\nfrom stdin")
    expect(mergeNonInteractiveInput(undefined, "from stdin")).toBe("from stdin")
  })

  test("parses model variants from the model reference", () => {
    expect(JSON.stringify(parseRunModel("openrouter/openai/gpt-5#high"))).toBe(
      JSON.stringify({ model: { providerID: "openrouter", modelID: "openai/gpt-5" }, variant: "high" }),
    )
    expect(parseSessionTargetModel("openrouter/openai/gpt-5#high")).toEqual({
      providerID: "openrouter",
      id: "openai/gpt-5",
      variant: "high",
    })
  })

  test("is registered in the preview CLI", async () => {
    const result = await renderHelp(["--help"])

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toMatch(/^ {2}mini[ \t]+Démarrer l’interface interactive minimale\r?$/m)
    expect(result.stdout).toMatch(/^ {2}run[ \t]+Exécuter mAI Code avec un message\r?$/m)
  })

  test("exposes run without legacy interactive, attach, or command modes", async () => {
    const result = await renderHelp(["run", "--help"])

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("--server string")
    expect(result.stdout).not.toContain("--interactive")
    expect(result.stdout).not.toContain("--variant")
    expect(result.stdout).not.toContain("--attach")
    expect(result.stdout).not.toContain("--command")
  })

  test("keeps option-like prompt text after the argument separator", async () => {
    const result = await cli(["run", "--server", "http://127.0.0.1:1", "--", "--foo"])

    expect(result.exitCode).toBe(1)
    expect(result.stderr).not.toContain("Vous devez fournir un message")
  }, 20_000)

  test("passes explicit selections to session creation without catalog preflight", async () => {
    const requests: string[] = []
    let session: unknown
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        const url = new URL(request.url)
        requests.push(url.pathname)
        if (url.pathname === "/api/info")
          return Response.json({
            version: MAI_CODE_VERSION,
            pid: process.pid,
            urls: [],
            paths: { tmp: "/tmp/mai" },
          })
        if (url.pathname === "/api/location")
          return Response.json({ directory: process.cwd(), project: { id: "global", directory: process.cwd() } })
        if (url.pathname === "/api/session") {
          session = await request.json()
          return new Response("boom", { status: 500 })
        }
        return new Response(undefined, { status: 404 })
      },
    })

    try {
      const result = await cli([
        "run",
        "--server",
        server.url.toString(),
        "--model",
        "definitely/missing",
        "--agent",
        "definitely-missing",
        "hi",
      ])

      expect(result.exitCode).toBe(1)
      expect(result.stderr).toContain("UnexpectedStatus")
      expect(session).toMatchObject({
        agent: "definitely-missing",
        model: { providerID: "definitely", id: "missing" },
      })
      expect(requests).not.toContain("/api/model")
      expect(requests).not.toContain("/api/agent")
      expect(requests).not.toContain("/api/location/wait")
    } finally {
      server.stop(true)
    }
  }, 20_000)

  test("reports pre-admission errors as JSON", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        if (new URL(request.url).pathname === "/api/session") return new Response("boom", { status: 500 })
        return Response.json({
          version: "incompatible",
          pid: process.pid,
          urls: [],
          paths: { tmp: "/tmp/mai" },
        })
      },
    })

    try {
      const result = await cli(["run", "--format", "json", "--server", server.url.toString(), "hi"])

      expect(result.exitCode).toBe(1)
      expect(JSON.parse(result.stdout)).toMatchObject({
        type: "error",
        sessionID: "",
        error: { type: "unknown", message: "UnexpectedStatus: 500" },
      })
    } finally {
      server.stop(true)
    }
  }, 20_000)

  test("reports server connection errors as JSON", async () => {
    const result = await cli(["run", "--format", "json", "--server", "http://127.0.0.1:1", "hi"])

    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({
      type: "error",
      sessionID: "",
      error: {
        type: "unknown",
        message: expect.stringMatching(/^Impossible de joindre le serveur à http:\/\/127\.0\.0\.1:1 : \S/),
      },
    })
  }, 20_000)

  test("uses the shared V2 server option instead of an attach command", async () => {
    const result = await renderHelp(["mini", "--help"])

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("--server string")
    expect(result.stdout).toContain("--prompt, -p string")
    expect(result.stdout).toContain("--replay")
    expect(result.stdout).toContain("--no-replay pour désactiver")
    expect(result.stdout).toContain("--replay-limit integer")
    expect(result.stdout).toContain("Limiter la restauration aux N derniers messages (par défaut : 200)")
    expect(result.stdout).not.toContain("SUBCOMMANDS")
  })

  test("routes local and explicit-server invocations into mini", async () => {
    const result = await cli(["mini", "--no-replay", "--server", "http://127.0.0.1:1"])

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain("mai mini requiert un terminal TTY sur stdout")
  }, 20_000)
})
