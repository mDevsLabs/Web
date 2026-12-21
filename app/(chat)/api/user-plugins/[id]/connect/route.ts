import { type NextRequest, NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { saveConnectorOAuthTransaction } from "@/lib/connectors/oauth-engine";
import { isProductionEnvironment } from "@/lib/constants";
import { isEncryptionConfigured } from "@/lib/mcp/encryption";
import { createPkcePair } from "@/lib/mcp/oauth/shared";
import {
  callbackUriFor,
  issueOauthNonce,
  newNonce,
  OAuthRedirectConfigError,
  STATE_COOKIE_MAX_AGE_S,
  STATE_TTL_MS,
  sealNonceCookie,
  sealState,
  stateCookieName,
} from "@/lib/plugins/core/oauth-state";
import { getUserPlugin } from "@/lib/plugins/core/user-plugin-store";
import { origineConfiance } from "@/lib/security/origine-confiance";

const PROVIDER_KEY = "userplugin";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Route GET déclenchant une mutation d'état (cookie nonce OAuth + redirection) :
  // on exige `origineConfiance` pour bloquer le déclenchement cross-site / same-site.
  if (!origineConfiance(request)) {
    return errorResponse("access_denied", {
      message: "Origine de la requête non autorisée.",
      status: 403,
    });
  }
  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour relier ce plugin.",
    });
  }
  const { id } = await params;
  const plugin = await getUserPlugin(auth.userId, id);
  if (plugin?.kind !== "oauth") {
    return errorResponse("not_found", {
      message: "Plugin OAuth introuvable.",
    });
  }
  if (!plugin.authorizeUrl || !plugin.clientId) {
    return errorResponse("invalid_request", {
      message: "La configuration OAuth du plugin est incomplète.",
    });
  }
  if (!isEncryptionConfigured()) {
    return errorResponse("service_unavailable", {
      message: "La connexion sécurisée est momentanément indisponible.",
    });
  }
  const usePkce =
    request.nextUrl.searchParams.get("pkce") === "1" || !plugin.hasSecret;
  if (!(plugin.hasSecret || usePkce)) {
    return errorResponse("invalid_request", {
      message: "Le secret client du plugin est absent (ou activez PKCE).",
    });
  }
  // L'URI de retour ne dépend jamais du `Host` reçu : soit une origine
  // configurée fait autorité, soit l'hôte est refusé (fail-closed).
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
    logError("GET /api/user-plugins/[id]/connect", new Error(request.url));
    return errorResponse("internal_error", {
      message: "Impossible de préparer l'adresse de retour.",
    });
  }
  const nonce = newNonce();
  if (!(await issueOauthNonce(nonce))) {
    return errorResponse("service_unavailable", {
      message:
        "Le magasin de states OAuth est indisponible. Réessayez la connexion dans quelques instants.",
    });
  }
  const requestedAlias = (request.nextUrl.searchParams.get("alias") ?? "")
    .trim()
    .slice(0, 48);
  const pkce = usePkce ? createPkcePair() : null;
  if (pkce || requestedAlias) {
    const saved = await saveConnectorOAuthTransaction({
      codeVerifier: pkce?.codeVerifier,
      nonce,
      provider: `userplugin:${plugin.id}`,
      requestedAlias: requestedAlias || null,
      requestedServices: [],
      userId: auth.userId,
    });
    if (!saved && pkce) {
      return errorResponse("service_unavailable", {
        message: "Impossible d'initialiser la transaction PKCE.",
      });
    }
  }
  const state = sealState({
    i: plugin.id,
    n: nonce,
    p: PROVIDER_KEY,
    r: `/tools/plugins/custom/${plugin.id}`,
    u: auth.userId,
    x: Date.now() + STATE_TTL_MS,
  });
  let authorize: URL;
  try {
    authorize = new URL(plugin.authorizeUrl);
    if (authorize.protocol !== "https:" || !authorize.hostname) {
      return errorResponse("invalid_request", {
        message:
          "URL d'autorisation invalide : le protocole HTTPS est obligatoire.",
      });
    }
  } catch {
    return errorResponse("invalid_request", {
      message: "URL d'autorisation invalide.",
    });
  }
  authorize.searchParams.set("client_id", plugin.clientId);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("state", state);
  if (pkce) {
    authorize.searchParams.set("code_challenge", pkce.codeChallenge);
    authorize.searchParams.set(
      "code_challenge_method",
      pkce.codeChallengeMethod
    );
  }
  if (plugin.scopes) {
    authorize.searchParams.set("scope", plugin.scopes);
  }
  const response = NextResponse.redirect(authorize);
  const base = request.nextUrl.basePath ?? "";
  response.cookies.set({
    httpOnly: true,
    maxAge: STATE_COOKIE_MAX_AGE_S,
    name: stateCookieName(PROVIDER_KEY),
    path: `${base}/api/user-plugins`,
    sameSite: "lax",
    secure: isProductionEnvironment,
    value: sealNonceCookie({
      nonce,
      pluginId: id,
      provider: PROVIDER_KEY,
      userId: auth.userId,
    }),
  });
  return response;
}
