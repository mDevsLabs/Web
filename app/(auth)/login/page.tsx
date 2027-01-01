import { cookies } from "next/headers";
import { Suspense } from "react";
import {
  LoginForm,
  type PendingVerificationContext,
} from "@/components/auth/login-form";
import { listConfiguredAuthOAuthProviders } from "@/lib/auth/oauth/config";
import { getLastLoginMethodFromCookies } from "@/lib/auth/oauth/last-method.server";
import {
  LOGIN_VERIFY_COOKIE,
  TOTP_CHALLENGE_COOKIE,
  verifyLoginVerifyChallengeToken,
  verifyTotpChallengeToken,
} from "@/lib/auth/otp-challenge";

async function LoginPageContent() {
  const configuredProviders = listConfiguredAuthOAuthProviders();
  const [lastLoginMethod, cookieStore] = await Promise.all([
    getLastLoginMethodFromCookies(),
    cookies(),
  ]);
  const rawTotpChallenge = cookieStore.get(TOTP_CHALLENGE_COOKIE)?.value;
  const rawLoginVerify = cookieStore.get(LOGIN_VERIFY_COOKIE)?.value;
  const [activeTotpChallenge, activeLoginVerify] = await Promise.all([
    rawTotpChallenge ? verifyTotpChallengeToken(rawTotpChallenge) : null,
    rawLoginVerify ? verifyLoginVerifyChallengeToken(rawLoginVerify) : null,
  ]);

  const pendingVerification: PendingVerificationContext | null =
    activeTotpChallenge
      ? { email: activeTotpChallenge.email, initialMethod: "totp" }
      : activeLoginVerify
        ? {
            email: activeLoginVerify.email,
            initialMethod: activeLoginVerify.initialStep,
          }
        : null;

  return (
    <LoginForm
      configuredProviders={configuredProviders}
      hasPendingTotpChallenge={Boolean(activeTotpChallenge)}
      lastLoginMethod={lastLoginMethod}
      pendingVerification={pendingVerification}
    />
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <LoginForm
          configuredProviders={[]}
          hasPendingTotpChallenge={false}
          lastLoginMethod={null}
          pendingVerification={null}
        />
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
