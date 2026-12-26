import { getRedisClient } from "@/lib/cache/redis-client";
import {
  deleteMcpServerSecret,
  updateMcpServer,
  upsertMcpServerSecret,
} from "@/lib/db/queries";
import {
  encrypt,
  isEncryptionConfigured,
  McpEncryptionConfigError,
  mcpSecretContext,
} from "@/lib/mcp/encryption";
import { redactMcpError, redactMcpText } from "@/lib/mcp/redaction";
import { loadMcpSecretDescriptors } from "@/lib/mcp/secrets-config";
import { safeFetchText } from "@/lib/web/safe-fetch";
import {
  buildClientAuthRequest,
  parseTokenResponse,
} from "./client-and-exchange";
import {
  assertAllowedOAuthUrl,
  isAllowedProviderHost,
  MCP_OAUTH_PROVIDERS,
  MCP_OAUTH_SECRET_KEYS,
  type McpOAuthConnectionStatus,
  type McpOAuthTokenBundle,
  REFRESH_LEEWAY_MS,
} from "./shared";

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
