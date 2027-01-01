import { type NextRequest, NextResponse } from "next/server";
import { logError } from "@/lib/api/error-response";
import { resolveOAuthLogin } from "@/lib/auth/oauth/account-resolver";
import { getAuthOAuthProviderSpec } from "@/lib/auth/oauth/config";
import { exchangeAuthOAuthCode } from "@/lib/auth/oauth/exchange";
import { resolveAuthOAuthIdentity } from "@/lib/auth/oauth/identity";
import { applyLastLoginMethodCookie } from "@/lib/auth/oauth/last-method.server";
import { isAuthOAuthProviderId } from "@/lib/auth/oauth/providers";
import {
  findOAuthAccount,
  linkOAuthAccount,
  touchOAuthAccountLastUsed,
} from "@/lib/auth/oauth/repository";
import {
  authCallbackUrl,
  authOAuthCookiePath,
  authOAuthNonceCookieName,
  consumeAuthOAuthCallbackState,
} from "@/lib/auth/oauth/state";
import {
  consumePendingOAuthTotpLink,
  LOGIN_VERIFY_COOKIE,
  OTP_CHALLENGE_COOKIE,
  TOTP_CHALLENGE_COOKIE,
  TOTP_OAUTH_LINK_COOKIE,
} from "@/lib/auth/otp-challenge";
import { requireSensitiveUser } from "@/lib/auth/require-user";
import { getSafeReturnTo } from "@/lib/auth/return-to";
import { completeTotpLoginSession } from "@/lib/auth/server-auth";
import { MAI_SESSION_MAX_AGE_SECONDS } from "@/lib/auth/session";
import { isUserTotpEnabled } from "@/lib/auth/totp";
import {
  isProductionEnvironment,
  MAI_SESSION_COOKIE,
  MAI_SESSION_COOKIE_LEGACY,
} from "@/lib/constants";
import { internalUrl } from "@/lib/integrations/redirect";
import { getClientIp } from "@/lib/net/client-ip";
import { timingSafeCompare } from "@/lib/security/timing";

/**
 * GET /api/auth/oauth/[provider]/callback
 * Callback OAuth de connexion / liaison mAI (séparé des connecteurs plugins).
 * Si la 2FA TOTP est active sur le compte cible, aucun cookie de session n'est
 * émis ici : seul le cookie de challenge `TOTP_CHALLENGE_COOKIE` est posé avant
 * redirection vers l'écran de vérification en deux étapes (`/login?totp=1`).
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

  const failVerify = (errorCode: string) =>
    clearNonce(
      NextResponse.redirect(
        internalUrl(request.nextUrl, "/login", {
          oauthError: errorCode,
          verify: "1",
        })
      )
    );

  const fail =
    consumed.mode === "link"
      ? failLink
      : consumed.mode === "verify"
        ? failVerify
        : failLogin;

  if (providerError || !code) {
    return fail("access_denied");
  }

  const spec = getAuthOAuthProviderSpec(provider);
  if (!spec) {
    return fail("provider_unavailable");
  }

  try {
    const redirectUri = authCallbackUrl({
      forwardedHost: request.headers.get("x-forwarded-host"),
      host: request.headers.get("host"),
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
      // R-02c (défense en profondeur) : si la 2FA TOTP est active, le step-up
      // doit avoir été validé dans la transaction de liaison (fail-closed si illisible).
      let totpEnabled = false;
      try {
        totpEnabled = await isUserTotpEnabled(auth.userId);
      } catch {
        return failLink("service_unavailable");
      }
      if (totpEnabled && !consumed.stepUpTotpVerified) {
        return failLink("totp_reauth_required");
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

    // Mode vérification d'étape 2 (« Autres méthodes de connexion ») :
    // valide que l'identité externe retournée appartient BIEN au compte cible
    // ayant franchi l'étape 1, sans jamais créer ni substituer de compte.
    if (consumed.mode === "verify") {
      const existingLink = await findOAuthAccount(
        provider,
        identity.providerAccountId
      );
      if (
        !(
          existingLink &&
          consumed.userId &&
          timingSafeCompare(existingLink.userId, consumed.userId)
        )
      ) {
        return failVerify("verify_account_mismatch");
      }

      if (consumed.verifyHasPendingOAuthLink) {
        const pendingLink = consumed.verifyJti
          ? await consumePendingOAuthTotpLink({
              jti: consumed.verifyJti,
              userId: existingLink.userId,
            })
          : null;
        if (!pendingLink) {
          return failLogin("verify_session_expired");
        }
        const linked = await linkOAuthAccount({
          emailVerified: pendingLink.emailVerified,
          provider: pendingLink.provider,
          providerAccountId: pendingLink.providerAccountId,
          providerEmail: pendingLink.providerEmail,
          providerLabel: pendingLink.providerLabel,
          userId: existingLink.userId,
        });
        if (!linked.ok) {
          return failLogin("conflict");
        }
      }

      const sessionResult = await completeTotpLoginSession({
        ip: getClientIp(request.headers),
        userAgent: request.headers.get("user-agent") || "",
        userId: existingLink.userId,
      });
      if (!(sessionResult.success && sessionResult.token)) {
        return failLogin("account_blocked");
      }

      await touchOAuthAccountLastUsed(existingLink.id).catch(() => undefined);

      const safeTarget = getSafeReturnTo(consumed.returnTo, "/");
      const destination = new URL(
        `${base}${safeTarget}`,
        request.nextUrl.origin
      );
      const response = NextResponse.redirect(destination);
      response.cookies.set(MAI_SESSION_COOKIE, sessionResult.token, {
        httpOnly: true,
        maxAge: MAI_SESSION_MAX_AGE_SECONDS,
        path: "/",
        sameSite: "lax",
        secure: isProductionEnvironment,
      });
      if (MAI_SESSION_COOKIE !== MAI_SESSION_COOKIE_LEGACY) {
        response.cookies.delete(MAI_SESSION_COOKIE_LEGACY);
      }
      response.cookies.delete(TOTP_CHALLENGE_COOKIE);
      response.cookies.delete(TOTP_OAUTH_LINK_COOKIE);
      response.cookies.delete(LOGIN_VERIFY_COOKIE);
      response.cookies.delete(OTP_CHALLENGE_COOKIE);
      applyLastLoginMethodCookie(response, provider);
      return clearNonce(response);
    }

    // Mode connexion / création automatique de compte
    const safeTarget = getSafeReturnTo(consumed.returnTo, "/");
    const resolved = await resolveOAuthLogin({
      identity,
      provider,
      returnTo: safeTarget,
    });
    if (!resolved.ok) {
      return failLogin(resolved.errorCode);
    }

    // R-02a / R-02b : compte protégé par 2FA TOTP → challenge exigé, aucun
    // cookie de session ni liaison automatique avant validation du code.
    if (resolved.status === "totp_required") {
      const loginQuery: Record<string, string> = { totp: "1" };
      if (safeTarget !== "/") {
        loginQuery.redirectUrl = safeTarget;
      }
      const challengeRes = NextResponse.redirect(
        internalUrl(request.nextUrl, "/login", loginQuery)
      );
      challengeRes.cookies.set(
        TOTP_CHALLENGE_COOKIE,
        resolved.totpChallengeToken,
        {
          httpOnly: true,
          maxAge: 5 * 60,
          path: "/",
          sameSite: "lax",
          secure: isProductionEnvironment,
        }
      );
      if (resolved.pendingOAuthLinkCookie) {
        challengeRes.cookies.set(
          TOTP_OAUTH_LINK_COOKIE,
          resolved.pendingOAuthLinkCookie,
          {
            httpOnly: true,
            maxAge: 5 * 60,
            path: "/",
            sameSite: "lax",
            secure: isProductionEnvironment,
          }
        );
      }
      return clearNonce(challengeRes);
    }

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
