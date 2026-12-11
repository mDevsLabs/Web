/**
 * Détermination fail-closed de l'adresse IP cliente derrière les proxys amont.
 *
 * Miroir exact du contrat `lib/net/client-ip.ts` de l'hôte Next :
 * - ne lit jamais la première entrée de `x-forwarded-for` (forgeable par le client) ;
 * - rejette l'en-tête ENTIER dès qu'une entrée n'est pas une IP valide ;
 * - extrait la k-ième IP en partant de la FIN (`k = TRUSTED_PROXY_COUNT`, entier >= 1,
 *   défaut `1`) et retombe sinon sur `x-real-ip`, puis `"unknown"`.
 */

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6_RE = /^[0-9a-f:]+$/i;

export const DEFAULT_TRUSTED_PROXY_COUNT = 1;

export function normalizeIp(value: string | null | undefined): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  let candidate = raw;
  if (candidate.startsWith("[")) {
    const closing = candidate.indexOf("]");
    candidate = closing > 0 ? candidate.slice(1, closing) : candidate;
  } else if (candidate.includes(":")) {
    const lastColon = candidate.lastIndexOf(":");
    const hostPart = candidate.slice(0, lastColon);
    const portPart = candidate.slice(lastColon + 1);
    if (IPV4_RE.test(hostPart) && /^\d+$/.test(portPart)) {
      candidate = hostPart;
    }
  }
  candidate = candidate.trim();
  if (IPV4_RE.test(candidate)) {
    const octets = candidate.split(".").map(Number);
    if (octets.every((o) => Number.isInteger(o) && o >= 0 && o <= 255)) {
      return candidate;
    }
    return null;
  }
  if (IPV6_RE.test(candidate) && candidate.includes(":")) {
    return candidate.toLowerCase();
  }
  return null;
}

export function resolveTrustedProxyCount(
  raw: string | null | undefined = process.env.TRUSTED_PROXY_COUNT
): number {
  const parsed = Number.parseInt(String(raw ?? "").trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return DEFAULT_TRUSTED_PROXY_COUNT;
  }
  return parsed;
}

type HeaderSource = {
  get: (name: string) => string | null;
};

export function getClientIp(
  headers: HeaderSource,
  trustedProxyCount: number = resolveTrustedProxyCount()
): string {
  const depth =
    Number.isSafeInteger(trustedProxyCount) && trustedProxyCount >= 1
      ? trustedProxyCount
      : DEFAULT_TRUSTED_PROXY_COUNT;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((part) => part.trim());
    if (parts.length >= depth) {
      const normalized = parts.map((part) => normalizeIp(part));
      if (normalized.every((value): value is string => Boolean(value))) {
        const candidate = normalized.at(-depth);
        if (candidate !== undefined) return candidate;
      }
    }
  }
  return normalizeIp(headers.get("x-real-ip")) || "unknown";
}
