import { type NextRequest, NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { consumeConnectorOAuthTransaction } from "@/lib/connectors/oauth-engine";
import { internalUrl } from "@/lib/integrations/redirect";
import {
  callbackUriFor,
  consumeOauthNonce,
  OAuthRedirectConfigError,
  openNonceCookie,
  openState,
  stateCookieName,
} from "@/lib/plugins/core/oauth-state";
import {
  getUserPlugin,
  readPluginSecret,
  storeOauthAccessToken,
} from "@/lib/plugins/core/user-plugin-store";
import { timingSafeCompare } from "@/lib/security/timing";
import { safeFetchText } from "@/lib/web/safe-fetch";
import { validateAndResolveUrl } from "@/lib/web/ssrf";

function pluginReturn(
  request: NextRequest,
  pluginId: string,
  query: Record<string, string | undefined>
) {
  return internalUrl(
    request.nextUrl,
    `/tools/plugins/custom/${pluginId}`,
    query
  );
}

const PROVIDER_KEY = "userplugin";

function fail(request: NextRequest, pluginId: string, message: string) {
  const response = NextResponse.redirect(
    pluginReturn(request, pluginId, { error: message })
  );
  response.cookies.set({
    maxAge: 0,
    name: stateCookieName(PROVIDER_KEY),
    path: `${request.nextUrl.basePath ?? ""}/api/user-plugins`,
    value: "",
  });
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
  response.cookies.set({
    httpOnly: true,
    maxAge: 0,
    name: stateCookieName(PROVIDER_KEY),
    path: `${request.nextUrl.basePath ?? ""}/api/user-plugins`,
    sameSite: "lax",
    value: "",
  });
  return response;
}

// Callback OAuth appelé par redirection cross-site depuis le fournisseur externe :
// `origineConfiance` n'est PAS appliquée ici car le navigateur arrive en cross-site.
// La protection anti-CSRF repose sur la session authentifiée (`requireUser`), le
// cookie de double soumission signé (`openNonceCookie`) et le contrôle `auth.userId === payload.u`.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour finaliser la connexion du plugin.",
    });
  }
  const { id } = await params;
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const providerError = request.nextUrl.searchParams.get("error");
  const rawNonceCookie = request.cookies.get(
    stateCookieName(PROVIDER_KEY)
  )?.value;
  const nonce = openNonceCookie(rawNonceCookie, {
    pluginId: id,
    provider: PROVIDER_KEY,
    userId: auth.userId,
  });
  if (!nonce) {
    return rejectForbidden(
      request,
      "Jeton de session OAuth invalide ou absent."
    );
  }
  const payload = openState(state, { nonce, provider: PROVIDER_KEY });
  if (payload && !timingSafeCompare(auth.userId, payload.u)) {
    return rejectForbidden(
      request,
      "Session utilisateur incompatible avec l'état OAuth."
    );
  }
  if (!payload || payload.i !== id) {
    return fail(request, id, "État de connexion invalide. Recommencez.");
  }
  // Consommation atomique AVANT l'échange du code : un second callback avec le
  // même state (même cookie) est refusé, même dans la fenêtre de 5 minutes.
  if (!(await consumeOauthNonce(payload.n))) {
    return fail(request, id, "État de connexion déjà utilisé. Recommencez.");
  }
  if (providerError || !code) {
    return fail(request, id, "Le fournisseur a refusé la connexion.");
  }
  let redirectUri: string | null;
  try {
    redirectUri = callbackUriFor({
      protocol: request.headers.get("x-forwarded-proto"),
      requestUrl: request.url,
    });
  } catch (error) {
    if (error instanceof OAuthRedirectConfigError) {
      return fail(request, id, "Configuration OAuth incomplète.");
    }
    throw error;
  }
  if (!redirectUri) {
    return fail(request, id, "Adresse de retour invalide.");
  }
  try {
    const [secret, plugin, pkceTxn] = await Promise.all([
      readPluginSecret({
        key: "client_secret",
        pluginId: id,
        userId: payload.u,
      }),
      getUserPlugin(payload.u, id),
      consumeConnectorOAuthTransaction({
        nonce: payload.n,
        provider: `userplugin:${id}`,
        userId: payload.u,
      }).catch(() => null),
    ]);
    if (!plugin?.tokenUrl || !plugin.clientId) {
      return fail(request, id, "Configuration OAuth incomplète.");
    }
    if (!(secret || pkceTxn?.codeVerifier)) {
      return fail(
        request,
        id,
        "Secret client ou vérificateur PKCE absent : recommencez la connexion."
      );
    }
    const checked = await validateAndResolveUrl(plugin.tokenUrl);
    if (
      checked.error ||
      !checked.host ||
      checked.host.url.protocol !== "https:"
    ) {
      return fail(request, id, "URL de jeton refusée.");
    }
    const body = new URLSearchParams({
      client_id: plugin.clientId,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    });
    if (secret) {
      body.set("client_secret", secret);
    }
    if (pkceTxn?.codeVerifier) {
      body.set("code_verifier", pkceTxn.codeVerifier);
    }
    // La requête porte `client_secret` : elle passe par le client épinglé, qui
    // résout l'hôte, vérifie TOUTES ses adresses, épingle celle retenue sur le
    // socket et revalide chaque saut. Aucune redirection n'est suivie
    // (`maxRedirects: 0`) : un 3xx renverrait le corps — donc le secret — vers
    // une destination choisie par le fournisseur.
    const tokenResponse = await safeFetchText(checked.host.url.toString(), {
      allowedProtocols: ["https:"],
      body: body.toString(),
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      maxBytes: 64_000,
      maxRedirects: 0,
      method: "POST",
      timeoutMs: 10_000,
    });
    if (!tokenResponse.ok) {
      return fail(request, id, "Échange du code refusé par le fournisseur.");
    }
    const parsed = JSON.parse(tokenResponse.text) as {
      access_token?: unknown;
      expires_in?: unknown;
      refresh_token?: unknown;
      scope?: unknown;
    };
    if (typeof parsed.access_token !== "string" || !parsed.access_token) {
      return fail(request, id, "Le fournisseur n'a pas renvoyé de jeton.");
    }
    const expiresAt =
      typeof parsed.expires_in === "number" && parsed.expires_in > 0
        ? new Date(Date.now() + parsed.expires_in * 1000)
        : null;
    const accountLabel = pkceTxn?.requestedAlias || "Compte connecté";
    const providerAccountId = pkceTxn?.requestedAlias
      ? `alias:${pkceTxn.requestedAlias.toLowerCase().replaceAll(/\s+/g, "-")}`
      : `oauth:${payload.n.slice(0, 12)}`;
    await storeOauthAccessToken({
      accessToken: parsed.access_token,
      accountLabel,
      displayAlias: pkceTxn?.requestedAlias ?? undefined,
      expiresAt,
      pluginId: id,
      providerAccountId,
      refreshToken:
        typeof parsed.refresh_token === "string" ? parsed.refresh_token : null,
      scopes: typeof parsed.scope === "string" ? parsed.scope : "",
      userId: payload.u,
    });
    const done = NextResponse.redirect(
      pluginReturn(request, id, { connected: "1" })
    );
    done.cookies.set({
      maxAge: 0,
      name: stateCookieName(PROVIDER_KEY),
      path: `${request.nextUrl.basePath ?? ""}/api/user-plugins`,
      value: "",
    });
    return done;
  } catch (error) {
    logError("GET /api/user-plugins/[id]/callback", error);
    return fail(request, id, "Connexion impossible.");
  }
}
