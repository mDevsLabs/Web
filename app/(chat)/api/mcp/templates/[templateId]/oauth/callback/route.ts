import { type NextRequest, NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { tierMeetsMinimum } from "@/lib/auth/plan";
import { requireUser } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import {
  createMcpServer,
  getMcpServerByTemplateId,
  getUserMcpPrefs,
  updateMcpServer,
} from "@/lib/db/queries";
import { isUniqueViolationError } from "@/lib/errors";
import { internalUrl } from "@/lib/integrations/redirect";
import { mcpServerToConfig } from "@/lib/mcp/chat-tools";
import { fetchMcpTools } from "@/lib/mcp/client";
import { isEncryptionConfigured } from "@/lib/mcp/encryption";
import {
  exchangeMcpOAuthCode,
  isMcpOAuthTemplateSupported,
  McpOAuthError,
  storeMcpOAuthTokens,
} from "@/lib/mcp/oauth";
import {
  assertMcpRuntimeEnabled,
  toMcpRuntimePreferences,
} from "@/lib/mcp/policy";
import { redactMcpError, redactMcpText } from "@/lib/mcp/redaction";
import {
  loadMcpSecretDescriptors,
  mergeMcpSecrets,
} from "@/lib/mcp/secrets-config";
import { getMcpTemplate } from "@/lib/mcp-templates/catalog";
import {
  callbackUriFor,
  consumeMcpTemplateOAuthState,
  MCP_TEMPLATE_OAUTH_PROVIDER,
  mcpOAuthCookiePath,
  OAuthRedirectConfigError,
  sanitizeReturnTo,
  stateCookieName,
} from "@/lib/plugins/core/oauth-state";
import { linkMcpServerAsPlugin } from "@/lib/plugins/core/user-plugin-store";
import { timingSafeCompare } from "@/lib/security/timing";

function clearOAuthCookie(request: NextRequest, response: NextResponse) {
  response.cookies.set({
    httpOnly: true,
    maxAge: 0,
    name: stateCookieName(MCP_TEMPLATE_OAUTH_PROVIDER),
    path: mcpOAuthCookiePath(request.nextUrl.basePath),
    sameSite: "lax",
    value: "",
  });
}

function failRedirect(
  request: NextRequest,
  returnPath: string,
  message: string
): NextResponse {
  const response = NextResponse.redirect(
    internalUrl(request.nextUrl, returnPath, { error: message })
  );
  clearOAuthCookie(request, response);
  return response;
}

function rejectForbidden(request: NextRequest, message: string): NextResponse {
  const response = NextResponse.json(
    {
      code: "access_denied",
      message,
      status: 403,
    },
    { status: 403 }
  );
  clearOAuthCookie(request, response);
  return response;
}

/**
 * Callback OAuth 2.0 + PKCE pour les modèles MCP autorisés (`linear`, `sentry`).
 *
 * Pas d'`origineConfiance` car l'appel vient d'une redirection cross-site du
 * fournisseur. L'anti-CSRF repose sur :
 * 1. La session utilisateur canonique (`users.id`) ;
 * 2. Le cookie nonce signé HMAC-SHA256 ;
 * 3. L'état chiffré AES-256-GCM (HKDF + AAD par utilisateur/modèle) ;
 * 4. La consommation atomique du nonce et de la transaction Redis AVANT l'échange du code.
 *
 * En cas d'échec, le serveur n'est JAMAIS marqué connecté ni activé.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ templateId: string }> }
) {
  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour finaliser la connexion MCP.",
    });
  }
  const canonicalUserId = auth.user.id?.trim();
  if (!canonicalUserId) {
    return errorResponse("auth_required", {
      message: "Identifiant utilisateur canonique introuvable.",
    });
  }

  const { templateId } = await params;
  const template = getMcpTemplate(templateId);
  if (!template) {
    return errorResponse("not_found", {
      message: "Modèle MCP introuvable.",
    });
  }

  if (
    template.activation === "requires_oauth_flow" ||
    template.authType !== "oauth2" ||
    !isMcpOAuthTemplateSupported(template.id)
  ) {
    return errorResponse("conflict", {
      message: `Le flux OAuth n'est pas pris en charge pour « ${template.name} ».`,
    });
  }

  const tierResult = await resolveEffectiveUserTier(auth.user);
  if (!tierResult.ok) {
    return failRedirect(
      request,
      `/tools/mcp/${template.id}`,
      "Impossible de vérifier votre forfait pour le moment."
    );
  }

  if (!tierMeetsMinimum(tierResult.tier, template.minTier)) {
    return failRedirect(
      request,
      `/tools/mcp/${template.id}`,
      `Ce modèle nécessite le forfait ${template.minTier}.`
    );
  }

  if (!isEncryptionConfigured()) {
    return failRedirect(
      request,
      `/tools/mcp/${template.id}`,
      "La connexion sécurisée est momentanément indisponible."
    );
  }

  const rawState = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const providerError = request.nextUrl.searchParams.get("error");
  const rawNonceCookie = request.cookies.get(
    stateCookieName(MCP_TEMPLATE_OAUTH_PROVIDER)
  )?.value;

  const consumed = await consumeMcpTemplateOAuthState({
    canonicalUserId,
    rawNonceCookie,
    rawState,
    templateId: template.id,
  });

  if (!consumed.ok) {
    if (
      consumed.reason === "cookie_invalid" ||
      consumed.reason === "user_mismatch"
    ) {
      return rejectForbidden(request, consumed.message);
    }
    return failRedirect(request, `/tools/mcp/${template.id}`, consumed.message);
  }

  const returnPath =
    sanitizeReturnTo(consumed.payload.r) ?? `/tools/mcp/${template.id}`;

  if (providerError || !code) {
    const reason =
      providerError === "access_denied"
        ? "Autorisation OAuth refusée par l'utilisateur."
        : providerError
          ? `Le fournisseur a refusé la connexion (${redactMcpText(providerError, 80)}).`
          : "Code d'autorisation OAuth manquant.";
    return failRedirect(request, returnPath, reason);
  }

  let redirectUri: string | null;
  try {
    redirectUri = callbackUriFor({
      protocol: request.headers.get("x-forwarded-proto"),
      requestUrl: request.url,
    });
  } catch (error) {
    if (error instanceof OAuthRedirectConfigError) {
      return failRedirect(
        request,
        returnPath,
        "Configuration OAuth incomplète."
      );
    }
    throw error;
  }
  if (
    !redirectUri ||
    !timingSafeCompare(redirectUri, consumed.txn.redirectUri)
  ) {
    return failRedirect(
      request,
      returnPath,
      "Adresse de retour OAuth invalide."
    );
  }

  try {
    const rawPrefs = await getUserMcpPrefs(canonicalUserId);
    const prefs = toMcpRuntimePreferences(rawPrefs);
    if (prefs.globalKillSwitch) {
      return failRedirect(
        request,
        returnPath,
        "MCP est désactivé globalement sur ce compte."
      );
    }
    assertMcpRuntimeEnabled(
      {
        args: [],
        command: null,
        env: {},
        isEnabled: true,
        transport: template.transport,
      },
      prefs
    );

    const tokenBundle = await exchangeMcpOAuthCode({
      clientId: consumed.txn.clientId,
      clientSecret: consumed.txn.clientSecret,
      code,
      codeVerifier: consumed.txn.codeVerifier,
      redirectUri,
      templateId: template.id,
      tokenEndpoint: consumed.txn.tokenEndpoint,
      tokenEndpointAuthMethod: consumed.txn.tokenEndpointAuthMethod,
    });

    let server = await getMcpServerByTemplateId({
      templateId: template.id,
      userId: canonicalUserId,
    });

    if (!server) {
      try {
        server = await createMcpServer({
          args: [],
          authType: template.authType,
          description: template.description,
          env: template.env ?? {},
          icon: template.icon.name.toLowerCase(),
          // Activé uniquement après stockage chiffré réussi des jetons.
          isEnabled: false,
          name: template.name,
          rateLimitPerMin: 60,
          requireApproval:
            template.readOnly && template.requireApproval === "always_allow"
              ? "always_allow"
              : template.requireApproval,
          templateId: template.id,
          timeoutMs: 20_000,
          transport: template.transport,
          url: template.url ?? undefined,
          userId: canonicalUserId,
        });
      } catch (error) {
        if (isUniqueViolationError(error)) {
          server = await getMcpServerByTemplateId({
            templateId: template.id,
            userId: canonicalUserId,
          });
        }
        if (!server) {
          throw error;
        }
      }
    }

    await storeMcpOAuthTokens({
      clientId: consumed.txn.clientId,
      clientSecret: consumed.txn.clientSecret,
      revocationEndpoint: consumed.txn.revocationEndpoint,
      serverId: server.id,
      tokenBundle,
      tokenEndpoint: consumed.txn.tokenEndpoint,
      tokenEndpointAuthMethod: consumed.txn.tokenEndpointAuthMethod,
      userId: canonicalUserId,
    });

    let updated = await updateMcpServer({
      data: {
        isEnabled: true,
        uptimeStatus: "online",
      },
      id: server.id,
      userId: canonicalUserId,
    });

    // Découverte initiale best-effort des outils avec le jeton tout juste chiffré :
    // une indisponibilité ponctuelle de `tools/list` n'annule pas le consentement.
    try {
      const descriptors = await loadMcpSecretDescriptors({
        serverId: server.id,
        userId: canonicalUserId,
      });
      const effective = mergeMcpSecrets({
        args: server.args,
        authConfig: server.authConfig,
        authType: server.authType,
        env: server.env,
        headers: server.headers,
        secrets: descriptors,
      });
      const runtimeConfig = {
        ...mcpServerToConfig(updated ?? server),
        authConfig: effective.authConfig,
        env: effective.env,
        headers: effective.headers,
        isEnabled: true,
        userId: canonicalUserId,
      };
      const discovered = await fetchMcpTools(runtimeConfig, prefs);
      updated =
        (await updateMcpServer({
          data: {
            lastSyncAt: new Date(),
            toolsCache: discovered,
            uptimeStatus: "online",
          },
          id: server.id,
          userId: canonicalUserId,
        })) ?? updated;
    } catch (discoveryErr) {
      console.warn(
        `[mcp-oauth] initial_discovery_warning server=${server.id} reason=${redactMcpError(discoveryErr)}`
      );
    }

    await linkMcpServerAsPlugin(updated ?? server).catch((linkErr) => {
      console.warn(
        `[mcp-oauth] plugin_link_warning server=${server?.id} reason=${redactMcpError(linkErr)}`
      );
    });

    const response = NextResponse.redirect(
      internalUrl(request.nextUrl, returnPath, {
        connected: "1",
        serverId: server.id,
        template: template.id,
      })
    );
    clearOAuthCookie(request, response);
    return response;
  } catch (error) {
    const message =
      error instanceof McpOAuthError
        ? error.message
        : `La connexion OAuth a échoué : ${redactMcpError(error)}`;
    logError("GET /api/mcp/templates/[templateId]/oauth/callback", {
      reason: redactMcpError(error),
      templateId: template.id,
    });
    return failRedirect(request, returnPath, message);
  }
}
