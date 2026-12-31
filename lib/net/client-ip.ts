/**
 * Détermination de l'adresse cliente derrière les proxys.
 *
 * `x-forwarded-for` est une liste construite de gauche à droite : chaque proxy
 * de confiance AJOUTE l'adresse qu'il observe. La seule entrée que l'on peut
 * tenir pour vraie est donc la k-ième en partant de la FIN, où `k` est le
 * nombre de proxys de confiance de la topologie de déploiement.
 *
 * Lire la dernière entrée n'est correct que derrière UN proxy (Vercel). Derrière
 * Nginx, Cloudflare ou deux load balancers, la dernière entrée est l'adresse du
 * proxy amont : tous les clients partagent le même seau, ou l'adresse est
 * falsifiable. `TRUSTED_PROXY_COUNT` rend cette topologie explicite.
 *
 * Module pur (aucun import serveur) pour être partagé et testé.
 */

import { isCloudflareRuntime, isNetlifyRuntime } from "@/lib/runtime/platform";

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6_RE = /^[0-9a-f:]+$/i;

/** Nombre de proxys de confiance par défaut : un seul (Vercel). */
export const DEFAULT_TRUSTED_PROXY_COUNT = 1;

export function normalizeIp(value: string | null | undefined): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  let candidate = raw;
  if (candidate.startsWith("[")) {
    const closing = candidate.indexOf("]");
    candidate = closing > 0 ? candidate.slice(1, closing) : candidate;
  } else if (candidate.includes(":")) {
    // « 198.51.100.4:8080 » : le suffixe est un port, pas une adresse IPv6.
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

/**
 * Lit `TRUSTED_PROXY_COUNT`. Toute valeur absente, non entière ou < 1 retombe
 * sur 1 : une topologie illisible ne doit jamais élargir la confiance accordée
 * à l'en-tête.
 */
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

/**
 * Sélectionne l'adresse cliente dans `x-forwarded-for`.
 *
 * Le en-tête entier est rejeté dès qu'une entrée n'est pas une adresse IP
 * valide : une entrée malformée décale les indices, et un attaquant pourrait
 * s'en servir pour faire désigner une valeur qu'il contrôle. Dans ce cas, on
 * ne devine pas — on retombe sur `x-real-ip`, puis « unknown » (tous ces
 * appelants partagent alors le même seau, ce qui ne permet aucune évasion).
 */
export function getClientIp(
  headers: HeaderSource,
  trustedProxyCount: number = resolveTrustedProxyCount()
): string {
  // Sur Cloudflare Workers (ou derrière Cloudflare explicitement approuvé),
  // `cf-connecting-ip` est injecté par la bordure et non falsifiable par le client.
  if (isCloudflareRuntime() || process.env.TRUST_CF_CONNECTING_IP === "1") {
    const cfIp = normalizeIp(headers.get("cf-connecting-ip"));
    if (cfIp) {
      return cfIp;
    }
  }
  // Sur Netlify, `x-nf-client-connection-ip` est injecté par la bordure Edge
  // et n'est pas falsifiable par le client.
  if (isNetlifyRuntime()) {
    const netlifyIp = normalizeIp(headers.get("x-nf-client-connection-ip"));
    if (netlifyIp) {
      return netlifyIp;
    }
  }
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
