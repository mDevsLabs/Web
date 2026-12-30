export * as CodeModeFetch from "./fetch.js"

import { Extension, Host } from "@mdevs/mai-codemode"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { isRecord } from "@mdevs/mai-util/record"
import { Effect, Option, Result, Schema } from "effect"
import path from "path"
import { Environment } from "../environment/index.js"
import { FileAccess } from "../file-access.js"
import { Location } from "../location.js"
import { Permission } from "../permission.js"
import { safeEgressFetch } from "../security/egress-fetch.js"
import { Worktree } from "../worktree.js"
import { CodeModeApi } from "./api.js"
import { CodeModeBun } from "./bun.js"
import { CodeModeExecution } from "./execution.js"
import { CodeModeFile } from "./file.js"

const TIMEOUT_MS = 30_000

type Init = {
  readonly method?: string
  readonly headers?: Record<string, string> | Array<[string, string]>
  readonly body?: string | Uint8Array<ArrayBuffer> | ArrayBuffer | URLSearchParams | Blob
  readonly redirect?: "follow" | "manual" | "error"
  readonly signal?: AbortSignal | null
}

// A file() handle or BunFile reaches here as a plain copy, which `globalThis.fetch` would send as "[object Object]",
// as it would any other object, such as a response or its stream.
const resolveBody = (value: Init["body"]) =>
  Effect.gen(function* () {
    const fromFile = yield* CodeModeFile.body(value)
    const body = fromFile === value ? yield* CodeModeBun.body(value) : fromFile
    if (
      typeof body === "object" &&
      body !== null &&
      !(body instanceof Uint8Array) &&
      !(body instanceof ArrayBuffer) &&
      !(body instanceof URLSearchParams) &&
      !(body instanceof Blob)
    )
      return yield* Effect.fail(
        new TypeError(
          "A fetch body must be a string, a Uint8Array, an ArrayBuffer, URLSearchParams, or a file from file().",
        ),
      )
    return body
  })

const readStreamBytes = (stream: ReadableStream<Uint8Array>, maxBytes: number) =>
  Effect.tryPromise({
    try: async () => {
      const reader = stream.getReader()
      const chunks: Uint8Array[] = []
      let total = 0
      try {
        while (true) {
          const step = await reader.read()
          if (step.done) break
          if (step.value.byteLength === 0) continue
          total += step.value.byteLength
          if (total > maxBytes) {
            await reader.cancel().catch(() => undefined)
            throw new RangeError(`Corps de requête trop volumineux (${total} octets > ${maxBytes}).`)
          }
          chunks.push(step.value)
        }
      } finally {
        reader.releaseLock()
      }
      if (chunks.length === 0) return new Uint8Array(0)
      if (chunks.length === 1) return chunks[0]!
      const out = new Uint8Array(total)
      let offset = 0
      for (const chunk of chunks) {
        out.set(chunk, offset)
        offset += chunk.byteLength
      }
      return out
    },
    catch: (error) => (error instanceof Error ? error : new Error(String(error))),
  })

const isMaiProtocol = (url: string, parsed: URL | null) =>
  parsed?.protocol === "mai-code:" ||
  parsed?.protocol === "maicli:" ||
  /^(?:mai-code|maicli):/i.test(url.replace(/[\t\n\r]/g, "").trim())

const fetch = (input: string | URL, given: Init = {}) =>
  Effect.gen(function* () {
    // Rules match the URL as written. The fragment is never sent, and would keep a rule for the exact URL from
    // matching.
    const url = String(input).split("#")[0]
    const parsed = URL.parse(url)
    if (given.signal !== undefined && given.signal !== null && !(given.signal instanceof AbortSignal))
      return yield* Effect.fail(new TypeError("fetch signal must be an AbortSignal."))
    // Rules match the URL, so `https://user@evil.com` would slip past a rule for `https://evil.com/*`.
    if (parsed?.username || parsed?.password)
      return yield* Effect.fail(new TypeError("fetch cannot be used with credentials in the URL."))
    if (isMaiProtocol(url, parsed)) return yield* fetchMaiCode(url, given)
    if (parsed?.protocol === "file:")
      return yield* Effect.fail(new Error("fetch cannot be used for filesystem access."))

    const initialFileBody = yield* CodeModeFile.streamBody(given.body)
    const init: Init = initialFileBody
      ? {
          ...given,
          headers: yield* Effect.try({
            try: () => withFileHeaders(given.headers, initialFileBody),
            catch: (error) => (error instanceof TypeError ? error : new TypeError(String(error))),
          }),
          body: undefined,
        }
      : { ...given, body: yield* resolveBody(given.body) }

    const execution = yield* CodeModeExecution.Service
    const permission = yield* Permission.Service
    yield* ask(permission, url, {
      action: "webfetch",
      resources: [url],
      save: Permission.site(url),
      metadata: display([input, init]),
      ...Permission.invocation(execution),
    })
    // Redirects are followed inside safeEgressFetch so each new URL meets the same webfetch deny rules.
    const check = (next: string) =>
      permission.assertNotDenied({
        action: "webfetch",
        resources: [next],
        metadata: { ...display([next, init]), redirectedFrom: url },
        ...Permission.invocation(execution),
      })
    const signal = AbortSignal.any([execution.signal, init.signal ?? AbortSignal.timeout(TIMEOUT_MS)])

    // SEC-15 : exécution via safeEgressFetch (DNS pinning + blocage IP privées/loopback/métadonnées à chaque saut).
    const reqHeaders: Record<string, string> = {}
    new Headers(init.headers).forEach((value, key) => {
      reqHeaders[key] = value
    })
    let reqBody: string | Uint8Array | undefined
    const methodUpper = (init.method ?? "GET").toUpperCase()
    if (initialFileBody && methodUpper !== "GET" && methodUpper !== "HEAD") {
      reqBody = yield* Effect.acquireUseRelease(
        initialFileBody.open(),
        (stream) => readStreamBytes(stream, CodeModeFile.MAX_READ_BYTES),
        (stream) => (stream.locked ? Effect.void : Effect.tryPromise(() => stream.cancel()).pipe(Effect.ignore)),
      )
    } else if (typeof init.body === "string" || init.body instanceof Uint8Array) {
      reqBody = init.body
    } else if (init.body instanceof ArrayBuffer) {
      reqBody = new Uint8Array(init.body)
    } else if (init.body instanceof URLSearchParams) {
      reqBody = init.body.toString()
      if (!Object.keys(reqHeaders).some((k) => k.toLowerCase() === "content-type")) {
        reqHeaders["content-type"] = "application/x-www-form-urlencoded;charset=UTF-8"
      }
    } else if (init.body instanceof Blob) {
      const blob = init.body
      reqBody = new Uint8Array(
        yield* Effect.tryPromise({
          try: () => blob.arrayBuffer(),
          catch: (e) => (e instanceof Error ? e : new Error(String(e))),
        }),
      )
    }
    const result = yield* Effect.tryPromise({
      try: () =>
        safeEgressFetch(url, {
          method: init.method ?? "GET",
          headers: reqHeaders,
          body: reqBody,
          redirect: init.redirect ?? "follow",
          maxRedirects: MAX_REDIRECTS,
          timeoutMs: TIMEOUT_MS,
          signal,
          onRedirect: async (next) => {
            await Effect.runPromise(check(next))
          },
        }),
      catch: (error) => (error instanceof Error ? error : new Error(String(error))),
    })
    const statusWithoutBody = result.status === 204 || result.status === 205 || result.status === 304
    const response = new Response(statusWithoutBody ? null : new Uint8Array(result.body), {
      status: result.status,
      statusText: result.statusText,
      headers: result.headers,
    })
    return streamingResponse(response, result.redirected)
  })

// The feedback is the user talking to the model, so it must reach the program as the error's message.
const ask = (permission: Permission.Interface, url: string, request: Parameters<Permission.Interface["assert"]>[0]) =>
  permission
    .assert(request)
    .pipe(
      Effect.catchTag("Permission.CorrectedError", (error) =>
        Effect.fail(new Error(`The user rejected fetching ${url}: ${error.feedback}`)),
      ),
    )

const MAX_REDIRECTS = 20
const redirectStatuses = new Set([301, 302, 303, 307, 308])
const apiMethods = new Set(["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"])

const strippedApiHeaders = ["authorization", "cookie", "host", "origin"]
const parseJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

const isSessionWrite = (method: string, pathname: string) =>
  (method === "POST" && pathname === "/api/session") || (method === "PATCH" && /^\/api\/session\/[^/]+$/.test(pathname))

const readJsonRecord = (body: NonNullable<Init["body"]>) =>
  Effect.gen(function* () {
    if (
      typeof body !== "string" &&
      !(body instanceof Blob) &&
      !(body instanceof Uint8Array) &&
      !(body instanceof ArrayBuffer)
    )
      return undefined
    // Request.json() and HttpApiBuilder strip a single leading UTF-8 BOM, while JSON.parse rejects it.
    // Blob.text() and TextDecoder.decode() already strip a leading BOM by default.
    const text =
      typeof body === "string"
        ? body.startsWith("\uFEFF")
          ? body.slice(1)
          : body
        : body instanceof Blob
          ? yield* Effect.tryPromise({
              try: () => body.text(),
              catch: (error) => (error instanceof Error ? error : new Error(String(error))),
            })
          : new TextDecoder().decode(body)
    const parsed = parseJson(text)
    return Option.isSome(parsed) && isRecord(parsed.value) ? parsed.value : undefined
  })

const authorizeDirectories = (
  directories: ReadonlyArray<string>,
  location: Option.Option<Location.Service["Service"]>,
  execution: FileAccess.Invocation,
  url: string,
) =>
  Effect.gen(function* () {
    const access = yield* Effect.serviceOption(FileAccess.Service)
    if (Option.isNone(access)) return
    const environment = yield* Effect.serviceOption(Environment.Service)
    const base = Option.isSome(location)
      ? {
          absolute: location.value.directory,
          environment: { id: Option.isSome(environment) ? environment.value.id : Environment.localID },
        }
      : undefined
    // The server passes directories to AbsolutePath.make as-is (relative to its own cwd, without expanding ~), so
    // reject non-absolute paths instead of resolving them against the session directory.
    const relative = directories.find((dir) => !path.isAbsolute(dir))
    if (relative !== undefined)
      return yield* Effect.fail(new TypeError(`mai-code:// directory must be an absolute path: "${relative}".`))
    const resolved = yield* Effect.forEach(directories, (dir) =>
      access.value.resolve({
        path: dir,
        kind: "directory",
        ...(base ? { base } : {}),
      }),
    )
    const external = resolved.filter((item) => item.externalDirectory !== undefined)
    if (external.length === 0) return
    const worktree = yield* Effect.serviceOption(Worktree.Service)
    const worktrees =
      Option.isSome(worktree) && Option.isSome(location) && location.value.project
        ? yield* worktree.value
            .list({ projectID: location.value.project.id })
            .pipe(Effect.catchTag("Project.NotFoundError", () => Effect.succeed([])))
        : []
    const unauthorized = external.filter(
      (item) => !worktrees.some((entry) => FSUtil.contains(entry.directory, item.absolute)),
    )
    if (unauthorized.length === 0) return
    yield* access.value
      .authorizeExternal(unauthorized, execution)
      .pipe(
        Effect.catchTag("Permission.CorrectedError", (error) =>
          Effect.fail(new Error(`The user rejected fetching ${url}: ${error.feedback}`)),
        ),
      )
  })

const bodyPreview = (body: Init["body"] | null | undefined) => {
  if (typeof body === "string" || body instanceof URLSearchParams) {
    const text = typeof body === "string" ? body : body.toString()
    if (!text) return undefined
    return text.length > 500 ? `${text.slice(0, 500)}…` : text
  }
  if (body instanceof Blob) return body.size ? `<${body.size} bytes>` : undefined
  if (body instanceof Uint8Array || body instanceof ArrayBuffer)
    return body.byteLength ? `<${body.byteLength} bytes>` : undefined
  return undefined
}

// No timeout: the request runs in this process and ends with the execute call.
const fetchMaiCode = (url: string, init: Init) =>
  Effect.gen(function* () {
    const execution = yield* CodeModeExecution.Service
    const permission = yield* Permission.Service
    const pathValue = yield* CodeModeApi.path(url)
    const target = new URL(`${CodeModeApi.origin}${pathValue}`)
    // The server lets `?auth_token=` override the injected `authorization` header.
    if (target.searchParams.has("auth_token"))
      return yield* Effect.fail(new TypeError("mai-code:// URLs cannot include the auth_token query parameter."))
    const method = typeof init.method === "string" ? init.method.toUpperCase() : init.method === undefined ? "GET" : ""
    // Match `mai api`'s methods: wildcards would widen the saved rule, and Bun's Request turns unknown methods into GET.
    if (!apiMethods.has(method))
      return yield* Effect.fail(new TypeError(`Unsupported HTTP method "${String(init.method)}" for mai-code:// URLs.`))
    const api = Option.getOrElse(yield* Effect.serviceOption(CodeModeApi.Service), () => CodeModeApi.unavailable)
    if (!CodeModeApi.isAvailable(api)) return streamingResponse(yield* api.fetch(new Request(target.href)), false)
    const signal = init.signal ? AbortSignal.any([execution.signal, init.signal]) : execution.signal
    if (signal.aborted)
      return yield* Effect.fail(
        signal.reason instanceof Error ? signal.reason : new DOMException("The operation was aborted.", "AbortError"),
      )
    const pattern = CodeModeApi.matchedPattern(method, target.pathname)
    if (!pattern) return yield* Effect.fail(new Error(CodeModeApi.disallowed(method, target.pathname)))
    const headers = yield* Effect.try({
      try: () => new Headers(init.headers),
      catch: (error) => (error instanceof TypeError ? error : new TypeError(String(error))),
    })
    strippedApiHeaders.forEach((name) => headers.delete(name))
    const body = method === "GET" || method === "HEAD" ? undefined : yield* resolveBody(init.body)
    const sessionWrite = isSessionWrite(method, target.pathname)
    const worktreeWrite = (method === "POST" || method === "DELETE") && target.pathname === "/api/worktree"
    const projectUpdate = method === "PATCH" && /^\/api\/project\/[^/]+$/.test(target.pathname)
    const json =
      body !== undefined && body !== null && (sessionWrite || worktreeWrite || projectUpdate)
        ? yield* readJsonRecord(body)
        : undefined
    if (sessionWrite && json && Object.hasOwn(json, "permissions"))
      return yield* Effect.fail(new Error("mai-code:// cannot set session permissions."))
    const bodyDirectory =
      method === "POST" && target.pathname === "/api/session" && json && isRecord(json.location)
        ? json.location.directory
        : worktreeWrite && json
          ? json.directory
          : projectUpdate && json
            ? json.canonical
            : undefined
    const canonical = `mai-code://${pathValue}`
    const queryDirectories = target.searchParams.getAll("location[directory]").filter((value) => value.length > 0)
    const headerDirectory = headers.get("x-mai-directory")
    const decodedHeaderDirectory = headerDirectory
      ? Result.getOrElse(
          Result.try(() => decodeURIComponent(headerDirectory)),
          () => headerDirectory,
        )
      : undefined
    // The server prefers location[directory] over x-mai-directory; check every supplied value (and body
    // directories) so a second directory cannot be smuggled past external_directory.
    const directory = target.searchParams.get("location[directory]") || decodedHeaderDirectory
    const directories = Array.from(
      new Set([
        ...queryDirectories,
        ...(decodedHeaderDirectory ? [decodedHeaderDirectory] : []),
        ...(typeof bodyDirectory === "string" && bodyDirectory.length > 0 ? [bodyDirectory] : []),
      ]),
    )
    const location = yield* Effect.serviceOption(Location.Service)
    if (directories.length > 0) yield* authorizeDirectories(directories, location, execution, canonical)
    const preview = bodyPreview(body)
    yield* ask(permission, canonical, {
      action: "mai_api",
      resources: [`${method} ${target.pathname}`],
      save: [pattern],
      metadata: {
        input: {
          method,
          url: canonical,
          ...(directory ? { directory } : {}),
          ...(preview ? { body: preview } : {}),
        },
      },
      ...Permission.invocation(execution),
    })
    if (method !== "GET" && method !== "HEAD" && typeof body === "string" && !headers.has("content-type"))
      headers.set("content-type", "application/json")
    // Without a directory the server would answer for its own default Location, not the session's.
    if (Option.isSome(location) && !headers.get("x-mai-directory") && !target.searchParams.get("location[directory]"))
      headers.set("x-mai-directory", encodeURIComponent(location.value.directory))
    const response = yield* api.fetch(
      new Request(target.href, {
        method,
        headers,
        body,
        signal,
      }),
    )
    if (
      redirectStatuses.has(response.status) &&
      response.headers.get("location") !== null &&
      init.redirect === "error"
    ) {
      yield* Effect.tryPromise({ try: async () => response.body?.cancel(), catch: (error) => error })
      return yield* Effect.fail(new TypeError(`fetch got a redirect from ${url} with redirect: "error".`))
    }
    return streamingResponse(response, false)
  })

const withFileHeaders = (given: Init["headers"], file: CodeModeFile.StreamBody): Array<[string, string]> => {
  const headers = new Headers(given)
  if (!headers.has("content-type")) headers.set("content-type", file.type)
  if (file.size !== undefined && !headers.has("content-length")) headers.set("content-length", String(file.size))
  return Array.from(headers)
}

/**
 * A fetch response's body is live host state that a snapshot cannot keep: psychoscript refuses to suspend a run whose
 * saved state would still reach the response, its body, or a reader or iterator taken from it, while the body can still
 * deliver data. It decides that from what the snapshot reaches, so a response the script dropped never blocks.
 */
const streamingResponse = (response: Response, redirected: boolean) =>
  new Extension.StreamingResponse(response, redirected)

export const extension = Extension.make({
  name: "fetch",
  globals: {
    fetch: Host.fn((args) => fetch(args[0] as string | URL, (args[1] ?? {}) as Init), {
      type: "async",
      // Only a GET or HEAD in flight is aborted and sent again when the run resumes; anything else is not retried,
      // so a run with one in flight cannot be suspended.
      idempotent: (args) => {
        const init = args[1]
        // fetch only accepts a string method, and a request with anything else may be a write it would reject. Never
        // treat one as a read: the suspend would abort it and a resume would send it again.
        if (isRecord(init) && init.method !== undefined && typeof init.method !== "string") return false
        const method = isRecord(init) && typeof init.method === "string" ? init.method.toUpperCase() : "GET"
        return method === "GET" || method === "HEAD"
      },
      takesFunctions: true,
    }),
  },
})

/** What to show for a fetch call: its method and URL. */
export const display = (args: ReadonlyArray<unknown>) => {
  const [input, init] = args
  const method = isRecord(init) && init.method !== undefined ? String(init.method).toUpperCase() : "GET"
  return { method, url: String(input) }
}
