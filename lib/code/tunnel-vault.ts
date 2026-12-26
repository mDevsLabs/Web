import "server-only";

import { decrypt, encrypt, isEncryptionConfigured } from "@/lib/mcp/encryption";
import { validateAndResolveUrl } from "@/lib/web/ssrf";

const CLI_TUNNEL_ENCRYPTION_CONTEXT = "mai:cli-tunnel:v1";

/**
 * Coffre serveur des URLs OpenTunnel et secrets de relais d'appareil (SEC-4).
 *
 * Utilise exclusivement `MCP_ENCRYPTION_KEY` (AES-256-GCM, fail-closed sans
 * clé de repli). L'URL brute du tunnel et le secret de relais ne sortent
 * jamais vers le navigateur, les journaux publics ni les réponses d'audit.
 */

const ALLOWED_TUNNEL_PROTOCOLS = new Set(["https:"]);

export function isTunnelVaultConfigured(): boolean {
  return isEncryptionConfigured();
}

function isLoopbackDevOrigin(parsed: URL): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
  );
}

function isAllowedByTunnelSuffixAllowlist(hostname: string): boolean {
  const raw = process.env.MAI_TUNNEL_ALLOWED_SUFFIXES?.trim();
  if (!raw) {
    return true;
  }
  const suffixes = raw
    .split(",")
    .map((s) => s.trim().toLowerCase().replace(/^\./, ""))
    .filter(Boolean);
  if (suffixes.length === 0) {
    return true;
  }
  const lower = hostname.toLowerCase();
  return suffixes.some(
    (suffix) => lower === suffix || lower.endsWith(`.${suffix}`)
  );
}

export function validateTunnelUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("URL de tunnel invalide.");
  }
  const isLoopbackDev = isLoopbackDevOrigin(parsed);
  if (!ALLOWED_TUNNEL_PROTOCOLS.has(parsed.protocol) && !isLoopbackDev) {
    throw new Error("Le tunnel distant doit utiliser HTTPS.");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(
      "L'URL de tunnel ne doit contenir ni identifiants ni paramètres."
    );
  }
  if (!isLoopbackDev && !isAllowedByTunnelSuffixAllowlist(parsed.hostname)) {
    throw new Error("Hôte de tunnel distant non autorisé par cette instance.");
  }
  return parsed.origin;
}

/**
 * Validation asynchrone anti-SSRF d'une origine de tunnel distant :
 * rejette toute adresse privée, loopback, link-local ou métadonnées cloud
 * après résolution DNS (hors loopback explicite en développement local).
 */
export async function assertSafeTunnelOrigin(rawUrl: string): Promise<string> {
  const origin = validateTunnelUrl(rawUrl);
  const parsed = new URL(origin);
  if (isLoopbackDevOrigin(parsed)) {
    return origin;
  }
  const resolved = await validateAndResolveUrl(origin);
  if (
    resolved.error ||
    !resolved.host ||
    resolved.host.url.protocol !== "https:"
  ) {
    throw new Error(
      "Adresse de tunnel refusée par la protection anti-SSRF (hôte privé ou non résolvable)."
    );
  }
  return resolved.host.url.origin;
}

export function encryptTunnelSecret(plaintext: string): string {
  if (!isEncryptionConfigured()) {
    throw new Error(
      "Le coffre de secrets (MCP_ENCRYPTION_KEY) n'est pas configuré sur cette instance."
    );
  }
  return encrypt(plaintext, CLI_TUNNEL_ENCRYPTION_CONTEXT);
}

export function decryptTunnelSecret(
  ciphertext: string | null | undefined
): string | null {
  if (!ciphertext || !isEncryptionConfigured()) {
    return null;
  }
  return decrypt(ciphertext, CLI_TUNNEL_ENCRYPTION_CONTEXT);
}

/**
 * Masque toute éventuelle URL de tunnel ou jeton dans un message d'erreur
 * destiné au client ou à l'audit.
 */
export function redactTunnelArtifacts(message: string): string {
  return message
    .replaceAll(
      /https?:\/\/[a-z0-9.-]*opentunnel[a-z0-9.-]*(?::\d+)?[^\s"']*/gi,
      "[tunnel-masqué]"
    )
    .replaceAll(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [masqué]");
}
