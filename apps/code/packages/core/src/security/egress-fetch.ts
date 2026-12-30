import http from "node:http"
import https from "node:https"
import { EgressPolicy } from "@mdevs/mai-plugin-browser/egress-policy"

/**
 * Client HTTP(S) anti-SSRF partagé (SEC-06, SEC-15, SEC-45).
 *
 * Réutilise directement `EgressPolicy` de `@mdevs/mai-plugin-browser/egress-policy`
 * (source de vérité unique : classification IP, blocage loopback/privé/link-local/
 * métadonnées, DNS pinning) et épingle la socket TCP sur l'IP déjà vérifiée à
 * chaque saut de redirection (immunité DNS rebinding).
 */

export const DEFAULT_MAX_REDIRECTS = 10
export const DEFAULT_MAX_RESPONSE_BYTES = 10 * 1024 * 1024
export const DEFAULT_EGRESS_TIMEOUT_MS = 30_000

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const sharedPinStore = EgressPolicy.createPinStore()

export interface SafeEgressOptions {
  readonly method?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: string | Uint8Array
  readonly timeoutMs?: number
  readonly maxBytes?: number
  readonly maxRedirects?: number
  readonly redirect?: "follow" | "manual" | "error"
  readonly signal?: AbortSignal
  readonly resolve?: EgressPolicy.Resolver
  readonly reservedLocalPorts?: () => ReadonlySet<number>
  readonly onRedirect?: (nextUrl: string, fromUrl: string) => Promise<void> | void
}

export interface SafeEgressResponse {
  readonly status: number
  readonly statusText: string
  readonly url: string
  readonly redirected: boolean
  readonly headers: Record<string, string>
  readonly body: Buffer
}

export async function assertSafeEgressTarget(
  urlStr: string,
  options?: {
    readonly resolve?: EgressPolicy.Resolver
    readonly reservedLocalPorts?: () => ReadonlySet<number>
    readonly pinStore?: EgressPolicy.PinStore
    readonly signal?: AbortSignal
  },
): Promise<{ readonly url: URL; readonly verified: readonly EgressPolicy.ResolvedAddress[] }> {
  let url: URL
  try {
    url = new URL(urlStr)
  } catch {
    throw new EgressPolicy.EgressDeniedError(`URL invalide : ${urlStr}`)
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new EgressPolicy.EgressDeniedError(`Protocole interdit : ${url.protocol}`)
  }
  if (url.username || url.password) {
    throw new EgressPolicy.EgressDeniedError("Les identifiants dans l’URL sont interdits.")
  }
  const policy = EgressPolicy.makePolicy({
    allowPrivateLan: false,
    pinStore: options?.pinStore ?? (options?.resolve ? EgressPolicy.createPinStore() : sharedPinStore),
    resolve: options?.resolve,
    reservedLocalPorts: options?.reservedLocalPorts,
  })
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new EgressPolicy.EgressDeniedError(`Port invalide : ${port}`)
  }
  const verified = await policy.resolveTarget({ host: url.hostname, port }, options?.signal)
  // SEC-15 : `EgressPolicy` autorise les noms loopback locaux pour les aperçus navigateur,
  // mais `safeEgressFetch` (webfetch, CodeMode, instructions URL) exige strictement une IP publique.
  for (const candidate of verified) {
    const decision = policy.evaluateAddress(url.hostname, port, candidate.address)
    if (!decision.allowed || decision.addressClass !== "public") {
      throw new EgressPolicy.EgressDeniedError(
        `Cible réseau non publique interdite (${candidate.address} / ${decision.addressClass}).`,
      )
    }
  }
  return { url, verified }
}

/** Exécute une requête HTTP(S) vers une IP vérifiée et épinglée, avec validation à chaque redirection. */
export async function safeEgressFetch(inputUrl: string, options: SafeEgressOptions = {}): Promise<SafeEgressResponse> {
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_RESPONSE_BYTES
  const timeoutMs = options.timeoutMs ?? DEFAULT_EGRESS_TIMEOUT_MS
  const redirectMode = options.redirect ?? "follow"
  const pinStore = options.resolve ? EgressPolicy.createPinStore() : sharedPinStore
  let currentUrl = inputUrl.split("#")[0]
  let method = (options.method ?? "GET").toUpperCase()
  let headers: Record<string, string> = { ...(options.headers ?? {}) }
  let body = options.body

  for (let hop = 0; ; hop++) {
    const { url, verified } = await assertSafeEgressTarget(currentUrl, {
      resolve: options.resolve,
      reservedLocalPorts: options.reservedLocalPorts,
      pinStore,
      signal: options.signal,
    })
    const res = await sendPinnedRequest(url, verified, {
      method,
      headers,
      body,
      timeoutMs,
      maxBytes,
      signal: options.signal,
    })
    const location = res.headers.location
    if (!REDIRECT_STATUSES.has(res.status) || !location || redirectMode === "manual") {
      return { ...res, url: url.href, redirected: hop > 0 }
    }
    if (redirectMode === "error") {
      throw new EgressPolicy.EgressDeniedError(`Redirection refusée depuis ${url.href}`)
    }
    if (hop >= maxRedirects) {
      throw new Error(`Trop de redirections (plus de ${maxRedirects}).`)
    }
    const nextUrl = new URL(location, url)
    if (nextUrl.protocol !== "http:" && nextUrl.protocol !== "https:") {
      throw new EgressPolicy.EgressDeniedError(`Redirection vers un protocole interdit : ${nextUrl.protocol}`)
    }
    if (nextUrl.username || nextUrl.password) {
      throw new EgressPolicy.EgressDeniedError("Redirection contenant des identifiants refusée.")
    }
    nextUrl.hash = ""
    if (options.onRedirect) {
      await options.onRedirect(nextUrl.href, url.href)
    }
    if (res.status === 303 && method !== "HEAD") {
      method = "GET"
      body = undefined
      stripBodyHeaders(headers)
    } else if ((res.status === 301 || res.status === 302) && method === "POST") {
      method = "GET"
      body = undefined
      stripBodyHeaders(headers)
    }
    if (url.origin !== nextUrl.origin) {
      headers = stripCredentialHeaders(headers)
    }
    currentUrl = nextUrl.href
  }
}

function stripBodyHeaders(headers: Record<string, string>) {
  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase()
    if (
      lower === "content-type" ||
      lower === "content-length" ||
      lower === "content-encoding" ||
      lower === "content-language" ||
      lower === "content-location"
    ) {
      delete headers[key]
    }
  }
}

function stripCredentialHeaders(headers: Record<string, string>) {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase()
    if (lower === "authorization" || lower === "cookie" || lower === "proxy-authorization") continue
    out[key] = value
  }
  return out
}

function sendPinnedRequest(
  url: URL,
  verified: readonly EgressPolicy.ResolvedAddress[],
  req: {
    readonly method: string
    readonly headers: Readonly<Record<string, string>>
    readonly body?: string | Uint8Array
    readonly timeoutMs: number
    readonly maxBytes: number
    readonly signal?: AbortSignal
  },
): Promise<Omit<SafeEgressResponse, "url" | "redirected">> {
  const transport = url.protocol === "https:" ? https : http
  return new Promise((resolve, reject) => {
    const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80
    const request = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port,
        path: `${url.pathname}${url.search}`,
        method: req.method,
        headers: req.headers,
        timeout: req.timeoutMs,
        servername: url.protocol === "https:" ? url.hostname : undefined,
        lookup: (_host, lookupOptions, callback) => {
          if (lookupOptions && typeof lookupOptions === "object" && "all" in lookupOptions && lookupOptions.all) {
            callback(
              null,
              verified.map((addr) => ({ address: addr.address, family: addr.family })),
            )
            return
          }
          callback(null, verified[0].address, verified[0].family)
        },
      },
      (response) => {
        const chunks: Buffer[] = []
        let total = 0
        response.on("data", (chunk: Buffer) => {
          total += chunk.byteLength
          if (total > req.maxBytes) {
            response.destroy()
            request.destroy()
            reject(new Error(`Réponse trop volumineuse (plafond ${req.maxBytes} octets dépassé).`))
            return
          }
          chunks.push(chunk)
        })
        response.on("error", reject)
        response.on("end", () => {
          const outHeaders: Record<string, string> = {}
          for (const [key, value] of Object.entries(response.headers)) {
            if (value === undefined) continue
            outHeaders[key.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value
          }
          resolve({
            status: response.statusCode ?? 0,
            statusText: response.statusMessage ?? "",
            headers: outHeaders,
            body: Buffer.concat(chunks),
          })
        })
      },
    )

    const onAbort = () => {
      request.destroy(new Error("Requête interrompue."))
    }
    if (req.signal) {
      if (req.signal.aborted) {
        onAbort()
        return
      }
      req.signal.addEventListener("abort", onAbort, { once: true })
    }
    request.on("timeout", () => {
      request.destroy(new Error("Délai d’attente réseau dépassé."))
    })
    request.on("error", (error) => {
      req.signal?.removeEventListener("abort", onAbort)
      reject(error)
    })
    request.on("close", () => {
      req.signal?.removeEventListener("abort", onAbort)
    })
    if (req.body !== undefined && req.method !== "GET" && req.method !== "HEAD") {
      request.write(req.body)
    }
    request.end()
  })
}
