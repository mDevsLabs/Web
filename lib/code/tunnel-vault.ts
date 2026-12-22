import "server-only";

import { decrypt, encrypt, isEncryptionConfigured } from "@/lib/mcp/encryption";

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

export function validateTunnelUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("URL de tunnel invalide.");
  }
  const isLoopbackDev =
    process.env.NODE_ENV !== "production" &&
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
  if (!ALLOWED_TUNNEL_PROTOCOLS.has(parsed.protocol) && !isLoopbackDev) {
    throw new Error("Le tunnel distant doit utiliser HTTPS.");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(
      "L'URL de tunnel ne doit contenir ni identifiants ni paramètres."
    );
  }
  return parsed.origin;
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
