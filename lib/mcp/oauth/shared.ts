import { createHash, randomBytes } from "node:crypto";
import { validateAndResolveUrl } from "@/lib/web/ssrf";

/**
 * Flux OAuth 2.0 + PKCE + Dynamic Client Registration (RFC 9728 / 8414 / 7591 / 7009)
 * pour les modèles MCP autorisés (`linear`, `sentry`).
 *
 * Invariants de sécurité :
 * - Aucun secret ni `*_CLIENT_ID` n'est demandé à l'utilisateur ;
 * - Toutes les métadonnées/URLs découvertes sont validées HTTPS + SSRF + liste
 *   blanche d'hôtes par fournisseur, avec `maxRedirects: 0` sur DCR / jeton / révocation ;
 * - Les jetons (`access_token`, `refresh_token`, expiration, scopes, client OAuth)
 *   sont chiffrés via `MCP_ENCRYPTION_KEY` (HKDF + AAD par `(serverId, userId)`).
 */

export type McpOAuthProviderConfig = {
  allowedHostSuffixes: readonly string[];
  envClientId: string;
  envClientSecret: string;
  mcpUrl: string;
  templateId: string;
};

export const MCP_OAUTH_PROVIDERS: Readonly<
  Record<string, McpOAuthProviderConfig>
> = {
  linear: {
    allowedHostSuffixes: ["linear.app"],
    envClientId: "LINEAR_MCP_CLIENT_ID",
    envClientSecret: "LINEAR_MCP_CLIENT_SECRET",
    mcpUrl: "https://mcp.linear.app/mcp",
    templateId: "linear",
  },
  sentry: {
    allowedHostSuffixes: ["sentry.dev", "sentry.io"],
    envClientId: "SENTRY_MCP_CLIENT_ID",
    envClientSecret: "SENTRY_MCP_CLIENT_SECRET",
    mcpUrl: "https://mcp.sentry.dev/mcp",
    templateId: "sentry",
  },
};

export const MCP_OAUTH_SECRET_KEYS = [
  "token",
  "refresh_token",
  "oauth_expires_at",
  "oauth_scopes",
  "oauth_token_type",
  "oauth_client_id",
  "oauth_client_secret",
  "oauth_token_endpoint",
  "oauth_revocation_endpoint",
  "oauth_auth_method",
  "oauth_error",
] as const;

export const REFRESH_LEEWAY_MS = 60_000;
export const DCR_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;

export class McpOAuthError extends Error {
  readonly code:
    | "config_unavailable"
    | "discovery_failed"
    | "exchange_failed"
    | "invalid_url"
    | "refresh_failed"
    | "registration_failed"
    | "unsupported_template";

  constructor(code: McpOAuthError["code"], message: string) {
    super(message);
    this.name = "McpOAuthError";
    this.code = code;
  }
}

export type McpOAuthMetadata = {
  authorizationEndpoint: string;
  registrationEndpoint?: string;
  revocationEndpoint?: string;
  scopesSupported: string[];
  tokenEndpoint: string;
};

export type McpOAuthClientCredentials = {
  clientId: string;
  clientSecret?: string;
  tokenEndpointAuthMethod:
    | "client_secret_basic"
    | "client_secret_post"
    | "none";
};

export type McpOAuthTokenBundle = {
  accessToken: string;
  expiresInSeconds?: number;
  refreshToken?: string;
  scopes: string[];
  tokenType: string;
};

export type McpOAuthConnectionStatus = {
  connected: boolean;
  expiresAt: string | null;
  hasRefreshToken: boolean;
  lastError: string | null;
  scopes: string[];
  status:
    | "connected"
    | "error"
    | "expired"
    | "expired_refreshable"
    | "not_connected";
};

export function getMcpOAuthProvider(
  templateId: string | null | undefined
): McpOAuthProviderConfig | null {
  if (!templateId) {
    return null;
  }
  return MCP_OAUTH_PROVIDERS[templateId] ?? null;
}

export function isMcpOAuthTemplateSupported(
  templateId: string | null | undefined
): boolean {
  return getMcpOAuthProvider(templateId) !== null;
}

export function isAllowedProviderHost(
  hostname: string,
  allowedSuffixes: readonly string[]
): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  return allowedSuffixes.some(
    (suffix) => normalized === suffix || normalized.endsWith(`.${suffix}`)
  );
}

export async function assertAllowedOAuthUrl(
  rawUrl: string,
  allowedSuffixes: readonly string[],
  label: string
): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new McpOAuthError("invalid_url", `${label} OAuth invalide.`);
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new McpOAuthError(
      "invalid_url",
      `${label} OAuth doit utiliser HTTPS sans identifiants embarqués.`
    );
  }
  if (!isAllowedProviderHost(parsed.hostname, allowedSuffixes)) {
    throw new McpOAuthError(
      "invalid_url",
      `${label} OAuth pointe vers un hôte non autorisé.`
    );
  }
  const checked = await validateAndResolveUrl(parsed.toString());
  if (
    checked.error ||
    !checked.host ||
    checked.host.url.protocol !== "https:"
  ) {
    throw new McpOAuthError(
      "invalid_url",
      checked.error ?? `${label} OAuth bloqué par la validation réseau.`
    );
  }
  return checked.host.url.toString();
}

export function createPkcePair(): {
  codeChallenge: string;
  codeChallengeMethod: "S256";
  codeVerifier: string;
} {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return {
    codeChallenge,
    codeChallengeMethod: "S256",
    codeVerifier,
  };
}
