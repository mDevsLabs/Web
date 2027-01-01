"use client";

import { Loader2Icon } from "@mdevs/icons";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { OAuthProviderLogo } from "@/components/auth/oauth-provider-logo";
import {
  AUTH_OAUTH_PROVIDERS,
  type AuthLoginMethod,
  type AuthOAuthProviderId,
  resolveAuthOAuthErrorMessage,
} from "@/lib/auth/oauth/providers";
import { cn } from "@/lib/utils";

export function RecentMethodBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border border-info/25 bg-info/10 px-2 py-0.5 text-[10px] font-medium leading-none text-info",
        className
      )}
    >
      Utilisé récemment
    </span>
  );
}

/**
 * Boutons de connexion OAuth (Google, GitHub, Discord, Notion, Vercel) pour
 * les panneaux /login et /register, avec le badge « Utilisé récemment » issu
 * du cookie `mai_last_login_method`.
 */
export function OAuthLoginButtons({
  acceptedTerms,
  configuredProviders,
  disabled = false,
  lastLoginMethod,
  returnTo,
}: {
  acceptedTerms: boolean;
  configuredProviders: readonly AuthOAuthProviderId[];
  disabled?: boolean;
  lastLoginMethod: AuthLoginMethod | null;
  returnTo: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pendingProvider, setPendingProvider] =
    useState<AuthOAuthProviderId | null>(null);
  const shownErrorRef = useRef<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawCode = params.get("oauthError");
    if (!rawCode || shownErrorRef.current === rawCode) {
      return;
    }
    const message = resolveAuthOAuthErrorMessage(rawCode);
    if (message) {
      shownErrorRef.current = rawCode;
      toast.error(message);
    }
    params.delete("oauthError");
    const nextSearch = params.toString();
    router.replace(nextSearch ? `${pathname}?${nextSearch}` : pathname, {
      scroll: false,
    });
  }, [pathname, router]);

  const configuredSet = new Set(configuredProviders);

  const handleStart = (provider: AuthOAuthProviderId) => {
    if (!acceptedTerms) {
      toast.error(
        "Veuillez accepter les conditions d'utilisation pour continuer."
      );
      return;
    }
    if (!configuredSet.has(provider) || pendingProvider || disabled) {
      return;
    }
    setPendingProvider(provider);
    const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    const params = new URLSearchParams({ mode: "login" });
    if (returnTo && returnTo !== "/") {
      params.set("redirectUrl", returnTo);
    }
    window.location.assign(
      `${base}/api/auth/oauth/${provider}/connect?${params.toString()}`
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="relative flex items-center py-1">
        <div className="flex-1 border-t border-border/60" />
        <span className="px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Ou continuer avec
        </span>
        <div className="flex-1 border-t border-border/60" />
      </div>

      <div className="flex flex-col gap-2">
        {AUTH_OAUTH_PROVIDERS.map((provider) => {
          const isConfigured = configuredSet.has(provider.id);
          const isPending = pendingProvider === provider.id;
          const isRecent = lastLoginMethod === provider.id;

          return (
            <button
              aria-label={
                isConfigured
                  ? `Continuer avec ${provider.label}${isRecent ? " (Utilisé récemment)" : ""}`
                  : `${provider.label} n'est pas configuré sur cette instance`
              }
              className={cn(
                "flex h-10 w-full items-center justify-between gap-2 rounded-lg border px-3.5 text-sm font-medium transition-colors",
                isConfigured
                  ? "cursor-pointer border-border/70 bg-background text-foreground hover:bg-muted/60 disabled:opacity-60"
                  : "cursor-not-allowed border-border/40 bg-muted/20 text-muted-foreground opacity-65",
                isRecent && isConfigured && "border-info/40 bg-info/5"
              )}
              disabled={
                !isConfigured ||
                disabled ||
                (pendingProvider !== null && !isPending)
              }
              key={provider.id}
              onClick={() => handleStart(provider.id)}
              title={
                isConfigured
                  ? undefined
                  : `${provider.label} n'est pas encore configuré sur cette instance.`
              }
              type="button"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                {isPending ? (
                  <Loader2Icon className="size-4 shrink-0 animate-spin" />
                ) : (
                  <OAuthProviderLogo provider={provider.id} />
                )}
                <span className="truncate">
                  Continuer avec {provider.label}
                </span>
              </span>
              {isRecent && isConfigured ? (
                <RecentMethodBadge />
              ) : isConfigured ? null : (
                <span className="shrink-0 text-[10px] font-normal text-muted-foreground">
                  Indisponible
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
