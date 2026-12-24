import { type NextRequest, NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { tierMeetsMinimum } from "@/lib/auth/plan";
import { requireUser } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { isProductionEnvironment } from "@/lib/constants";
import { getUserMcpPrefs } from "@/lib/db/queries";
import { isEncryptionConfigured } from "@/lib/mcp/encryption";
import {
  assertAllowedOAuthUrl,
  createPkcePair,
  discoverMcpOAuthMetadata,
  getMcpOAuthProvider,
  isMcpOAuthTemplateSupported,
  McpOAuthError,
  resolveMcpOAuthClient,
} from "@/lib/mcp/oauth";
import {
  assertMcpRuntimeEnabled,
  toMcpRuntimePreferences,
} from "@/lib/mcp/policy";
import { redactMcpError } from "@/lib/mcp/redaction";
import { getMcpTemplate } from "@/lib/mcp-templates/catalog";
import {
  callbackUriFor,
  issueMcpTemplateOAuthState,
  mcpOAuthCookiePath,
  OAuthRedirectConfigError,
  STATE_COOKIE_MAX_AGE_S,
  sanitizeReturnTo,
} from "@/lib/plugins/core/oauth-state";
import { origineConfiance } from "@/lib/security/origine-confiance";

/**
 * Initie le flux OAuth 2.0 + PKCE pour un modèle MCP autorisé (`linear`, `sentry`).
 *
 * Route GET déclenchant une mutation (cookie nonce signé + transaction Redis +
 * redirection) : protégée par `origineConfiance`, session canonique et
 * découverte SSRF/allowlist sans jamais demander de `*_CLIENT_ID` à l'utilisateur.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ templateId: string }> }
) {
  if (!origineConfiance(request)) {
    return errorResponse("access_denied", {
      message: "Origine de la requête non autorisée.",
      status: 403,
    });
  }

  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour autoriser ce serveur MCP.",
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

  const tierResult = await resolveEffectiveUserTier(auth.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }

  if (!tierMeetsMinimum(tierResult.tier, template.minTier)) {
    return errorResponse("plan_required", {
      message: `Ce modèle nécessite le forfait ${template.minTier}.`,
    });
  }

  if (
    template.activation === "requires_oauth_flow" ||
    template.authType !== "oauth2" ||
    !isMcpOAuthTemplateSupported(template.id)
  ) {
    return errorResponse("conflict", {
      message: `Le flux OAuth interactif n'est pas encore activé pour « ${template.name} ».`,
    });
  }

  const provider = getMcpOAuthProvider(template.id);
  if (!provider) {
    return errorResponse("conflict", {
      message: `Aucun fournisseur OAuth vérifié pour « ${template.name} ».`,
    });
  }

  if (!isEncryptionConfigured()) {
    return errorResponse("service_unavailable", {
      message: "La connexion sécurisée est momentanément indisponible.",
    });
  }

  try {
    const rawPrefs = await getUserMcpPrefs(canonicalUserId);
    const prefs = toMcpRuntimePreferences(rawPrefs);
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
  } catch (error) {
    return errorResponse("access_denied", {
      message:
        error instanceof Error
          ? error.message
          : "Politique MCP : connexion refusée.",
    });
  }

  let redirectUri: string | null;
  try {
    redirectUri = callbackUriFor({
      protocol: request.headers.get("x-forwarded-proto"),
      requestUrl: request.url,
    });
  } catch (error) {
    if (error instanceof OAuthRedirectConfigError) {
      return errorResponse("service_unavailable", {
        message: error.message,
      });
    }
    throw error;
  }
  if (!redirectUri) {
    logError("GET /api/mcp/templates/[templateId]/oauth/connect", {
      templateId,
    });
    return errorResponse("internal_error", {
      message: "Impossible de préparer l'adresse de retour OAuth.",
    });
  }

  try {
    const metadata = await discoverMcpOAuthMetadata(template.id);
    const client = await resolveMcpOAuthClient({
      metadata,
      redirectUri,
      templateId: template.id,
    });
    const pkce = createPkcePair();
    const returnTo =
      sanitizeReturnTo(request.nextUrl.searchParams.get("returnTo")) ??
      `/tools/mcp/${template.id}`;

    const issued = await issueMcpTemplateOAuthState({
      canonicalUserId,
      clientId: client.clientId,
      clientSecret: client.clientSecret,
      codeVerifier: pkce.codeVerifier,
      redirectUri,
      returnTo,
      revocationEndpoint: metadata.revocationEndpoint,
      scopes: metadata.scopesSupported,
      templateId: template.id,
      tokenEndpoint: metadata.tokenEndpoint,
      tokenEndpointAuthMethod: client.tokenEndpointAuthMethod,
    });

    if (!issued) {
      return errorResponse("service_unavailable", {
        message:
          "Le magasin de states OAuth est indisponible. Réessayez dans quelques instants.",
      });
    }

    const authorize = new URL(metadata.authorizationEndpoint);
    authorize.searchParams.set("client_id", client.clientId);
    authorize.searchParams.set("code_challenge", pkce.codeChallenge);
    authorize.searchParams.set(
      "code_challenge_method",
      pkce.codeChallengeMethod
    );
    authorize.searchParams.set("redirect_uri", redirectUri);
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("state", issued.state);
    if (metadata.scopesSupported.length > 0) {
      authorize.searchParams.set("scope", metadata.scopesSupported.join(" "));
    }

    const validatedAuthorizeUrl = await assertAllowedOAuthUrl(
      authorize.toString(),
      provider.allowedHostSuffixes,
      "URL d'autorisation"
    );

    const response = NextResponse.redirect(validatedAuthorizeUrl);
    response.cookies.set({
      httpOnly: true,
      maxAge: STATE_COOKIE_MAX_AGE_S,
      name: issued.cookieName,
      path: mcpOAuthCookiePath(request.nextUrl.basePath),
      sameSite: "lax",
      secure: isProductionEnvironment,
      value: issued.cookieValue,
    });
    return response;
  } catch (error) {
    if (error instanceof McpOAuthError) {
      return errorResponse(
        error.code === "unsupported_template"
          ? "conflict"
          : "service_unavailable",
        {
          message: error.message,
        }
      );
    }
    logError("GET /api/mcp/templates/[templateId]/oauth/connect", {
      reason: redactMcpError(error),
      templateId,
    });
    return errorResponse("service_unavailable", {
      message: "Impossible d'initier la connexion OAuth auprès du fournisseur.",
    });
  }
}
