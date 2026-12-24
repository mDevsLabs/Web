"use client";

import { CheckIcon, Link2Icon, Loader2Icon, UnlinkIcon } from "@mdevs/icons";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { OAuthProviderLogo } from "@/components/auth/oauth-provider-logo";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import {
  RECOVERY_CODE_INPUT_MAX_LENGTH,
  sanitizeRecoveryCodeInput,
} from "@/lib/auth/code-input";
import {
  AUTH_OAUTH_PROVIDERS,
  type AuthOAuthProviderId,
  getAuthOAuthProviderMeta,
  isAuthOAuthProviderId,
  resolveAuthOAuthErrorMessage,
} from "@/lib/auth/oauth/providers";

export type OAuthAccountsResponse = {
  configuredProviders: AuthOAuthProviderId[];
  hasPassword: boolean;
  linkedAccounts: Array<{
    createdAt: string;
    emailVerified: boolean;
    lastUsedAt: string | null;
    provider: AuthOAuthProviderId;
    providerEmail: string | null;
    providerLabel: string | null;
  }>;
  totpEnabled?: boolean;
};

export const OAUTH_ACCOUNTS_SWR_KEY = "/api/auth/oauth/accounts";

export async function fetchOAuthAccounts(
  url: string
): Promise<OAuthAccountsResponse> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) {
    throw new Error("Impossible de charger les comptes liés.");
  }
  return res.json();
}

function formatDateFr(iso: string): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/**
 * Carte de gestion des comptes OAuth de connexion liés au compte mAI dans
 * Paramètres → Profil. Exige le mot de passe actuel pour lier ou délier
 * uniquement lorsque le compte possède un mot de passe local.
 */
export function LinkedAccountsCard() {
  const router = useRouter();
  const pathname = usePathname();
  const { data, error, isLoading, mutate } = useSWR<OAuthAccountsResponse>(
    OAUTH_ACCOUNTS_SWR_KEY,
    fetchOAuthAccounts,
    { revalidateOnFocus: false }
  );

  const [pendingAction, setPendingAction] = useState<{
    mode: "link" | "unlink";
    provider: AuthOAuthProviderId;
  } | null>(null);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmTotpCode, setConfirmTotpCode] = useState("");
  const [busyProvider, setBusyProvider] = useState<AuthOAuthProviderId | null>(
    null
  );
  const handledFlashRef = useRef<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linkedParam = params.get("oauthLinked");
    const errorParam = params.get("oauthError");
    if (!(linkedParam || errorParam)) {
      return;
    }
    const key = `${linkedParam ?? ""}|${errorParam ?? ""}`;
    if (handledFlashRef.current === key) {
      return;
    }
    handledFlashRef.current = key;

    if (linkedParam && isAuthOAuthProviderId(linkedParam)) {
      toast.success(
        `Votre compte ${getAuthOAuthProviderMeta(linkedParam).label} est désormais lié.`
      );
      void mutate();
    } else if (errorParam) {
      const message = resolveAuthOAuthErrorMessage(errorParam);
      if (message) {
        toast.error(message);
      }
    }

    params.delete("oauthLinked");
    params.delete("oauthError");
    const nextSearch = params.toString();
    const hash = window.location.hash;
    router.replace(`${pathname}${nextSearch ? `?${nextSearch}` : ""}${hash}`, {
      scroll: false,
    });
  }, [mutate, pathname, router]);

  const executeLink = async (
    provider: AuthOAuthProviderId,
    options?: { currentPassword?: string; totpCode?: string }
  ) => {
    setBusyProvider(provider);
    try {
      const payload: Record<string, string> = {};
      if (options?.currentPassword) {
        payload.currentPassword = options.currentPassword;
      }
      if (options?.totpCode) {
        payload.totpCode = options.totpCode;
      }
      const res = await fetch(`/api/auth/oauth/${provider}/link/prepare`, {
        body: JSON.stringify(payload),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json = (await res.json()) as {
        connectUrl?: string;
        message?: string;
        ok?: boolean;
      };
      if (!(res.ok && json.ok && json.connectUrl)) {
        toast.error(
          extractApiErrorMessage(json) ||
            "Impossible de préparer la liaison du compte."
        );
        return false;
      }
      window.location.assign(json.connectUrl);
      return true;
    } catch {
      toast.error("Erreur réseau lors de la préparation de la liaison.");
      return false;
    } finally {
      setBusyProvider(null);
    }
  };

  const executeUnlink = async (
    provider: AuthOAuthProviderId,
    currentPassword?: string
  ) => {
    setBusyProvider(provider);
    try {
      const res = await fetch(`/api/auth/oauth/${provider}`, {
        body: JSON.stringify(currentPassword ? { currentPassword } : {}),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        ok?: boolean;
      };
      if (!(res.ok && json.ok)) {
        toast.error(
          extractApiErrorMessage(json) || "Impossible de délier ce fournisseur."
        );
        return false;
      }
      toast.success(
        `Le compte ${getAuthOAuthProviderMeta(provider).label} a été délié.`
      );
      await mutate();
      return true;
    } catch {
      toast.error("Erreur réseau lors de la déliaison.");
      return false;
    } finally {
      setBusyProvider(null);
    }
  };

  const handleActionClick = (
    provider: AuthOAuthProviderId,
    mode: "link" | "unlink"
  ) => {
    if (!data) {
      return;
    }
    const needsPassword = data.hasPassword;
    const needsTotp = mode === "link" && data.totpEnabled === true;
    if (needsPassword || needsTotp) {
      setConfirmPassword("");
      setConfirmTotpCode("");
      setPendingAction({ mode, provider });
      return;
    }
    if (mode === "link") {
      void executeLink(provider);
    } else {
      void executeUnlink(provider);
    }
  };

  const handleConfirmDialog = async () => {
    if (!pendingAction) {
      return;
    }
    const needsPassword = data?.hasPassword ?? true;
    const needsTotp =
      pendingAction.mode === "link" && data?.totpEnabled === true;
    if (needsPassword && !confirmPassword) {
      toast.error("Veuillez saisir votre mot de passe actuel.");
      return;
    }
    if (needsTotp && !confirmTotpCode.trim()) {
      toast.error(
        "Veuillez saisir votre code de double authentification (2FA)."
      );
      return;
    }
    const ok =
      pendingAction.mode === "link"
        ? await executeLink(pendingAction.provider, {
            ...(needsPassword ? { currentPassword: confirmPassword } : {}),
            ...(needsTotp ? { totpCode: confirmTotpCode.trim() } : {}),
          })
        : await executeUnlink(pendingAction.provider, confirmPassword);
    if (ok) {
      setPendingAction(null);
      setConfirmPassword("");
      setConfirmTotpCode("");
    }
  };

  const configuredSet = new Set(data?.configuredProviders ?? []);
  const linkedByProvider = new Map(
    (data?.linkedAccounts ?? []).map((item) => [item.provider, item])
  );
  const linkedCount = data?.linkedAccounts.length ?? 0;
  const hasPassword = data?.hasPassword ?? true;
  const totpEnabled = data?.totpEnabled === true;
  const dialogNeedsTotp = pendingAction?.mode === "link" && totpEnabled;
  const dialogCanSubmit =
    busyProvider === null &&
    (!hasPassword || Boolean(confirmPassword)) &&
    (!dialogNeedsTotp || Boolean(confirmTotpCode.trim()));

  return (
    <section
      aria-labelledby="linked-accounts-heading"
      className="surface-card flex flex-col gap-4 scroll-mt-6"
      id="profile-linked-accounts"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link2Icon className="size-4 text-foreground" />
          <h3
            className="text-sm font-semibold text-foreground"
            id="linked-accounts-heading"
          >
            Comptes de connexion liés
          </h3>
        </div>
        <span className="text-xs text-muted-foreground">
          {linkedCount} lié{linkedCount > 1 ? "s" : ""}
        </span>
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Associez vos comptes Google, GitHub, Discord, Notion ou Vercel pour vous
        connecter directement au même compte mAI. Ces liaisons sont
        indépendantes des connecteurs plugins.
      </p>

      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          Chargement des comptes liés...
        </div>
      ) : error ? (
        <div className="surface-muted text-xs text-destructive">
          Impossible de charger vos comptes de connexion liés.
        </div>
      ) : (
        <div className="flex flex-col divide-y divide-border/50">
          {AUTH_OAUTH_PROVIDERS.map((provider) => {
            const linked = linkedByProvider.get(provider.id);
            const isConfigured = configuredSet.has(provider.id);
            const isBusy = busyProvider === provider.id;
            const isLastMethod =
              Boolean(linked) && !hasPassword && linkedCount <= 1;

            return (
              <div
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                key={provider.id}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-muted/30">
                    <OAuthProviderLogo
                      className="size-4"
                      provider={provider.id}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {provider.label}
                      </span>
                      {linked ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-medium text-success">
                          <CheckIcon className="size-3" />
                          Connecté
                        </span>
                      ) : isConfigured ? null : (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                          Non configuré
                        </span>
                      )}
                    </div>
                    {linked ? (
                      <p className="truncate text-xs text-muted-foreground">
                        {linked.providerEmail || linked.providerLabel || "Lié"}
                        {linked.lastUsedAt
                          ? ` • Dernière utilisation : ${formatDateFr(linked.lastUsedAt)}`
                          : ` • Lié le ${formatDateFr(linked.createdAt)}`}
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {isConfigured
                          ? "Non associé à ce compte."
                          : "Ce fournisseur n'est pas activé sur cette instance."}
                      </p>
                    )}
                  </div>
                </div>

                {linked ? (
                  <button
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/15 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={isBusy || isLastMethod}
                    onClick={() => handleActionClick(provider.id, "unlink")}
                    title={
                      isLastMethod
                        ? "Définissez d'abord un mot de passe local avant de délier votre dernier moyen de connexion."
                        : undefined
                    }
                    type="button"
                  >
                    {isBusy ? (
                      <Loader2Icon className="size-3.5 animate-spin" />
                    ) : (
                      <UnlinkIcon className="size-3.5" />
                    )}
                    Délier
                  </button>
                ) : (
                  <button
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={!isConfigured || isBusy}
                    onClick={() => handleActionClick(provider.id, "link")}
                    type="button"
                  >
                    {isBusy ? (
                      <Loader2Icon className="size-3.5 animate-spin" />
                    ) : (
                      <Link2Icon className="size-3.5" />
                    )}
                    Lier
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!hasPassword && linkedCount === 1 && (
        <p className="surface-muted text-xs text-muted-foreground">
          Aucun mot de passe local n&apos;est défini sur ce compte : votre
          unique fournisseur lié ne peut pas être retiré tant que vous
          n&apos;avez pas créé de mot de passe dans la section{" "}
          <strong className="text-foreground">Sécurité & Mot de passe</strong>.
        </p>
      )}

      <AlertDialog
        onOpenChange={(open) => {
          if (!open) {
            setPendingAction(null);
            setConfirmPassword("");
            setConfirmTotpCode("");
          }
        }}
        open={pendingAction !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingAction?.mode === "unlink"
                ? `Délier ${getAuthOAuthProviderMeta(pendingAction.provider).label}`
                : pendingAction
                  ? `Lier ${getAuthOAuthProviderMeta(pendingAction.provider).label}`
                  : "Confirmation requise"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {hasPassword && dialogNeedsTotp
                ? "Saisissez votre mot de passe actuel ainsi que votre code 2FA (6 chiffres ou code de secours) pour confirmer cette action de sécurité."
                : dialogNeedsTotp
                  ? "Saisissez votre code de double authentification (6 chiffres ou code de secours) pour confirmer cette action de sécurité."
                  : "Saisissez votre mot de passe actuel pour confirmer cette action de sécurité."}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="my-2 flex flex-col gap-3">
            {hasPassword && (
              <div className="flex flex-col gap-2">
                <Label
                  className="text-xs font-medium text-muted-foreground"
                  htmlFor="oauth-confirm-password"
                >
                  Mot de passe actuel
                </Label>
                <PasswordInput
                  autoComplete="current-password"
                  autoFocus
                  id="oauth-confirm-password"
                  key={`${pendingAction?.provider ?? "none"}-${pendingAction?.mode ?? "none"}-pwd`}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && dialogCanSubmit) {
                      e.preventDefault();
                      void handleConfirmDialog();
                    }
                  }}
                  placeholder="••••••••••••"
                  value={confirmPassword}
                />
              </div>
            )}

            {dialogNeedsTotp && (
              <div className="flex flex-col gap-2">
                <Label
                  className="text-xs font-medium text-muted-foreground"
                  htmlFor="oauth-confirm-totp"
                >
                  Code 2FA (6 chiffres ou code de secours)
                </Label>
                <Input
                  autoComplete="one-time-code"
                  autoFocus={!hasPassword}
                  className="font-mono"
                  id="oauth-confirm-totp"
                  key={`${pendingAction?.provider ?? "none"}-${pendingAction?.mode ?? "none"}-totp`}
                  maxLength={RECOVERY_CODE_INPUT_MAX_LENGTH}
                  onChange={(e) =>
                    setConfirmTotpCode(
                      sanitizeRecoveryCodeInput(e.target.value)
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && dialogCanSubmit) {
                      e.preventDefault();
                      void handleConfirmDialog();
                    }
                  }}
                  placeholder="123456"
                  spellCheck={false}
                  type="text"
                  value={confirmTotpCode}
                />
              </div>
            )}
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyProvider !== null}>
              Annuler
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={!dialogCanSubmit}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDialog();
              }}
            >
              {busyProvider === null ? "Confirmer" : "Vérification..."}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
