import { Suspense } from "react";
import { RegisterForm } from "@/components/auth/register-form";
import { listConfiguredAuthOAuthProviders } from "@/lib/auth/oauth/config";
import { getLastLoginMethodFromCookies } from "@/lib/auth/oauth/last-method.server";

async function RegisterPageContent() {
  const configuredProviders = listConfiguredAuthOAuthProviders();
  const lastLoginMethod = await getLastLoginMethodFromCookies();
  return (
    <RegisterForm
      configuredProviders={configuredProviders}
      lastLoginMethod={lastLoginMethod}
    />
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <RegisterForm configuredProviders={[]} lastLoginMethod={null} />
      }
    >
      <RegisterPageContent />
    </Suspense>
  );
}
