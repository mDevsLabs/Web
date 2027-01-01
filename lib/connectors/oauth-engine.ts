import "server-only";

import { getRedisClient } from "@/lib/cache/redis-client";
import {
  decrypt,
  encrypt,
  isEncryptionConfigured,
  mcpOAuthTransactionContext,
} from "@/lib/mcp/encryption";
import { createPkcePair } from "@/lib/mcp/oauth/shared";
import {
  callbackUriFor,
  issueOauthNonce,
  newNonce,
  STATE_TTL_MS,
  sealState,
} from "@/lib/plugins/core/oauth-state";
import { safeFetchText } from "@/lib/web/safe-fetch";
import { validateAndResolveUrl } from "@/lib/web/ssrf";

/**
 * Moteur OAuth 2.0 + PKCE générique pour les connecteurs officiels.
 *
 * Réutilise `createPkcePair` (`lib/mcp/oauth/shared.ts`), le scellement
 * HMAC/HKDF (`lib/plugins/core/oauth-state.ts`) et le stockage Redis chiffré
 * (`MCP_ENCRYPTION_KEY`) avec AAD lié à `(nonce, provider, userId)`.
 */

export type ConnectorOAuthProviderSpec = {
  allowedHosts: readonly string[];
  authorizeUrl: string;
  clientId: string;
  clientSecret: string;
  id: string;
  /** Permet le consentement incrémental Google (`include_granted_scopes`). */
  incrementalScopes?: boolean;
  /** Flux d'installation Marketplace/Intégration (ex. Vercel `/integrations/<slug>/new`). */
  integrationInstallFlow?: boolean;
  /** Paramètres additionnels spécifiques au fournisseur (ex. `access_type=offline`). */
  extraAuthParams?: Record<string, string>;
  /** Séparateur de scopes attendu par le fournisseur (espace par défaut, virgule pour Todoist/Linear). */
  scopeSeparator?: " " | ",";
  tokenAuthMethod: "body" | "basic";
  /** Format du corps d'échange de jeton (Notion exige JSON). */
  tokenBodyFormat?: "form" | "json";
  tokenUrl: string;
  usePkce: boolean;
};

type StoredConnectorPkceTxn = {
  codeVerifier?: string;
  /** Identifiant d'installation GitHub App attendu lors du retour OAuth utilisateur (R-01a). */
  pendingGitHubInstallationId?: string | null;
  requestedAlias?: string | null;
  requestedServices: string[];
  userId: string;
};

const PKCE_TXN_PREFIX = "mai:conn:oauth:txn:";
const PKCE_TXN_TTL_S = Math.ceil(STATE_TTL_MS / 1000);

function pkceTxnKey(provider: string, nonce: string): string {
  return `${PKCE_TXN_PREFIX}${provider}:${nonce}`;
}

export async function saveConnectorOAuthTransaction(params: {
  codeVerifier?: string;
  nonce: string;
  pendingGitHubInstallationId?: string | null;
  provider: string;
  requestedAlias?: string | null;
  requestedServices: string[];
  userId: string;
}): Promise<boolean> {
  if (!isEncryptionConfigured()) {
    return false;
  }
  const redis = await getRedisClient();
  if (!redis) {
    return false;
  }
  const payload: StoredConnectorPkceTxn = {
    codeVerifier: params.codeVerifier,
    ...(params.pendingGitHubInstallationId
      ? { pendingGitHubInstallationId: params.pendingGitHubInstallationId }
      : {}),
    requestedAlias: params.requestedAlias ?? null,
    requestedServices: params.requestedServices,
    userId: params.userId,
  };
  const encrypted = encrypt(
    JSON.stringify(payload),
    mcpOAuthTransactionContext({
      nonce: params.nonce,
      templateId: `connector:${params.provider}`,
      userId: params.userId,
    })
  );
  await redis.set(pkceTxnKey(params.provider, params.nonce), encrypted, {
    EX: PKCE_TXN_TTL_S,
  });
  return true;
}

export async function consumeConnectorOAuthTransaction(params: {
  nonce: string;
  provider: string;
  userId: string;
}): Promise<StoredConnectorPkceTxn | null> {
  const redis = await getRedisClient();
  if (!redis) {
    return null;
  }
  const key = pkceTxnKey(params.provider, params.nonce);
  const raw = await redis.getDel(key).catch(() => null);
  if (!raw) {
    return null;
  }
  const plain = decrypt(
    raw,
    mcpOAuthTransactionContext({
      nonce: params.nonce,
      templateId: `connector:${params.provider}`,
      userId: params.userId,
    })
  );
  if (!plain) {
    return null;
  }
  try {
    const parsed = JSON.parse(plain) as StoredConnectorPkceTxn;
    if (parsed.userId !== params.userId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function connectorCallbackUrl(params: {
  forwardedHost?: string | null;
  protocol: string | null;
  provider: string;
  requestUrl: string;
}): string | null {
  const baseCallback = callbackUriFor({
    forwardedHost: params.forwardedHost,
    protocol: params.protocol,
    requestUrl: params.requestUrl,
  });
  if (!baseCallback) {
    return null;
  }
  const parsed = new URL(baseCallback);
  // Remplace `/api/user-plugins/.../callback` par le callback dédié connecteur
  const basePath = parsed.pathname.split("/api/")[0] ?? "";
  parsed.pathname = `${basePath}/api/integration/${params.provider}/oauth/callback`;
  parsed.search = "";
  return parsed.toString();
}

export async function buildConnectorAuthorizationUrl(params: {
  forceAccountSelect?: boolean;
  forwardedHost?: string | null;
  pendingGitHubInstallationId?: string | null;
  protocol: string | null;
  requestedAlias?: string | null;
  requestedServices: string[];
  requestUrl: string;
  returnPath: string;
  scopes: string[];
  spec: ConnectorOAuthProviderSpec;
  userId: string;
}): Promise<{
  authorizeUrl: string;
  nonce: string;
  redirectUri: string;
} | null> {
  const redirectUri = connectorCallbackUrl({
    forwardedHost: params.forwardedHost,
    protocol: params.protocol,
    provider: params.spec.id,
    requestUrl: params.requestUrl,
  });
  if (!redirectUri) {
    return null;
  }

  const nonce = newNonce();
  if (!(await issueOauthNonce(nonce))) {
    return null;
  }

  const pkce = params.spec.usePkce ? createPkcePair() : null;
  const saved = await saveConnectorOAuthTransaction({
    codeVerifier: pkce?.codeVerifier,
    nonce,
    pendingGitHubInstallationId: params.pendingGitHubInstallationId ?? null,
    provider: params.spec.id,
    requestedAlias: params.requestedAlias ?? null,
    requestedServices: params.requestedServices,
    userId: params.userId,
  });
  if (!saved) {
    return null;
  }

  const state = sealState({
    i: params.spec.id,
    n: nonce,
    p: `connector:${params.spec.id}`,
    r: params.returnPath,
    u: params.userId,
    x: Date.now() + STATE_TTL_MS,
  });

  const url = new URL(params.spec.authorizeUrl);
  if (params.spec.integrationInstallFlow) {
    // Les intégrations Marketplace Vercel (`/integrations/<slug>/new`) gèrent
    // les permissions et l'URL de retour depuis la console Vercel et ne
    // prennent que `state`.
    url.searchParams.set("state", state);
  } else {
    url.searchParams.set("client_id", params.spec.clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("state", state);
    if (params.scopes.length > 0) {
      url.searchParams.set(
        "scope",
        params.scopes.join(params.spec.scopeSeparator ?? " ")
      );
    }
    if (params.spec.incrementalScopes) {
      url.searchParams.set("include_granted_scopes", "true");
    }
    if (pkce) {
      url.searchParams.set("code_challenge", pkce.codeChallenge);
      url.searchParams.set("code_challenge_method", pkce.codeChallengeMethod);
    }
  }
  for (const [k, v] of Object.entries(params.spec.extraAuthParams ?? {})) {
    url.searchParams.set(k, v);
  }
  if (params.forceAccountSelect && params.spec.id === "google") {
    const existingPrompt = url.searchParams.get("prompt") ?? "";
    const parts = new Set(
      existingPrompt.split(/\s+/).filter(Boolean).concat("select_account")
    );
    url.searchParams.set("prompt", [...parts].join(" "));
  }

  return { authorizeUrl: url.toString(), nonce, redirectUri };
}

export type ExchangedOAuthTokens = {
  accessToken: string;
  expiresAt: Date | null;
  rawPayload: Record<string, unknown>;
  refreshToken: string | null;
  scopes: string[];
};

export async function exchangeConnectorOAuthCode(params: {
  code: string;
  codeVerifier?: string;
  redirectUri: string;
  spec: ConnectorOAuthProviderSpec;
}): Promise<ExchangedOAuthTokens | null> {
  const checked = await validateAndResolveUrl(params.spec.tokenUrl);
  if (checked.error || !checked.host) {
    return null;
  }
  const hostname = checked.host.url.hostname.toLowerCase();
  if (
    !params.spec.allowedHosts.some(
      (allowed) => hostname === allowed || hostname.endsWith(`.${allowed}`)
    )
  ) {
    return null;
  }

  const isJsonBody = params.spec.tokenBodyFormat === "json";
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": isJsonBody
      ? "application/json"
      : "application/x-www-form-urlencoded",
  };

  let serializedBody: string;
  if (isJsonBody) {
    const jsonPayload: Record<string, string> = {
      code: params.code,
      grant_type: "authorization_code",
      redirect_uri: params.redirectUri,
    };
    if (params.codeVerifier) {
      jsonPayload.code_verifier = params.codeVerifier;
    }
    if (params.spec.tokenAuthMethod === "basic") {
      const basic = Buffer.from(
        `${params.spec.clientId}:${params.spec.clientSecret}`,
        "utf8"
      ).toString("base64");
      headers.Authorization = `Basic ${basic}`;
    } else {
      jsonPayload.client_id = params.spec.clientId;
      jsonPayload.client_secret = params.spec.clientSecret;
    }
    serializedBody = JSON.stringify(jsonPayload);
  } else {
    const body = new URLSearchParams({
      code: params.code,
      grant_type: "authorization_code",
      redirect_uri: params.redirectUri,
    });
    if (params.codeVerifier) {
      body.set("code_verifier", params.codeVerifier);
    }
    if (params.spec.tokenAuthMethod === "basic") {
      const basic = Buffer.from(
        `${params.spec.clientId}:${params.spec.clientSecret}`,
        "utf8"
      ).toString("base64");
      headers.Authorization = `Basic ${basic}`;
    } else {
      body.set("client_id", params.spec.clientId);
      body.set("client_secret", params.spec.clientSecret);
    }
    serializedBody = body.toString();
  }

  const response = await safeFetchText(checked.host.url.toString(), {
    allowedProtocols: ["https:"],
    body: serializedBody,
    headers,
    maxBytes: 64_000,
    maxRedirects: 0,
    method: "POST",
    timeoutMs: 12_000,
    tokenOriginAllowlist: [checked.host.url.origin],
  });
  if (!response.ok) {
    // Journalisation diagnostique sans aucun secret ni code d'autorisation.
    const safeError = response.error.split("?")[0]?.slice(0, 120) ?? "";
    console.warn(
      `[oauth] Échec échange token ${params.spec.id} (HTTP ${response.status ?? "inconnu"}${safeError ? `, error=${safeError}` : ""})`
    );
    return null;
  }

  try {
    const parsed = JSON.parse(response.text) as Record<string, unknown>;
    const accessToken =
      typeof parsed.access_token === "string" ? parsed.access_token : "";
    if (!accessToken) {
      return null;
    }
    const refreshToken =
      typeof parsed.refresh_token === "string" ? parsed.refresh_token : null;
    const expiresIn =
      typeof parsed.expires_in === "number" && parsed.expires_in > 0
        ? parsed.expires_in
        : null;
    const scopeStr =
      typeof parsed.scope === "string" ? parsed.scope.trim() : "";
    return {
      accessToken,
      expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null,
      rawPayload: parsed,
      refreshToken,
      scopes: scopeStr ? scopeStr.split(/\s+/).filter(Boolean) : [],
    };
  } catch {
    return null;
  }
}
