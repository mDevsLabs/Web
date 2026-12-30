// @ts-nocheck
/**
 * Signature, vérification et révocation des jetons Vibe, tickets locaux
 * intra-processus et empreintes. Extrait de `config.ts`.
 */
import { SignJWT } from "jose";
import { getJwtSecret } from "./config-db";

export const JWT_EXPIRY = "7d";
export const VIBE_TOKEN_ISSUER = "mai-vibe";
export const VIBE_TOKEN_AUDIENCE = "mai-vibe-api";
export const VIBE_TOKEN_TYPE = "vibe_auth";
export const VIBE_TOKEN_MAX_LIFETIME_SECONDS = 7 * 24 * 60 * 60 + 60;

// ─────────────────────────────────────────────
// Tickets internes intra-processus (économie CPU/SQL sur /api/vibe/**)
// ─────────────────────────────────────────────
// L'hôte Next.js résout déjà le cookie de session et lit `users` (y compris
// `is_blocked`). Signer puis revérifier un JWT HS256 + SHA-256 + scanner
// `token_blacklist` + relire `users` dans le même processus coûtait 2 requêtes
// SQL et du CPU crypto sur CHAQUE appel Vibe. Ce registre reste strictement en
// mémoire locale, indexé par 256 bits aléatoires (impossible à forger de
// l'extérieur car `Authorization` client est supprimé par la route hôte).
const LOCAL_VIBE_TICKET_PREFIX = "local_vibe_";
const MAX_LOCAL_VIBE_TICKETS = 5000;
const localVibeTickets = new Map<
  string,
  { expiresAt: number; payload: Record<string, unknown> }
>();

function pruneLocalVibeTickets(now: number): void {
  for (const [key, entry] of localVibeTickets) {
    if (now >= entry.expiresAt) {
      localVibeTickets.delete(key);
    }
  }
  while (localVibeTickets.size >= MAX_LOCAL_VIBE_TICKETS) {
    const oldest = localVibeTickets.keys().next().value;
    if (oldest === undefined) break;
    localVibeTickets.delete(oldest);
  }
}

export function registerLocalVibeTicket(
  payload: Record<string, unknown>,
  ttlSeconds = 60
): string {
  const now = Date.now();
  if (localVibeTickets.size >= MAX_LOCAL_VIBE_TICKETS) {
    pruneLocalVibeTickets(now);
  }
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    ""
  );
  const ticket = `${LOCAL_VIBE_TICKET_PREFIX}${hex}`;
  const iat = Math.floor(now / 1000);
  const clampedTtl = Math.max(5, Math.min(120, Math.floor(ttlSeconds)));
  localVibeTickets.set(ticket, {
    expiresAt: now + clampedTtl * 1000,
    payload: {
      ...payload,
      aud: VIBE_TOKEN_AUDIENCE,
      exp: iat + clampedTtl,
      iat,
      iss: VIBE_TOKEN_ISSUER,
      typ: VIBE_TOKEN_TYPE,
    },
  });
  return ticket;
}

export function verifyLocalVibeTicket(
  token: string
): { payload: Record<string, unknown> } | null {
  if (!token.startsWith(LOCAL_VIBE_TICKET_PREFIX)) return null;
  const entry = localVibeTickets.get(token);
  if (!entry || Date.now() >= entry.expiresAt) {
    if (entry) localVibeTickets.delete(token);
    throw new Error("Token Vibe invalide.");
  }
  return { payload: entry.payload };
}

// ─────────────────────────────────────────────
// Helpers d'authentification & Utilitaires
// ─────────────────────────────────────────────
export async function signToken(
  payload: Record<string, unknown>
): Promise<string> {
  const signer = new SignJWT({
    ...payload,
    typ: VIBE_TOKEN_TYPE,
  })
    .setProtectedHeader({ alg: "HS256", typ: VIBE_TOKEN_TYPE })
    .setIssuer(VIBE_TOKEN_ISSUER)
    .setAudience(VIBE_TOKEN_AUDIENCE)
    .setIssuedAt();
  // Une `exp` explicite fait AUTORITÉ. Elle était écrasée par le TTL par
  // défaut (7 j), ce qui transformait le jeton local de 60 s en jeton de
  // semaine : le repli ne doit s'appliquer qu'à un appelant qui n'a rien
  // demandé.
  if (payload.exp === undefined || payload.exp === null) {
    signer.setExpirationTime(JWT_EXPIRY);
  }
  return signer.sign(getJwtSecret());
}

/**
 * Empreinte SHA-256 d'un jeton de session : la liste noire ne doit plus
 * contenir de JWT en clair.
 */
export async function hashSessionToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Libellé de révocation d'un jeton : son empreinte, jamais le jeton. */
export function tokenFingerprintLabel(hash: string): string {
  return `sha256:${hash}`;
}

/** Libellé de révocation d'une session précise (portée par le jeton). */
export function tokenJtiLabel(jti: string): string {
  return `jti:${jti}`;
}

/**
 * Lit le `jti` d'un JWT déjà vérifié pour révoquer sans stocker le jeton brut.
 */
export function readTokenJti(token: string): string | null {
  try {
    const encoded = token.split(".")[1];
    if (!encoded) return null;
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(padded), (char) => char.charCodeAt(0))
      )
    ) as { jti?: unknown };
    return typeof json.jti === "string" && json.jti ? json.jti : null;
  } catch {
    return null;
  }
}
