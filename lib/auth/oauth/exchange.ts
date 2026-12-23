import "server-only";

import { safeFetchText } from "@/lib/web/safe-fetch";
import { validateAndResolveUrl } from "@/lib/web/ssrf";
import type { AuthOAuthProviderSpec } from "./config";

export type AuthOAuthTokenResult = {
  accessToken: string;
  rawPayload: Record<string, unknown>;
};

function isAllowedHost(
  hostname: string,
  allowedHosts: readonly string[]
): boolean {
  const lower = hostname.toLowerCase();
  return allowedHosts.some(
    (allowed) => lower === allowed || lower.endsWith(`.${allowed}`)
  );
}

/**
 * Échange un code d'autorisation OAuth contre un `access_token` éphémère.
 *
 * Aucun secret ni jeton n'est jamais journalisé ; aucune redirection HTTP
 * n'est suivie afin d'empêcher toute exfiltration d'en-tête `Authorization`.
 */
export async function exchangeAuthOAuthCode(params: {
  code: string;
  codeVerifier?: string;
  redirectUri: string;
  spec: AuthOAuthProviderSpec;
}): Promise<AuthOAuthTokenResult | null> {
  const checked = await validateAndResolveUrl(params.spec.tokenUrl);
  if (
    checked.error ||
    !checked.host ||
    checked.host.url.protocol !== "https:"
  ) {
    return null;
  }
  if (!isAllowedHost(checked.host.url.hostname, params.spec.allowedHosts)) {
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
    console.warn(
      `[auth-oauth] Échec échange token ${params.spec.id} (HTTP ${response.status ?? "inconnu"})`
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
    return {
      accessToken,
      rawPayload: parsed,
    };
  } catch {
    return null;
  }
}
