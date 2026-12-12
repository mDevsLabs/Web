import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { getRedisClient } from "@/lib/cache/redis-client";
import {
  deleteMcpServerSecret,
  updateMcpServer,
  upsertMcpServerSecret,
} from "@/lib/db/queries";
import {
  decrypt,
  encrypt,
  isEncryptionConfigured,
  McpEncryptionConfigError,
  mcpOAuthDcrContext,
  mcpSecretContext,
} from "@/lib/mcp/encryption";
import { redactMcpError, redactMcpText } from "@/lib/mcp/redaction";
import { loadMcpSecretDescriptors } from "@/lib/mcp/secrets-config";
import { readEnv } from "@/lib/utils/env";
import { safeFetchText } from "@/lib/web/safe-fetch";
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

const REFRESH_LEEWAY_MS = 60_000;
const DCR_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;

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

async function fetchJsonMetadata(
  url: string,
  allowedSuffixes: readonly string[],
  label: string
): Promise<Record<string, unknown> | null> {
  const validated = await assertAllowedOAuthUrl(url, allowedSuffixes, label);
  const response = await safeFetchText(validated, {
    allowedProtocols: ["https:"],
    headers: { Accept: "application/json" },
    maxBytes: 64_000,
    maxRedirects: 0,
    method: "GET",
    timeoutMs: 8000,
  });
  if (!response.ok) {
    return null;
  }
  try {
    const parsed = JSON.parse(response.text) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Métadonnée illisible : l'appelant tente la route suivante ou échoue.
  }
  return null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (item): item is string => typeof item === "string" && item.trim().length > 0
  );
}

/**
 * Découvre les points de terminaison OAuth 2.0 conformes aux RFC 9728 / RFC 8414
 * depuis l'URL MCP officielle du modèle.
 */
export async function discoverMcpOAuthMetadata(
  templateId: string
): Promise<McpOAuthMetadata> {
  const provider = getMcpOAuthProvider(templateId);
  if (!provider) {
    throw new McpOAuthError(
      "unsupported_template",
      `Le flux OAuth interactif n'est pas encore activé pour « ${templateId} ».`
    );
  }

  const mcpUrl = new URL(provider.mcpUrl);
  const mcpPathSuffix = mcpUrl.pathname === "/" ? "" : mcpUrl.pathname;
  const prmCandidates = [
    ...(mcpPathSuffix
      ? [
          `${mcpUrl.origin}/.well-known/oauth-protected-resource${mcpPathSuffix}`,
        ]
      : []),
    `${mcpUrl.origin}/.well-known/oauth-protected-resource`,
  ];

  let authServerBase = mcpUrl.origin;
  let prmScopes: string[] = [];

  for (const candidate of prmCandidates) {
    const prm = await fetchJsonMetadata(
      candidate,
      provider.allowedHostSuffixes,
      "Métadonnée ressource protégée"
    );
    if (!prm) {
      continue;
    }
    const authServers = asStringArray(prm.authorization_servers);
    if (authServers[0]) {
      authServerBase = await assertAllowedOAuthUrl(
        authServers[0],
        provider.allowedHostSuffixes,
        "Serveur d'autorisation"
      );
    }
    prmScopes = asStringArray(prm.scopes_supported);
    break;
  }

  const authUrl = new URL(authServerBase);
  const authPath =
    authUrl.pathname && authUrl.pathname !== "/"
      ? authUrl.pathname.replace(/\/+$/, "")
      : "";
  const asCandidates = [
    ...(authPath
      ? [`${authUrl.origin}/.well-known/oauth-authorization-server${authPath}`]
      : []),
    `${authUrl.origin}/.well-known/oauth-authorization-server`,
    ...(authPath
      ? [`${authUrl.origin}/.well-known/openid-configuration${authPath}`]
      : []),
    `${authUrl.origin}/.well-known/openid-configuration`,
  ];

  let asDoc: Record<string, unknown> | null = null;
  for (const candidate of asCandidates) {
    asDoc = await fetchJsonMetadata(
      candidate,
      provider.allowedHostSuffixes,
      "Métadonnée d'autorisation"
    );
    if (asDoc) {
      break;
    }
  }

  if (!asDoc) {
    throw new McpOAuthError(
      "discovery_failed",
      `Le serveur d'autorisation OAuth de ${templateId} est indisponible ou incomplet.`
    );
  }

  const rawAuthEndpoint =
    typeof asDoc.authorization_endpoint === "string"
      ? asDoc.authorization_endpoint
      : "";
  const rawTokenEndpoint =
    typeof asDoc.token_endpoint === "string" ? asDoc.token_endpoint : "";
  if (!rawAuthEndpoint || !rawTokenEndpoint) {
    throw new McpOAuthError(
      "discovery_failed",
      `Les points d'autorisation ou de jeton OAuth de ${templateId} sont absents.`
    );
  }

  const challengeMethods = asDoc.code_challenge_methods_supported;
  if (
    Array.isArray(challengeMethods) &&
    challengeMethods.length > 0 &&
    !challengeMethods.includes("S256")
  ) {
    throw new McpOAuthError(
      "discovery_failed",
      "Le serveur d'autorisation ne prend pas en charge PKCE S256."
    );
  }

  const authorizationEndpoint = await assertAllowedOAuthUrl(
    rawAuthEndpoint,
    provider.allowedHostSuffixes,
    "Point d'autorisation"
  );
  const tokenEndpoint = await assertAllowedOAuthUrl(
    rawTokenEndpoint,
    provider.allowedHostSuffixes,
    "Point de jeton"
  );

  const rawRegistration =
    typeof asDoc.registration_endpoint === "string"
      ? asDoc.registration_endpoint
      : "";
  const registrationEndpoint = rawRegistration
    ? await assertAllowedOAuthUrl(
        rawRegistration,
        provider.allowedHostSuffixes,
        "Point d'enregistrement"
      )
    : undefined;

  const rawRevocation =
    typeof asDoc.revocation_endpoint === "string"
      ? asDoc.revocation_endpoint
      : "";
  const revocationEndpoint = rawRevocation
    ? await assertAllowedOAuthUrl(
        rawRevocation,
        provider.allowedHostSuffixes,
        "Point de révocation"
      )
    : undefined;

  const asScopes = asStringArray(asDoc.scopes_supported);
  return {
    authorizationEndpoint,
    registrationEndpoint,
    revocationEndpoint,
    scopesSupported: prmScopes.length > 0 ? prmScopes : asScopes,
    tokenEndpoint,
  };
}

function dcrCacheKey(templateId: string, redirectUri: string): string {
  const digest = createHash("sha256")
    .update(redirectUri)
    .digest("hex")
    .slice(0, 16);
  return `oauth:mcp-dcr:${templateId}:${digest}`;
}

function normalizeAuthMethod(
  raw: unknown,
  hasSecret: boolean
): McpOAuthClientCredentials["tokenEndpointAuthMethod"] {
  if (raw === "client_secret_basic" && hasSecret) {
    return "client_secret_basic";
  }
  if (raw === "client_secret_post" && hasSecret) {
    return "client_secret_post";
  }
  return hasSecret ? "client_secret_post" : "none";
}

/**
 * Obtient les identifiants client OAuth sans jamais les demander à l'utilisateur :
 * variable serveur optionnelle sinon Dynamic Client Registration (RFC 7591)
 * mise en cache chiffrée dans Redis.
 */
export async function resolveMcpOAuthClient(params: {
  metadata: McpOAuthMetadata;
  redirectUri: string;
  templateId: string;
}): Promise<McpOAuthClientCredentials> {
  const provider = getMcpOAuthProvider(params.templateId);
  if (!provider) {
    throw new McpOAuthError(
      "unsupported_template",
      `Modèle OAuth non pris en charge : ${params.templateId}.`
    );
  }
  if (!isEncryptionConfigured()) {
    throw new McpEncryptionConfigError();
  }

  const envClientId = readEnv(provider.envClientId);
  if (envClientId) {
    const envClientSecret = readEnv(provider.envClientSecret);
    return {
      clientId: envClientId,
      ...(envClientSecret ? { clientSecret: envClientSecret } : {}),
      tokenEndpointAuthMethod: envClientSecret ? "client_secret_post" : "none",
    };
  }

  const cacheKey = dcrCacheKey(params.templateId, params.redirectUri);
  const dcrContext = mcpOAuthDcrContext({
    redirectUri: params.redirectUri,
    templateId: params.templateId,
  });

  const redis = await getRedisClient().catch(() => null);
  if (redis?.isReady) {
    const cached = await redis.get(cacheKey).catch(() => null);
    if (cached) {
      const plain = decrypt(cached, dcrContext);
      if (plain) {
        try {
          const parsed = JSON.parse(
            plain
          ) as Partial<McpOAuthClientCredentials>;
          if (typeof parsed.clientId === "string" && parsed.clientId) {
            return {
              clientId: parsed.clientId,
              ...(typeof parsed.clientSecret === "string" && parsed.clientSecret
                ? { clientSecret: parsed.clientSecret }
                : {}),
              tokenEndpointAuthMethod: normalizeAuthMethod(
                parsed.tokenEndpointAuthMethod,
                Boolean(parsed.clientSecret)
              ),
            };
          }
        } catch {
          // Entrée corrompue ignorée : on ré-enregistre ci-dessous.
        }
      }
    }
  }

  if (!params.metadata.registrationEndpoint) {
    throw new McpOAuthError(
      "registration_failed",
      `Le fournisseur ${params.templateId} n'expose pas d'enregistrement OAuth automatique et aucune configuration serveur n'est définie.`
    );
  }

  const registrationUrl = await assertAllowedOAuthUrl(
    params.metadata.registrationEndpoint,
    provider.allowedHostSuffixes,
    "Enregistrement dynamique"
  );

  const response = await safeFetchText(registrationUrl, {
    allowedProtocols: ["https:"],
    body: JSON.stringify({
      client_name: "mAI Web",
      grant_types: ["authorization_code", "refresh_token"],
      redirect_uris: [params.redirectUri],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    maxBytes: 32_000,
    maxRedirects: 0,
    method: "POST",
    timeoutMs: 10_000,
  });

  if (!response.ok) {
    throw new McpOAuthError(
      "registration_failed",
      `L'enregistrement automatique auprès de ${params.templateId} a échoué${response.status ? ` (HTTP ${response.status})` : ""}.`
    );
  }

  let registered: Record<string, unknown>;
  try {
    registered = JSON.parse(response.text) as Record<string, unknown>;
  } catch {
    throw new McpOAuthError(
      "registration_failed",
      "Réponse d'enregistrement OAuth invalide."
    );
  }

  const clientId =
    typeof registered.client_id === "string" ? registered.client_id.trim() : "";
  if (!clientId) {
    throw new McpOAuthError(
      "registration_failed",
      "Le fournisseur OAuth n'a pas attribué d'identifiant client."
    );
  }
  const clientSecret =
    typeof registered.client_secret === "string" && registered.client_secret
      ? registered.client_secret
      : undefined;
  const creds: McpOAuthClientCredentials = {
    clientId,
    ...(clientSecret ? { clientSecret } : {}),
    tokenEndpointAuthMethod: normalizeAuthMethod(
      registered.token_endpoint_auth_method,
      Boolean(clientSecret)
    ),
  };

  if (redis?.isReady) {
    const encrypted = encrypt(JSON.stringify(creds), dcrContext);
    await redis
      .set(cacheKey, encrypted, { EX: DCR_CACHE_TTL_SECONDS })
      .catch(() => {});
  }

  return creds;
}

function parseTokenResponse(rawText: string): McpOAuthTokenBundle {
  let parsed: Record<string, unknown>;
  try {
    const json = JSON.parse(rawText) as unknown;
    if (!json || typeof json !== "object" || Array.isArray(json)) {
      throw new Error("not-object");
    }
    parsed = json as Record<string, unknown>;
  } catch {
    throw new McpOAuthError(
      "exchange_failed",
      "Réponse OAuth illisible (JSON invalide)."
    );
  }

  const accessToken =
    typeof parsed.access_token === "string" ? parsed.access_token.trim() : "";
  if (!accessToken || /\s/.test(accessToken)) {
    throw new McpOAuthError(
      "exchange_failed",
      "Le fournisseur n'a pas renvoyé de jeton d'accès OAuth valide."
    );
  }

  const refreshToken =
    typeof parsed.refresh_token === "string" && parsed.refresh_token.trim()
      ? parsed.refresh_token.trim()
      : undefined;

  const expiresRaw = Number(parsed.expires_in);
  const expiresInSeconds =
    Number.isFinite(expiresRaw) && expiresRaw > 0
      ? Math.floor(expiresRaw)
      : undefined;

  const scopeStr = typeof parsed.scope === "string" ? parsed.scope : "";
  const scopes = scopeStr
    .split(/\s+/)
    .map((item) => item.trim())
    .filter(Boolean);

  const tokenType =
    typeof parsed.token_type === "string" && parsed.token_type.trim()
      ? parsed.token_type.trim()
      : "Bearer";

  return {
    accessToken,
    ...(expiresInSeconds === undefined ? {} : { expiresInSeconds }),
    ...(refreshToken ? { refreshToken } : {}),
    scopes,
    tokenType,
  };
}

function buildClientAuthRequest(params: {
  authMethod?: string;
  body: URLSearchParams;
  clientId: string;
  clientSecret?: string;
}): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (params.authMethod === "client_secret_basic" && params.clientSecret) {
    const encoded = Buffer.from(
      `${encodeURIComponent(params.clientId)}:${encodeURIComponent(params.clientSecret)}`,
      "utf8"
    ).toString("base64");
    headers.Authorization = `Basic ${encoded}`;
  } else {
    params.body.set("client_id", params.clientId);
    if (params.clientSecret) {
      params.body.set("client_secret", params.clientSecret);
    }
  }
  return headers;
}

/**
 * Échange le code d'autorisation contre les jetons OAuth avec `code_verifier` PKCE.
 * `maxRedirects: 0` garantit que ni `code`, ni `code_verifier`, ni `client_secret`
 * ne suivent une redirection 3xx.
 */
export async function exchangeMcpOAuthCode(params: {
  clientId: string;
  clientSecret?: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  templateId: string;
  tokenEndpoint: string;
  tokenEndpointAuthMethod?: string;
}): Promise<McpOAuthTokenBundle> {
  const provider = getMcpOAuthProvider(params.templateId);
  if (!provider) {
    throw new McpOAuthError(
      "unsupported_template",
      `Modèle OAuth non pris en charge : ${params.templateId}.`
    );
  }
  const tokenUrl = await assertAllowedOAuthUrl(
    params.tokenEndpoint,
    provider.allowedHostSuffixes,
    "Point de jeton"
  );

  const body = new URLSearchParams({
    code: params.code,
    code_verifier: params.codeVerifier,
    grant_type: "authorization_code",
    redirect_uri: params.redirectUri,
  });
  const headers = buildClientAuthRequest({
    authMethod: params.tokenEndpointAuthMethod,
    body,
    clientId: params.clientId,
    clientSecret: params.clientSecret,
  });

  const response = await safeFetchText(tokenUrl, {
    allowedProtocols: ["https:"],
    body: body.toString(),
    headers,
    maxBytes: 64_000,
    maxRedirects: 0,
    method: "POST",
    sensitiveHeaders: ["Authorization"],
    timeoutMs: 12_000,
    tokenOriginAllowlist: [new URL(tokenUrl).origin],
  });

  if (!response.ok) {
    throw new McpOAuthError(
      "exchange_failed",
      `Échange du code refusé par le fournisseur${response.status ? ` (HTTP ${response.status})` : ""}.`
    );
  }

  return parseTokenResponse(response.text);
}

async function upsertEncryptedAuthSecret(params: {
  context: string;
  key: string;
  serverId: string;
  userId: string;
  value: string;
}) {
  await upsertMcpServerSecret({
    encryptedValue: encrypt(params.value, params.context),
    key: params.key,
    kind: "auth",
    serverId: params.serverId,
    userId: params.userId,
  });
}

async function deleteAuthSecrets(params: {
  keys: readonly string[];
  serverId: string;
  userId: string;
}) {
  await Promise.all(
    params.keys.map((key) =>
      deleteMcpServerSecret({
        key,
        kind: "auth",
        serverId: params.serverId,
        userId: params.userId,
      }).catch(() => {})
    )
  );
}

/**
 * Chiffre et stocke les jetons OAuth et métadonnées de rafraîchissement dans
 * `mcp_server_secret` via `MCP_ENCRYPTION_KEY` (HKDF + AAD `(serverId, userId)`).
 */
export async function storeMcpOAuthTokens(params: {
  clientId?: string;
  clientSecret?: string;
  preserveMissingRefreshToken?: boolean;
  revocationEndpoint?: string;
  serverId: string;
  tokenBundle: McpOAuthTokenBundle;
  tokenEndpoint?: string;
  tokenEndpointAuthMethod?: string;
  userId: string;
}): Promise<{ expiresAt: string | null }> {
  if (!isEncryptionConfigured()) {
    throw new McpEncryptionConfigError();
  }
  const context = mcpSecretContext({
    serverId: params.serverId,
    userId: params.userId,
  });

  await upsertEncryptedAuthSecret({
    context,
    key: "token",
    serverId: params.serverId,
    userId: params.userId,
    value: params.tokenBundle.accessToken,
  });
  await upsertEncryptedAuthSecret({
    context,
    key: "oauth_token_type",
    serverId: params.serverId,
    userId: params.userId,
    value: params.tokenBundle.tokenType,
  });

  if (params.tokenBundle.refreshToken) {
    await upsertEncryptedAuthSecret({
      context,
      key: "refresh_token",
      serverId: params.serverId,
      userId: params.userId,
      value: params.tokenBundle.refreshToken,
    });
  } else if (!params.preserveMissingRefreshToken) {
    await deleteAuthSecrets({
      keys: ["refresh_token"],
      serverId: params.serverId,
      userId: params.userId,
    });
  }

  let expiresAt: string | null = null;
  if (params.tokenBundle.expiresInSeconds) {
    expiresAt = new Date(
      Date.now() + params.tokenBundle.expiresInSeconds * 1000
    ).toISOString();
    await upsertEncryptedAuthSecret({
      context,
      key: "oauth_expires_at",
      serverId: params.serverId,
      userId: params.userId,
      value: expiresAt,
    });
  } else {
    await deleteAuthSecrets({
      keys: ["oauth_expires_at"],
      serverId: params.serverId,
      userId: params.userId,
    });
  }

  if (params.tokenBundle.scopes.length > 0) {
    await upsertEncryptedAuthSecret({
      context,
      key: "oauth_scopes",
      serverId: params.serverId,
      userId: params.userId,
      value: params.tokenBundle.scopes.join(" "),
    });
  } else if (!params.preserveMissingRefreshToken) {
    await deleteAuthSecrets({
      keys: ["oauth_scopes"],
      serverId: params.serverId,
      userId: params.userId,
    });
  }

  if (params.clientId) {
    await upsertEncryptedAuthSecret({
      context,
      key: "oauth_client_id",
      serverId: params.serverId,
      userId: params.userId,
      value: params.clientId,
    });
  }
  if (params.clientSecret) {
    await upsertEncryptedAuthSecret({
      context,
      key: "oauth_client_secret",
      serverId: params.serverId,
      userId: params.userId,
      value: params.clientSecret,
    });
  }
  if (params.tokenEndpoint) {
    await upsertEncryptedAuthSecret({
      context,
      key: "oauth_token_endpoint",
      serverId: params.serverId,
      userId: params.userId,
      value: params.tokenEndpoint,
    });
  }
  if (params.revocationEndpoint) {
    await upsertEncryptedAuthSecret({
      context,
      key: "oauth_revocation_endpoint",
      serverId: params.serverId,
      userId: params.userId,
      value: params.revocationEndpoint,
    });
  }
  if (params.tokenEndpointAuthMethod) {
    await upsertEncryptedAuthSecret({
      context,
      key: "oauth_auth_method",
      serverId: params.serverId,
      userId: params.userId,
      value: params.tokenEndpointAuthMethod,
    });
  }

  await deleteAuthSecrets({
    keys: ["oauth_error"],
    serverId: params.serverId,
    userId: params.userId,
  });

  return { expiresAt };
}

function readAuthMap(
  descriptors: ReadonlyArray<{ key: string; kind: string; value: string }>
): Map<string, string> {
  const map = new Map<string, string>();
  for (const descriptor of descriptors) {
    if (descriptor.kind === "auth") {
      map.set(descriptor.key, descriptor.value);
    }
  }
  return map;
}

export function deriveMcpOAuthStatusFromDescriptors(
  descriptors: ReadonlyArray<{ key: string; kind: string; value: string }>
): McpOAuthConnectionStatus {
  const auth = readAuthMap(descriptors);
  const accessToken = auth.get("token")?.trim() ?? "";
  const hasRefreshToken = Boolean(auth.get("refresh_token")?.trim());
  const expiresAtRaw = auth.get("oauth_expires_at")?.trim() ?? null;
  const lastError = auth.get("oauth_error")?.trim() || null;
  const scopes = (auth.get("oauth_scopes") ?? "")
    .split(/\s+/)
    .map((item) => item.trim())
    .filter(Boolean);

  const expiresAtMs = expiresAtRaw ? Date.parse(expiresAtRaw) : Number.NaN;
  const isExpired =
    Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now() + 5000;

  if (!accessToken) {
    if (hasRefreshToken) {
      return {
        connected: false,
        expiresAt: expiresAtRaw,
        hasRefreshToken: true,
        lastError,
        scopes,
        status: "expired_refreshable",
      };
    }
    return {
      connected: false,
      expiresAt: expiresAtRaw,
      hasRefreshToken: false,
      lastError,
      scopes,
      status: lastError ? "error" : "not_connected",
    };
  }

  if (isExpired) {
    return {
      connected: false,
      expiresAt: expiresAtRaw,
      hasRefreshToken,
      lastError,
      scopes,
      status: hasRefreshToken ? "expired_refreshable" : "expired",
    };
  }

  return {
    connected: true,
    expiresAt: expiresAtRaw,
    hasRefreshToken,
    lastError,
    scopes,
    status: "connected",
  };
}

export async function getMcpOAuthStatus(params: {
  serverId: string;
  userId: string;
}): Promise<McpOAuthConnectionStatus> {
  const descriptors = await loadMcpSecretDescriptors(params);
  return deriveMcpOAuthStatusFromDescriptors(descriptors);
}

async function markOAuthRefreshFailed(params: {
  message: string;
  serverId: string;
  userId: string;
}) {
  await deleteAuthSecrets({
    keys: ["token", "refresh_token", "oauth_expires_at"],
    serverId: params.serverId,
    userId: params.userId,
  });
  if (isEncryptionConfigured()) {
    await upsertEncryptedAuthSecret({
      context: mcpSecretContext({
        serverId: params.serverId,
        userId: params.userId,
      }),
      key: "oauth_error",
      serverId: params.serverId,
      userId: params.userId,
      value: redactMcpText(params.message, 300),
    }).catch(() => {});
  }
  await updateMcpServer({
    data: { isEnabled: false, uptimeStatus: "error" },
    id: params.serverId,
    userId: params.userId,
  }).catch(() => {});
}

function allowedSuffixesForEndpoint(
  endpointUrl: string
): readonly string[] | null {
  try {
    const parsed = new URL(endpointUrl);
    for (const provider of Object.values(MCP_OAUTH_PROVIDERS)) {
      if (
        isAllowedProviderHost(parsed.hostname, provider.allowedHostSuffixes)
      ) {
        return provider.allowedHostSuffixes;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function ensureFreshMcpOAuthAccessToken(params: {
  forceRefresh?: boolean;
  serverId: string;
  userId: string;
}): Promise<
  | { accessToken: string; ok: true; refreshed: boolean }
  | { error: string; ok: false }
> {
  const descriptors = await loadMcpSecretDescriptors({
    serverId: params.serverId,
    userId: params.userId,
  });
  const auth = readAuthMap(descriptors);
  const currentToken = auth.get("token")?.trim() ?? "";
  const expiresAtRaw = auth.get("oauth_expires_at")?.trim();
  const expiresAtMs = expiresAtRaw ? Date.parse(expiresAtRaw) : Number.NaN;
  const nearExpiry =
    Number.isFinite(expiresAtMs) &&
    expiresAtMs - Date.now() <= REFRESH_LEEWAY_MS;

  if (currentToken && !params.forceRefresh && !nearExpiry) {
    return { accessToken: currentToken, ok: true, refreshed: false };
  }

  const refreshToken = auth.get("refresh_token")?.trim();
  const tokenEndpoint = auth.get("oauth_token_endpoint")?.trim();
  const clientId = auth.get("oauth_client_id")?.trim();
  const clientSecret = auth.get("oauth_client_secret")?.trim();
  const authMethod = auth.get("oauth_auth_method")?.trim();

  if (!refreshToken || !tokenEndpoint || !clientId) {
    if (currentToken && !params.forceRefresh && !nearExpiry) {
      return { accessToken: currentToken, ok: true, refreshed: false };
    }
    const reason =
      "Session OAuth expirée et aucun jeton de rafraîchissement disponible. Reconnectez ce serveur.";
    await markOAuthRefreshFailed({
      message: reason,
      serverId: params.serverId,
      userId: params.userId,
    });
    return { error: reason, ok: false };
  }

  const redis = await getRedisClient().catch(() => null);
  const lockKey = `mcp:oauth:refresh:${params.serverId}:${params.userId}`;
  let lockAcquired = false;
  if (redis?.isReady) {
    try {
      const setRes = await redis.set(lockKey, "1", { EX: 15, NX: true });
      lockAcquired = setRes === "OK";
      if (!lockAcquired) {
        // Une autre requête rafraîchit ce jeton : on patiente brièvement et on
        // relit le coffre afin de ne pas consommer deux fois le refresh token.
        await new Promise((resolve) => setTimeout(resolve, 250));
        const reloaded = readAuthMap(
          await loadMcpSecretDescriptors({
            serverId: params.serverId,
            userId: params.userId,
          })
        );
        const reloadedToken = reloaded.get("token")?.trim();
        const reloadedExp = reloaded.get("oauth_expires_at")?.trim();
        const reloadedExpMs = reloadedExp
          ? Date.parse(reloadedExp)
          : Number.NaN;
        const stillNearExpiry =
          Number.isFinite(reloadedExpMs) &&
          reloadedExpMs - Date.now() <= REFRESH_LEEWAY_MS;
        if (
          reloadedToken &&
          reloadedToken !== currentToken &&
          !stillNearExpiry
        ) {
          return { accessToken: reloadedToken, ok: true, refreshed: true };
        }
      }
    } catch {
      // Redis indisponible : on procède directement de façon best-effort.
    }
  }

  try {
    const allowedSuffixes = allowedSuffixesForEndpoint(tokenEndpoint);
    if (!allowedSuffixes) {
      const reason = "Point de rafraîchissement OAuth non autorisé.";
      await markOAuthRefreshFailed({
        message: reason,
        serverId: params.serverId,
        userId: params.userId,
      });
      return { error: reason, ok: false };
    }

    const validatedUrl = await assertAllowedOAuthUrl(
      tokenEndpoint,
      allowedSuffixes,
      "Point de rafraîchissement"
    );

    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
    const headers = buildClientAuthRequest({
      authMethod,
      body,
      clientId,
      clientSecret,
    });

    const response = await safeFetchText(validatedUrl, {
      allowedProtocols: ["https:"],
      body: body.toString(),
      headers,
      maxBytes: 64_000,
      maxRedirects: 0,
      method: "POST",
      sensitiveHeaders: ["Authorization"],
      timeoutMs: 12_000,
      tokenOriginAllowlist: [new URL(validatedUrl).origin],
    });

    if (!response.ok) {
      const reason = `Le jeton OAuth a expiré ou été révoqué${response.status ? ` (HTTP ${response.status})` : ""}. Reconnectez ce serveur.`;
      await markOAuthRefreshFailed({
        message: reason,
        serverId: params.serverId,
        userId: params.userId,
      });
      return { error: reason, ok: false };
    }

    const tokenBundle = parseTokenResponse(response.text);
    await storeMcpOAuthTokens({
      preserveMissingRefreshToken: true,
      serverId: params.serverId,
      tokenBundle,
      userId: params.userId,
    });

    return { accessToken: tokenBundle.accessToken, ok: true, refreshed: true };
  } catch (error) {
    const reason = `Impossible de rafraîchir le jeton OAuth : ${redactMcpError(error)}`;
    await markOAuthRefreshFailed({
      message: reason,
      serverId: params.serverId,
      userId: params.userId,
    });
    return { error: reason, ok: false };
  } finally {
    if (lockAcquired && redis?.isReady) {
      await redis.del(lockKey).catch(() => {});
    }
  }
}

/**
 * Révoque le jeton OAuth auprès du fournisseur (RFC 7009 si disponible) puis
 * purge intégralement les secrets OAuth du coffre et désactive le serveur.
 */
export async function revokeMcpOAuthConnection(params: {
  disableServer?: boolean;
  serverId: string;
  userId: string;
}): Promise<{ revokedUpstream: boolean; status: McpOAuthConnectionStatus }> {
  let revokedUpstream = false;
  try {
    const descriptors = await loadMcpSecretDescriptors({
      serverId: params.serverId,
      userId: params.userId,
    });
    const auth = readAuthMap(descriptors);
    const revocationEndpoint = auth.get("oauth_revocation_endpoint")?.trim();
    const tokenToRevoke =
      auth.get("refresh_token")?.trim() || auth.get("token")?.trim();
    const clientId = auth.get("oauth_client_id")?.trim();
    const clientSecret = auth.get("oauth_client_secret")?.trim();
    const authMethod = auth.get("oauth_auth_method")?.trim();

    if (revocationEndpoint && tokenToRevoke && clientId) {
      const suffixes = allowedSuffixesForEndpoint(revocationEndpoint);
      if (suffixes) {
        try {
          const validatedUrl = await assertAllowedOAuthUrl(
            revocationEndpoint,
            suffixes,
            "Point de révocation"
          );
          const body = new URLSearchParams({ token: tokenToRevoke });
          const headers = buildClientAuthRequest({
            authMethod,
            body,
            clientId,
            clientSecret,
          });
          const res = await safeFetchText(validatedUrl, {
            allowedProtocols: ["https:"],
            body: body.toString(),
            headers,
            maxBytes: 16_000,
            maxRedirects: 0,
            method: "POST",
            sensitiveHeaders: ["Authorization"],
            timeoutMs: 8000,
            tokenOriginAllowlist: [new URL(validatedUrl).origin],
          });
          revokedUpstream = res.ok;
        } catch (err) {
          console.warn(
            `[mcp-oauth] revocation_upstream_warning server=${params.serverId} reason=${redactMcpError(err)}`
          );
        }
      }
    }
  } catch (err) {
    console.warn(
      `[mcp-oauth] revocation_load_warning server=${params.serverId} reason=${redactMcpError(err)}`
    );
  }

  await deleteAuthSecrets({
    keys: MCP_OAUTH_SECRET_KEYS,
    serverId: params.serverId,
    userId: params.userId,
  });

  if (params.disableServer !== false) {
    await updateMcpServer({
      data: { isEnabled: false, uptimeStatus: "offline" },
      id: params.serverId,
      userId: params.userId,
    }).catch(() => {});
  }

  return {
    revokedUpstream,
    status: {
      connected: false,
      expiresAt: null,
      hasRefreshToken: false,
      lastError: null,
      scopes: [],
      status: "not_connected",
    },
  };
}
