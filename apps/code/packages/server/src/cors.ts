import { Context } from "effect"

// SEC-49 : origines exactes uniquement (pas de sous-domaine wildcard arbitraire).
const EXACT_MAI_ORIGINS = new Set([
  "https://mai.ai",
  "https://www.mai.ai",
  "https://app.mai.ai",
  "https://mai-officiel.vercel.app",
])

const LOOPBACK_ORIGIN_RE = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d{1,5})$/

export type CorsOptions = { readonly cors?: ReadonlyArray<string> }

export const CorsConfig = Context.Reference<CorsOptions | undefined>("@mdevs/mai-ServerCorsConfig", {
  defaultValue: () => undefined,
})

export function isAllowedCorsOrigin(input: string | undefined, opts?: CorsOptions) {
  if (!input) return true
  const loopMatch = LOOPBACK_ORIGIN_RE.exec(input)
  if (loopMatch) {
    const port = Number(loopMatch[1])
    return Number.isInteger(port) && port >= 1 && port <= 65_535
  }
  if (input === "oc://renderer") return true
  if (input === "tauri://localhost" || input === "http://tauri.localhost" || input === "https://tauri.localhost")
    return true
  if (EXACT_MAI_ORIGINS.has(input)) return true
  return opts?.cors?.includes(input) ?? false
}

export function isAllowedRequestOrigin(input: string | undefined, host: string | undefined, opts?: CorsOptions) {
  if (!input) return true
  if (host && sameHost(input, host)) return true
  return isAllowedCorsOrigin(input, opts)
}

/** Extrait les hôtes exacts (host et hostname) d'une liste d'URLs locales ou de tunnel. */
export function extractAllowedHostsFromUrls(urls: ReadonlyArray<string>): ReadonlyArray<string> {
  const hosts = new Set<string>()
  for (const raw of urls) {
    try {
      const parsed = new URL(raw)
      if (parsed.host) hosts.add(parsed.host.toLowerCase())
      if (parsed.hostname) hosts.add(parsed.hostname.toLowerCase())
    } catch {
      // Ignorer une URL malformée.
    }
  }
  return [...hosts]
}

/** SEC-49 : validation stricte de l'en-tête Host (anti DNS rebinding). */
export function isAllowedRequestHost(hostHeader: string | undefined, allowedHosts?: ReadonlyArray<string>) {
  if (!hostHeader) return false
  let parsed: URL
  try {
    parsed = new URL(`http://${hostHeader}`)
  } catch {
    return false
  }
  const hostname = parsed.hostname.toLowerCase()
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]") {
    return true
  }
  if (
    allowedHosts?.some(
      (allowed) => allowed.toLowerCase() === hostname || allowed.toLowerCase() === hostHeader.toLowerCase(),
    )
  ) {
    return true
  }
  return false
}

function sameHost(origin: string, host: string) {
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}
