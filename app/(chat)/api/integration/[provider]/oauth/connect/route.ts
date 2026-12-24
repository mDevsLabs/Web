import { type NextRequest, NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  getGitHubAppInstallUrl,
  isGitHubAppConfigured,
} from "@/lib/connectors/github/app-auth";
import { buildConnectorAuthorizationUrl } from "@/lib/connectors/oauth-engine";
import {
  getConnectorOAuthSpec,
  getGitHubOAuthUserSpec,
} from "@/lib/connectors/provider-oauth-config";
import { getConnectorDefinition } from "@/lib/connectors/registry";
import { isProductionEnvironment } from "@/lib/constants";
import { isConnectorEnabled } from "@/lib/features/connector-research-flags";
import { internalUrl } from "@/lib/integrations/redirect";
import { isEncryptionConfigured } from "@/lib/mcp/encryption";
import {
  issueOauthNonce,
  newNonce,
  STATE_COOKIE_MAX_AGE_S,
  STATE_TTL_MS,
  sealNonceCookie,
  sealState,
  stateCookieName,
} from "@/lib/plugins/core/oauth-state";
import { origineConfiance } from "@/lib/security/origine-confiance";

/**
 * GET /api/integration/[provider]/oauth/connect
 * Démarre le flux OAuth 2.0 (+ PKCE S256) ou l'installation GitHub App
 * (« Tous les dépôts » pré-sélectionnée côté GitHub).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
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
      message: "Connectez-vous pour relier ce service.",
    });
  }

  const { provider } = await params;
  const def = getConnectorDefinition(provider);
  if (!def) {
    return errorResponse("not_found", {
      message: `Connecteur inconnu : « ${provider} ».`,
    });
  }
  const wantsJson = Boolean(
    request.headers.get("accept")?.includes("application/json")
  );
  const respondError = (
    code: "invalid_request" | "service_unavailable" | "internal_error",
    message: string
  ) => {
    if (wantsJson) {
      return errorResponse(code, { message });
    }
    return NextResponse.redirect(
      internalUrl(request.nextUrl, `/tools/plugins/${def.pluginId}`, {
        error: message,
      })
    );
  };

  if (!isConnectorEnabled(provider)) {
    return respondError(
      "service_unavailable",
      `Le connecteur ${def.label} est temporairement désactivé.`
    );
  }
  if (
    !def.authModes.includes("oauth") &&
    !def.authModes.includes("github_app")
  ) {
    return respondError(
      "invalid_request",
      `La connexion OAuth n'est pas proposée pour ${def.label}. Utilisez un jeton d'API personnel.`
    );
  }
  if (!isEncryptionConfigured()) {
    return respondError(
      "service_unavailable",
      "Impossible de sécuriser la connexion OAuth pour le moment."
    );
  }

  // Services demandés (consentement incrémental Google ou service unique).
  const servicesParam = request.nextUrl.searchParams.get("services") ?? "";
  const includeWrite = request.nextUrl.searchParams.get("write") === "1";
  const requestedIds = servicesParam
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const selectedServices = def.services.filter((s) =>
    requestedIds.length > 0 ? requestedIds.includes(s.id) : true
  );
  if (selectedServices.length === 0) {
    return respondError("invalid_request", "Aucun service valide sélectionné.");
  }

  const providerKey = `connector_${provider}`;
  const base = request.nextUrl.basePath ?? "";

  try {
    // Cas GitHub App (installation avec « all repositories » pré-sélectionnée).
    // R-01a : la preuve d'accès utilisateur via OAuth GitHub est obligatoire
    // (GITHUB_APP_CLIENT_ID / GITHUB_APP_CLIENT_SECRET), sinon refus fail-closed.
    if (provider === "github" && isGitHubAppConfigured()) {
      if (!getGitHubOAuthUserSpec()) {
        return respondError(
          "service_unavailable",
          "Impossible de vérifier l'appartenance GitHub App : identifiants OAuth utilisateur manquants côté serveur."
        );
      }
      const nonce = newNonce();
      if (!(await issueOauthNonce(nonce))) {
        return respondError(
          "service_unavailable",
          "Le magasin d'états OAuth est momentanément indisponible."
        );
      }
      const state = sealState({
        i: "github-app",
        n: nonce,
        p: "connector:github",
        r: `/tools/plugins/${def.pluginId}`,
        u: auth.userId,
        x: Date.now() + STATE_TTL_MS,
      });
      const installUrl = getGitHubAppInstallUrl(state);
      if (!installUrl) {
        return respondError(
          "service_unavailable",
          "Impossible de démarrer l'installation GitHub App : identifiants incomplets."
        );
      }
      const response = NextResponse.redirect(installUrl);
      response.cookies.set({
        httpOnly: true,
        maxAge: STATE_COOKIE_MAX_AGE_S,
        name: stateCookieName(providerKey),
        path: `${base}/api/integration`,
        sameSite: "lax",
        secure: isProductionEnvironment,
        value: sealNonceCookie({
          nonce,
          provider: providerKey,
          userId: auth.userId,
        }),
      });
      return response;
    }

    const spec = getConnectorOAuthSpec(provider);
    if (!spec) {
      return respondError(
        "service_unavailable",
        `Impossible de démarrer la connexion OAuth ${def.label} : identifiants OAuth manquants côté serveur.`
      );
    }

    const scopes = new Set<string>();
    if (provider === "google") {
      scopes.add("openid");
      scopes.add("email");
      scopes.add("profile");
    }
    for (const svc of selectedServices) {
      for (const s of svc.minimalReadScopes) {
        scopes.add(s);
      }
      if (includeWrite) {
        for (const s of svc.minimalWriteScopes) {
          scopes.add(s);
        }
      }
    }

    const requestedAlias = (request.nextUrl.searchParams.get("alias") ?? "")
      .trim()
      .slice(0, 48);
    const forceAccountSelect =
      request.nextUrl.searchParams.get("mode") === "add" ||
      provider === "google";

    const forwardedHost = request.headers.get("x-forwarded-host");
    const forwardedProto = request.headers.get("x-forwarded-proto");
    const built = await buildConnectorAuthorizationUrl({
      forceAccountSelect,
      forwardedHost,
      protocol: forwardedProto,
      requestedAlias: requestedAlias || null,
      requestedServices: selectedServices.map((s) => s.id),
      requestUrl: request.url,
      returnPath: `/tools/plugins/${def.pluginId}`,
      scopes: [...scopes],
      spec,
      userId: auth.userId,
    });
    if (!built) {
      return respondError(
        "service_unavailable",
        "Impossible d'initialiser le flux OAuth pour le moment."
      );
    }
    try {
      const redirectOrigin = new URL(built.redirectUri).origin;
      const lastForwardedHost = forwardedHost
        ?.split(",")
        .map((h) => h.trim())
        .filter(Boolean)
        .at(-1);
      const effectiveProto =
        forwardedProto
          ?.split(",")
          .map((p) => p.trim().toLowerCase())
          .filter(Boolean)
          .at(-1) ?? request.nextUrl.protocol.replace(/:$/, "");
      const requestOrigins = new Set([request.nextUrl.origin]);
      if (lastForwardedHost && !lastForwardedHost.includes("/")) {
        try {
          requestOrigins.add(
            new URL(`${effectiveProto}://${lastForwardedHost}`).origin
          );
        } catch {
          // Ignoré : hôte transmis illisible.
        }
      }
      if (!requestOrigins.has(redirectOrigin)) {
        console.warn(
          `[oauth] connect ${provider} : origine requête (${request.nextUrl.origin}) différente de l'URL de retour (${redirectOrigin}).`
        );
        return respondError(
          "service_unavailable",
          `Cette origine n'est pas autorisée pour le retour OAuth ${def.label}. Lancez la connexion depuis ${redirectOrigin} ou déclarez cette preview dans MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS.`
        );
      }
    } catch {
      // Ignoré : l'URL de retour a déjà été validée.
    }

    const response = NextResponse.redirect(built.authorizeUrl);
    response.cookies.set({
      httpOnly: true,
      maxAge: STATE_COOKIE_MAX_AGE_S,
      name: stateCookieName(providerKey),
      path: `${base}/api/integration`,
      sameSite: "lax",
      secure: isProductionEnvironment || request.nextUrl.protocol === "https:",
      value: sealNonceCookie({
        nonce: built.nonce,
        provider: providerKey,
        userId: auth.userId,
      }),
    });
    return response;
  } catch (error) {
    if (error instanceof Error && error.name === "OAuthRedirectConfigError") {
      return respondError("service_unavailable", error.message);
    }
    logError(`GET /api/integration/${provider}/oauth/connect`, error);
    return respondError(
      "internal_error",
      "Impossible de démarrer la connexion OAuth."
    );
  }
}
