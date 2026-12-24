import { cookies } from "next/headers";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";
import { listConfiguredAuthOAuthProviders } from "@/lib/auth/oauth/config";
import { getLastLoginMethodFromCookies } from "@/lib/auth/oauth/last-method.server";
import {
  TOTP_CHALLENGE_COOKIE,
  verifyTotpChallengeToken,
} from "@/lib/auth/otp-challenge";

async function LoginPageContent() {
  const configuredProviders = listConfiguredAuthOAuthProviders();
  const [lastLoginMethod, cookieStore] = await Promise.all([
    getLastLoginMethodFromCookies(),
    cookies(),
  ]);
  const rawTotpChallenge = cookieStore.get(TOTP_CHALLENGE_COOKIE)?.value;
  const activeTotpChallenge = rawTotpChallenge
    ? await verifyTotpChallengeToken(rawTotpChallenge)
    : null;
  return (
    <LoginForm
      configuredProviders={configuredProviders}
      hasPendingTotpChallenge={Boolean(activeTotpChallenge)}
      lastLoginMethod={lastLoginMethod}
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
        />
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
