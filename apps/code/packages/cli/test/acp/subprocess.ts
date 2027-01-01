import type { InitializeResponse, NewSessionResponse } from "@agentclientprotocol/sdk"
import { writeStoredMaiSession } from "@mdevs/mai-auth"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { isolatedEnv } from "../fixture/environment"

type JsonRpcRequest = {
  readonly jsonrpc: "2.0"
  readonly id: number
  readonly method: string
  readonly params?: unknown
}

type JsonRpcError = {
  readonly code: number
  readonly message?: string
  readonly data?: unknown
}

type JsonRpcResponse<T> = {
  readonly jsonrpc: "2.0"
  readonly id: number
  readonly result?: T
  readonly error?: JsonRpcError
}

type JsonRpcMessage = Record<string, unknown>

type Waiter = {
  readonly predicate: (message: JsonRpcMessage) => boolean
  readonly resolve: (message: JsonRpcMessage) => void
  readonly reject: (error: Error) => void
  readonly description: string
}

type AcpProcess = {
  readonly pid: number
  readonly exited: Promise<number>
  readonly request: <T>(method: string, params?: unknown) => Promise<JsonRpcResponse<T>>
  readonly waitForMessage: (predicate: Waiter["predicate"], description: string) => Promise<JsonRpcMessage>
  readonly close: () => Promise<number>
  readonly stderr: () => string
  readonly [Symbol.asyncDispose]: () => Promise<void>
}

export async function createAcpFixture(
  options: { readonly respond?: (request: unknown) => string | Response | Promise<string | Response> } = {},
) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mai-cli-acp-"))
  const home = path.join(root, "workspace")
  const config = path.join(root, "config")
  const models = path.join(root, "models.json")
  await Promise.all([fs.mkdir(home, { recursive: true }), fs.mkdir(config, { recursive: true })])

  const requests: unknown[] = []
  const llm = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const pathname = new URL(request.url).pathname
      if (request.method === "GET" && pathname === "/api/code/v1/models") {
        return Response.json({
          data: [
            {
              id: "test-model",
              name: "Test Model",
              ownedBy: "mai",
              maxContext: 100_000,
              maxOutput: 10_000,
              reasoning: true,
              toolcall: true,
              vision: true,
            },
            {
              id: "second-model",
              name: "Second Test Model",
              ownedBy: "mai",
              maxContext: 100_000,
              maxOutput: 10_000,
              reasoning: true,
              toolcall: true,
              vision: true,
            },
          ],
        })
      }
      if (
        request.method !== "POST" ||
        (pathname !== "/v1/chat/completions" && pathname !== "/api/code/v1/chat/completions")
      ) {
        return new Response("Not found", { status: 404 })
      }
      const body: unknown = await request.json().catch(() => undefined)
      requests.push(body)
      const result = await (options.respond?.(body) ?? "accepted")
      if (result instanceof Response) return result
      return new Response(completion(result), {
        headers: { "content-type": "text/event-stream" },
      })
    },
  })
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")
  const payload = Buffer.from(
    JSON.stringify({
      sub: "acp-test",
      email: "acp@mai.fr",
      tier: "pro",
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString("base64url")
  const sessionEnv = isolatedEnv(root)
  writeStoredMaiSession(
    {
      token: `${header}.${payload}.sig`,
      email: "acp@mai.fr",
      tier: "pro",
      updatedAt: new Date().toISOString(),
    },
    { env: sessionEnv },
  )
  await Bun.write(path.join(config, "mai.json"), JSON.stringify({ update: "disable", model: "mai/test-model" }))
  await Bun.write(models, "{}")

  const processes = new Set<AcpProcess>()
  return {
    root,
    home,
    llm: { requests },
    spawn() {
      const acp = spawnAcp({
        env: isolatedEnv(root, {
          USERPROFILE: root,
          MAI_CODE_API_BASE: `http://127.0.0.1:${llm.port}/api/code`,
          MAI_CODE_CONFIG: undefined,
          MAI_CODE_CONFIG_CONTENT: undefined,
          MAI_CODE_DISABLE_AUTOUPDATE: "true",
          MAI_CODE_DISABLE_MODELS_FETCH: "0",
          MAI_CODE_MODELS_PATH: models,
          // The scripted model calls read and shell directly, which full_codemode moves inside execute.
          MAI_CODE_FLAGS: "-full_codemode",
        }),
      })
      processes.add(acp)
      return acp
    },
    async [Symbol.asyncDispose]() {
      const processResults = await Promise.allSettled(
        [...processes].map((process) => process.close().catch(() => process[Symbol.asyncDispose]())),
      )
      const serverResults = await Promise.allSettled([llm.stop(true)])
      const directoryResults = await Promise.allSettled([removeRoot(root)])
      const failure = [...processResults, ...serverResults, ...directoryResults].find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      )
      if (failure) throw failure.reason
    },
  }
}

// ACP exits without waiting for its standalone server, which holds files under root until its own teardown ends.
// On Windows removal fails with EBUSY until then, which can outlast fs.rm's own retries, so retry for longer.
async function removeRoot(root: string, deadline = Date.now() + 15_000): Promise<void> {
  try {
    await fs.rm(root, { recursive: true, force: true })
  } catch (error) {
    const busy = !!error && typeof error === "object" && "code" in error && error.code === "EBUSY"
    if (!busy || Date.now() >= deadline) throw error
    await Bun.sleep(100)
    return removeRoot(root, deadline)
  }
}

export function initialize(acp: AcpProcess) {
  // A cold agent starts its own server and loads its plugins before it can answer; on the merge lane's loaded box
  // that has taken over 20 s, so the first request waits on the answer itself, within the suite's 60 s test timeout.
  return acp
    .request<InitializeResponse>("initialize", {
      protocolVersion: 1,
      clientCapabilities: { _meta: { "terminal-auth": true } },
      clientInfo: { name: "mai-local-acp", version: "0.1.0" },
    })
    .then(expectOk)
}

export function newSession(acp: AcpProcess, cwd: string) {
  return acp.request<NewSessionResponse>("session/new", { cwd, mcpServers: [] }).then(expectOk)
}

export function expectOk<T>(response: JsonRpcResponse<T>) {
  if (response.error) throw new Error(`ACP request failed: ${JSON.stringify(response.error)}`)
  if (response.result === undefined) throw new Error("ACP response did not include a result")
  return response.result
}

/** A streamed completion that calls one tool. */
export function toolCallStream(id: string, name: string, input: unknown) {
  const chunks = [
    {
      choices: [
        {
          delta: {
            role: "assistant",
            tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: "" } }],
          },
          finish_reason: null,
        },
      ],
      usage: null,
    },
    {
      choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(input) } }] } }],
      usage: null,
    },
    { choices: [{ delta: {}, finish_reason: "tool_calls" }], usage: null },
    { choices: [], usage: { prompt_tokens: 10, completion_tokens: 1, total_tokens: 11 } },
  ]
  return new Response(`${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`, {
    headers: { "content-type": "text/event-stream" },
  })
}

function spawnAcp(input: { readonly env: Record<string, string | undefined> }): AcpProcess {
  // MAI_CODE_ACP_TEST_BIN runs the suites against another ACP binary, such as the Rust client.
  const override = process.env.MAI_CODE_ACP_TEST_BIN
  const child = Bun.spawn(override ? [override, "acp"] : [process.execPath, "run", "src/index.ts", "acp"], {
    cwd: path.join(import.meta.dir, "../.."),
    env: input.env,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  })
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  const errorDecoder = new TextDecoder()
  const messages: JsonRpcMessage[] = []
  const waiters: Waiter[] = []
  let nextID = 1
  let failure: Error | undefined
  let stderr = ""
  let inputClosed = false
  let disposed = false

  const fail = (error: Error) => {
    if (failure) return
    failure = error
    // Names what each pending wait was for. When a wait hangs until the test timeout, the runner kills the agent, and
    // this rejection carries the description and the agent's stderr.
    waiters
      .splice(0)
      .forEach((waiter) => waiter.reject(new Error(`${error.message} (waiting for ${waiter.description})`)))
  }

  const dispatch = (message: JsonRpcMessage) => {
    const index = waiters.findIndex((waiter) => waiter.predicate(message))
    if (index === -1) {
      messages.push(message)
      return
    }
    waiters.splice(index, 1)[0].resolve(message)
  }

  const errors = (async () => {
    const reader = child.stderr.getReader()
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      stderr += errorDecoder.decode(chunk.value, { stream: true })
    }
    stderr += errorDecoder.decode()
  })()

  const output = (async () => {
    const reader = child.stdout.getReader()
    let buffered = ""
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      buffered += decoder.decode(chunk.value, { stream: true })
      while (true) {
        const newline = buffered.indexOf("\n")
        if (newline === -1) break
        const line = buffered.slice(0, newline).trim()
        buffered = buffered.slice(newline + 1)
        if (line) dispatch(parseMessage(line))
      }
    }
    buffered += decoder.decode()
    if (buffered.trim()) dispatch(parseMessage(buffered.trim()))
    // Read the last stderr lines, which usually name the crash, before reporting it. A process the agent started can
    // inherit stderr and keep it open, so stop waiting for it once the agent itself has exited.
    await Promise.race([errors.catch(() => undefined), child.exited])
    fail(new Error(`ACP exited before another response${stderr ? `: ${stderr}` : ""}`))
  })().catch((error) => fail(asError(error)))

  // A waiter settles when its message arrives or the process fails; a message that never comes hangs until the test
  // timeout rather than racing a wall-clock budget that a cold agent on a loaded runner can exceed.
  const take = (predicate: (message: JsonRpcMessage) => boolean, description: string) => {
    const index = messages.findIndex(predicate)
    if (index !== -1) return Promise.resolve(messages.splice(index, 1)[0])
    if (failure) return Promise.reject(failure)
    return new Promise<JsonRpcMessage>((resolve, reject) => waiters.push({ predicate, resolve, reject, description }))
  }

  const write = async (message: JsonRpcRequest) => {
    if (inputClosed) throw new Error("ACP stdin is closed")
    await child.stdin.write(encoder.encode(`${JSON.stringify(message)}\n`))
    await child.stdin.flush()
  }

  const request = <T>(method: string, params?: unknown) => {
    const id = nextID++
    const message: JsonRpcRequest =
      params === undefined ? { jsonrpc: "2.0", id, method } : { jsonrpc: "2.0", id, method, params }
    return write(message).then(async () => {
      const response = await take((message) => isResponse(message) && message.id === id, `${method} response`)
      if (!isResponse<T>(response)) throw new Error(`Invalid ACP response: ${JSON.stringify(response)}`)
      return response
    })
  }

  return {
    pid: child.pid,
    exited: child.exited,
    request,
    waitForMessage: take,
    async close() {
      if (!inputClosed) {
        inputClosed = true
        await child.stdin.end()
      }
      const exitCode = await child.exited
      await Promise.all([output, errors])
      if (exitCode !== 0) throw new Error(`ACP exited with ${exitCode}: ${stderr}`)
      return exitCode
    },
    stderr: () => stderr,
    async [Symbol.asyncDispose]() {
      if (disposed) return
      disposed = true
      if (child.exitCode === null) child.kill("SIGKILL")
      await child.exited
      await Promise.all([output, errors])
    },
  }
}

function parseMessage(line: string): JsonRpcMessage {
  const message: unknown = JSON.parse(line)
  if (!isJsonRpcMessage(message)) throw new Error(`Invalid ACP message: ${line}`)
  return message
}

function isJsonRpcMessage(message: unknown): message is JsonRpcMessage {
  return !!message && typeof message === "object" && !Array.isArray(message)
}

function isResponse<T>(message: JsonRpcMessage): message is JsonRpcMessage & JsonRpcResponse<T> {
  return message.jsonrpc === "2.0" && typeof message.id === "number" && !("method" in message)
}

function asError(error: unknown) {
  return error instanceof Error ? error : new Error(String(error))
}

function completion(text: string) {
  const chunks = [
    { choices: [{ delta: { role: "assistant" }, finish_reason: null }], usage: null },
    { choices: [{ delta: { content: text }, finish_reason: null }], usage: null },
    { choices: [{ delta: {}, finish_reason: "stop" }], usage: null },
    {
      choices: [],
      usage: { prompt_tokens: 10, completion_tokens: 1, total_tokens: 11 },
    },
  ]
  return `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`
}
