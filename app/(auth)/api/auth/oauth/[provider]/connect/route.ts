import { type NextRequest, NextResponse } from "next/server";
import { logError } from "@/lib/api/error-response";
import { getAuthOAuthProviderSpec } from "@/lib/auth/oauth/config";
import { isAuthOAuthProviderId } from "@/lib/auth/oauth/providers";
import {
  hasLocalPassword,
  listUserOAuthAccounts,
} from "@/lib/auth/oauth/repository";
import {
  AUTH_OAUTH_COOKIE_MAX_AGE_S,
  type AuthOAuthFlowMode,
  authOAuthCookiePath,
  authOAuthNonceCookieName,
  authOAuthReauthCookieName,
  buildAuthOAuthRedirect,
  consumeLinkReauthCookie,
} from "@/lib/auth/oauth/state";
import { requireSensitiveUser } from "@/lib/auth/require-user";
import { getSafeReturnTo } from "@/lib/auth/return-to";
import { isUserTotpEnabled } from "@/lib/auth/totp";
import { resolveActiveVerificationChallenge } from "@/lib/auth/verification-challenge";
import { isProductionEnvironment } from "@/lib/constants";
import { internalUrl } from "@/lib/integrations/redirect";
import { isEncryptionConfigured } from "@/lib/mcp/encryption";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";

/**
 * GET /api/auth/oauth/[provider]/connect?mode=login|link&redirectUrl=...
 * Démarre un flux d'authentification ou de liaison OAuth mAI (strictement
 * séparé des connecteurs plugins `/api/integration/*`).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
) {
  const { provider } = await params;
  const rawMode = request.nextUrl.searchParams.get("mode");
  const mode: AuthOAuthFlowMode =
    rawMode === "link" ? "link" : rawMode === "verify" ? "verify" : "login";
  const base = request.nextUrl.basePath ?? "";
  const cookiePath = authOAuthCookiePath(base);

  const errorRedirect = (errorCode: string) => {
    if (mode === "link") {
      const target = internalUrl(request.nextUrl, "/settings", {
        oauthError: errorCode,
        tab: "profile",
      });
      target.hash = "profile-linked-accounts";
      return NextResponse.redirect(target);
    }
    if (mode === "verify") {
      return NextResponse.redirect(
        internalUrl(request.nextUrl, "/login", {
          oauthError: errorCode,
          verify: "1",
        })
      );
    }
    return NextResponse.redirect(
      internalUrl(request.nextUrl, "/login", { oauthError: errorCode })
    );
  };

  if (!isAuthOAuthProviderId(provider)) {
    return errorRedirect("unknown_provider");
  }

  const ip = getClientIp(request.headers);
  let boundUserId: string | undefined;
  let clearReauthCookie = false;
  let stepUpTotpVerified = false;
  let verifyHasPendingOAuthLink = false;
  let verifyJti: string | undefined;
  let verifyLoginMethod: string | undefined;
  let verifyReturnTo: string | undefined;

  if (mode === "link") {
    const auth = await requireSensitiveUser();
    if (!auth) {
      return NextResponse.redirect(
        internalUrl(request.nextUrl, "/login", {
          redirectUrl: "/settings?tab=profile#profile-linked-accounts",
        })
      );
    }
    boundUserId = auth.userId;

    const rateCheck = await checkAuthRateLimit({
      action: "oauth_start",
      identifier: auth.userId,
      ip,
    });
    if (!rateCheck.allowed) {
      return errorRedirect("rate_limited");
    }

    try {
      const [passwordRequired, totpRequired] = await Promise.all([
        hasLocalPassword(auth.userId),
        isUserTotpEnabled(auth.userId),
      ]);
      if (passwordRequired || totpRequired) {
        clearReauthCookie = true;
        const reauthCookie = request.cookies.get(
          authOAuthReauthCookieName(provider)
        )?.value;
        const validReauth = await consumeLinkReauthCookie({
          provider,
          rawCookie: reauthCookie,
          requireTotpVerified: totpRequired,
          userId: auth.userId,
        });
        if (!validReauth) {
          const res = errorRedirect(
            totpRequired && !passwordRequired
              ? "totp_reauth_required"
              : "reauth_required"
          );
          res.cookies.set({
            maxAge: 0,
            name: authOAuthReauthCookieName(provider),
            path: cookiePath,
            value: "",
          });
          return res;
        }
        stepUpTotpVerified = totpRequired;
      }
    } catch (error) {
      logError(`GET /api/auth/oauth/${provider}/connect (reauth)`, error);
      return errorRedirect("service_unavailable");
    }
  } else if (mode === "verify") {
    const challenge = await resolveActiveVerificationChallenge();
    if (!challenge) {
      return NextResponse.redirect(
        internalUrl(request.nextUrl, "/login", {
          oauthError: "verify_session_expired",
        })
      );
    }

    const rateCheck = await checkAuthRateLimit({
      action: "oauth_start",
      identifier: challenge.userId,
      ip,
    });
    if (!rateCheck.allowed) {
      return errorRedirect("rate_limited");
    }

    // Empêche d'utiliser le fournisseur déjà employé au facteur 1.
    if (challenge.loginMethod === provider) {
      return errorRedirect("verify_account_mismatch");
    }

    try {
      const linkedAccounts = await listUserOAuthAccounts(challenge.userId);
      const isLinked = linkedAccounts.some(
        (account) => account.provider === provider
      );
      if (!isLinked) {
        return errorRedirect("verify_account_mismatch");
      }
    } catch (error) {
      logError(`GET /api/auth/oauth/${provider}/connect (verify)`, error);
      return errorRedirect("service_unavailable");
    }

    boundUserId = challenge.userId;
    verifyHasPendingOAuthLink = Boolean(challenge.hasPendingOAuthLink);
    verifyJti = challenge.jti;
    verifyLoginMethod = challenge.loginMethod;
    verifyReturnTo = challenge.returnTo;
  } else {
    const rateCheck = await checkAuthRateLimit({
      action: "oauth_start",
      ip,
    });
    if (!rateCheck.allowed) {
      return errorRedirect("rate_limited");
    }
  }

  if (!isEncryptionConfigured()) {
    return errorRedirect("service_unavailable");
  }
  const spec = getAuthOAuthProviderSpec(provider);
  if (!spec) {
    return errorRedirect("provider_unavailable");
  }

  const returnTo =
    mode === "link"
      ? "/settings?tab=profile#profile-linked-accounts"
      : mode === "verify"
        ? getSafeReturnTo(
            verifyReturnTo ??
              request.nextUrl.searchParams.get("redirectUrl") ??
              request.nextUrl.searchParams.get("next")
          )
        : getSafeReturnTo(
            request.nextUrl.searchParams.get("redirectUrl") ??
              request.nextUrl.searchParams.get("next")
          );

  try {
    const built = await buildAuthOAuthRedirect({
      forwardedHost: request.headers.get("x-forwarded-host"),
      host: request.headers.get("host"),
      mode,
      protocol: request.headers.get("x-forwarded-proto"),
      requestUrl: request.url,
      returnTo,
      spec,
      stepUpTotpVerified,
      userId: boundUserId,
      ...(mode === "verify" && verifyHasPendingOAuthLink
        ? { verifyHasPendingOAuthLink: true }
        : {}),
      ...(mode === "verify" && verifyJti ? { verifyJti } : {}),
      ...(mode === "verify" && verifyLoginMethod ? { verifyLoginMethod } : {}),
    });
    if (!built.ok) {
      return errorRedirect(
        built.reason === "origin_mismatch"
          ? "origin_mismatch"
          : "service_unavailable"
      );
    }

    const secure =
      isProductionEnvironment || request.nextUrl.protocol === "https:";
    const response = NextResponse.redirect(built.authorizeUrl);
    response.cookies.set({
      httpOnly: true,
      maxAge: AUTH_OAUTH_COOKIE_MAX_AGE_S,
      name: authOAuthNonceCookieName(provider),
      path: cookiePath,
      sameSite: "lax",
      secure,
      value: built.nonceCookieValue,
    });
    if (clearReauthCookie) {
      response.cookies.set({
        maxAge: 0,
        name: authOAuthReauthCookieName(provider),
        path: cookiePath,
        value: "",
      });
    }
    return response;
  } catch (error) {
    if (error instanceof Error && error.name === "OAuthRedirectConfigError") {
      return errorRedirect("origin_mismatch");
    }
    logError(`GET /api/auth/oauth/${provider}/connect`, error);
    return errorRedirect("service_unavailable");
  }
}
