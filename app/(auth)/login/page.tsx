import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";
import { listConfiguredAuthOAuthProviders } from "@/lib/auth/oauth/config";
import { getLastLoginMethodFromCookies } from "@/lib/auth/oauth/last-method.server";

async function LoginPageContent() {
  const configuredProviders = listConfiguredAuthOAuthProviders();
  const lastLoginMethod = await getLastLoginMethodFromCookies();
  return (
    <LoginForm
      configuredProviders={configuredProviders}
      lastLoginMethod={lastLoginMethod}
    />
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={<LoginForm configuredProviders={[]} lastLoginMethod={null} />}
    >
      <LoginPageContent />
    </Suspense>
  );
}
