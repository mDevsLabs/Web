import { createHash } from "node:crypto";
import { getRedisClient } from "@/lib/cache/redis-client";
import {
  decrypt,
  encrypt,
  isEncryptionConfigured,
  McpEncryptionConfigError,
  mcpOAuthDcrContext,
} from "@/lib/mcp/encryption";
import { readEnv } from "@/lib/utils/env";
import { safeFetchText } from "@/lib/web/safe-fetch";
import {
  assertAllowedOAuthUrl,
  DCR_CACHE_TTL_SECONDS,
  getMcpOAuthProvider,
  type McpOAuthClientCredentials,
  McpOAuthError,
  type McpOAuthMetadata,
  type McpOAuthTokenBundle,
} from "./shared";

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

export function parseTokenResponse(rawText: string): McpOAuthTokenBundle {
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

export function buildClientAuthRequest(params: {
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
