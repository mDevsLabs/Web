import { type NextRequest, NextResponse } from "next/server";
import { logError } from "@/lib/api/error-response";
import { resolveOAuthLogin } from "@/lib/auth/oauth/account-resolver";
import { getAuthOAuthProviderSpec } from "@/lib/auth/oauth/config";
import { exchangeAuthOAuthCode } from "@/lib/auth/oauth/exchange";
import { resolveAuthOAuthIdentity } from "@/lib/auth/oauth/identity";
import { applyLastLoginMethodCookie } from "@/lib/auth/oauth/last-method.server";
import { isAuthOAuthProviderId } from "@/lib/auth/oauth/providers";
import { linkOAuthAccount } from "@/lib/auth/oauth/repository";
import {
  authCallbackUrl,
  authOAuthCookiePath,
  authOAuthNonceCookieName,
  consumeAuthOAuthCallbackState,
} from "@/lib/auth/oauth/state";
import { requireSensitiveUser } from "@/lib/auth/require-user";
import { getSafeReturnTo } from "@/lib/auth/return-to";
import { MAI_SESSION_MAX_AGE_SECONDS } from "@/lib/auth/session";
import {
  isProductionEnvironment,
  MAI_SESSION_COOKIE,
  MAI_SESSION_COOKIE_LEGACY,
} from "@/lib/constants";
import { internalUrl } from "@/lib/integrations/redirect";
import { timingSafeCompare } from "@/lib/security/timing";

/**
 * GET /api/auth/oauth/[provider]/callback
 * Callback OAuth de connexion / liaison mAI (séparé des connecteurs plugins).
 * Pose directement le cookie de session et `mai_last_login_method` en cas de
 * connexion réussie (sans OTP e-mail ni 2FA TOTP selon la politique choisie).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
) {
  const { provider } = await params;
  const base = request.nextUrl.basePath ?? "";
  const cookiePath = authOAuthCookiePath(base);

  const clearNonce = (response: NextResponse) => {
    if (isAuthOAuthProviderId(provider)) {
      response.cookies.set({
        maxAge: 0,
        name: authOAuthNonceCookieName(provider),
        path: cookiePath,
        value: "",
      });
    }
    return response;
  };

  const failLogin = (errorCode: string) =>
    clearNonce(
      NextResponse.redirect(
        internalUrl(request.nextUrl, "/login", { oauthError: errorCode })
      )
    );

  const failLink = (errorCode: string) => {
    const target = internalUrl(request.nextUrl, "/settings", {
      oauthError: errorCode,
      tab: "profile",
    });
    target.hash = "profile-linked-accounts";
    return clearNonce(NextResponse.redirect(target));
  };

  if (!isAuthOAuthProviderId(provider)) {
    return failLogin("unknown_provider");
  }

  const rawNonceCookie = request.cookies.get(
    authOAuthNonceCookieName(provider)
  )?.value;
  const rawState = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const providerError = request.nextUrl.searchParams.get("error");

  const consumed = await consumeAuthOAuthCallbackState({
    provider,
    rawNonceCookie,
    rawState,
  });
  if (!consumed.ok) {
    return failLogin("invalid_state");
  }

  const fail = consumed.mode === "link" ? failLink : failLogin;

  if (providerError || !code) {
    return fail("access_denied");
  }

  const spec = getAuthOAuthProviderSpec(provider);
  if (!spec) {
    return fail("provider_unavailable");
  }

  try {
    const redirectUri = authCallbackUrl({
      protocol: request.headers.get("x-forwarded-proto"),
      provider,
      requestUrl: request.url,
    });
    if (!redirectUri) {
      return fail("origin_mismatch");
    }

    const exchanged = await exchangeAuthOAuthCode({
      code,
      codeVerifier: consumed.codeVerifier,
      redirectUri,
      spec,
    });
    if (!exchanged) {
      return fail("exchange_failed");
    }

    const identity = await resolveAuthOAuthIdentity({
      accessToken: exchanged.accessToken,
      provider,
      rawPayload: exchanged.rawPayload,
    });
    if (!identity) {
      return fail("identity_failed");
    }

    // Mode liaison dans Paramètres → Profil
    if (consumed.mode === "link") {
      const auth = await requireSensitiveUser();
      if (
        !(
          auth &&
          consumed.userId &&
          timingSafeCompare(auth.userId, consumed.userId)
        )
      ) {
        return failLink("session_mismatch");
      }
      const linked = await linkOAuthAccount({
        emailVerified: identity.emailVerified,
        provider,
        providerAccountId: identity.providerAccountId,
        providerEmail: identity.email,
        providerLabel: identity.label,
        userId: auth.userId,
      });
      if (!linked.ok) {
        return failLink(linked.reason);
      }
      const target = internalUrl(request.nextUrl, "/settings", {
        oauthLinked: provider,
        tab: "profile",
      });
      target.hash = "profile-linked-accounts";
      return clearNonce(NextResponse.redirect(target));
    }

    // Mode connexion / création automatique de compte
    const resolved = await resolveOAuthLogin({
      identity,
      provider,
    });
    if (!resolved.ok) {
      return failLogin(resolved.errorCode);
    }

    const safeTarget = getSafeReturnTo(consumed.returnTo, "/");
    const destination = new URL(`${base}${safeTarget}`, request.nextUrl.origin);
    const response = NextResponse.redirect(destination);

    // Pose explicite du cookie de session sur la réponse de redirection.
    response.cookies.set(MAI_SESSION_COOKIE, resolved.token, {
      httpOnly: true,
      maxAge: MAI_SESSION_MAX_AGE_SECONDS,
      path: "/",
      sameSite: "lax",
      secure: isProductionEnvironment,
    });
    if (MAI_SESSION_COOKIE !== MAI_SESSION_COOKIE_LEGACY) {
      response.cookies.delete(MAI_SESSION_COOKIE_LEGACY);
    }
    applyLastLoginMethodCookie(response, provider);
    return clearNonce(response);
  } catch (error) {
    logError(`GET /api/auth/oauth/${provider}/callback`, error);
    return fail("service_unavailable");
  }
}
