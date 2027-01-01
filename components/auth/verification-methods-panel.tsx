"use client";

import {
  ArrowLeftIcon,
  ChevronRightIcon,
  FingerprintPatternIcon,
  KeyRoundIcon,
  Loader2Icon,
  MailIcon,
  ShieldCheckIcon,
} from "@mdevs/icons";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { OAuthProviderLogo } from "@/components/auth/oauth-provider-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import {
  isStrictSixDigitCode,
  preventInvalidRecoveryKeyDown,
  preventNonDigitKeyDown,
  RECOVERY_CODE_INPUT_MAX_LENGTH,
  SIX_DIGIT_CODE_LENGTH,
  sanitizeRecoveryCodeInput,
  sanitizeSixDigitCode,
} from "@/lib/auth/code-input";
import type { AuthOAuthProviderId } from "@/lib/auth/oauth/providers";
import {
  describePasskeyClientError,
  getPasskeyAssertion,
  isPasskeySupported,
  type SerializedAuthenticationOptions,
} from "@/lib/auth/passkey/client";
import type {
  VerificationMethodId,
  VerificationMethodsPayload,
} from "@/lib/auth/verification-methods";

type PanelView = VerificationMethodId | "choose";

type VerificationMethodsPanelProps = {
  email: string;
  initialEmailAlreadySent: boolean;
  initialMethod: "email_otp" | "passkey" | "totp";
  onAuthenticated: (returnTo?: string) => Promise<void>;
  onBackToCredentials: () => void;
  returnTo: string;
};

/**
 * Panneau de vérification d'étape 2 sur `/login` avec sélecteur unifié
 * « Autres méthodes de connexion » : code par e-mail, application
 * d'authentification (TOTP), code de récupération, clé d'accès (Passkey)
 * et comptes OAuth liés.
 */
export function VerificationMethodsPanel({
  email,
  initialEmailAlreadySent,
  initialMethod,
  onAuthenticated,
  onBackToCredentials,
  returnTo,
}: VerificationMethodsPanelProps) {
  const [view, setView] = useState<PanelView>(initialMethod);
  const [lastActiveMethod, setLastActiveMethod] =
    useState<VerificationMethodId>(initialMethod);

  const [methodsData, setMethodsData] =
    useState<VerificationMethodsPayload | null>(null);
  const [methodsLoading, setMethodsLoading] = useState(true);
  const [methodsError, setMethodsError] = useState<string | null>(null);

  const [emailOtpSent, setEmailOtpSent] = useState(initialEmailAlreadySent);
  const [emailCode, setEmailCode] = useState("");
  const [emailCountdown, setEmailCountdown] = useState(
    initialEmailAlreadySent ? 60 : 0
  );

  const [totpCode, setTotpCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");

  const [busy, setBusy] = useState(false);
  const [pendingOAuthProvider, setPendingOAuthProvider] =
    useState<AuthOAuthProviderId | null>(null);
  const [passkeySupported, setPasskeySupported] = useState(true);

  useEffect(() => {
    setPasskeySupported(isPasskeySupported());
  }, []);

  const loadMethods = useCallback(async () => {
    setMethodsLoading(true);
    setMethodsError(null);
    try {
      const res = await fetch("/api/auth/verification/methods", {
        credentials: "same-origin",
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setMethodsError(
          extractApiErrorMessage(json) ||
            "Impossible de charger les autres méthodes de connexion."
        );
        return;
      }
      const payload = (await res.json()) as VerificationMethodsPayload;
      setMethodsData(payload);
    } catch {
      setMethodsError("Erreur réseau lors du chargement des méthodes.");
    } finally {
      setMethodsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMethods();
  }, [loadMethods]);

  useEffect(() => {
    if (emailCountdown <= 0) {
      return;
    }
    const timer = window.setTimeout(
      () => setEmailCountdown((current) => Math.max(0, current - 1)),
      1000
    );
    return () => window.clearTimeout(timer);
  }, [emailCountdown]);

  const displayEmail =
    methodsData?.emailMasked || methodsData?.email || email || "votre e-mail";

  const sendEmailOtp = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/auth/verification/email/send", {
        credentials: "same-origin",
        method: "POST",
      });
      const json = (await res.json().catch(() => ({}))) as {
        details?: { retryAfterSeconds?: number };
        message?: string;
        retryAfterSeconds?: number;
        sent?: boolean;
      };
      if (!res.ok || !json.sent) {
        if (typeof json.details?.retryAfterSeconds === "number") {
          setEmailCountdown(json.details.retryAfterSeconds);
        }
        toast.error(
          extractApiErrorMessage(json) ||
            "Impossible d'envoyer le code par e-mail."
        );
        return false;
      }
      setEmailOtpSent(true);
      setEmailCountdown(json.retryAfterSeconds ?? 60);
      toast.success("Code de vérification envoyé par e-mail !");
      return true;
    } catch {
      toast.error("Le service est momentanément indisponible. Réessayez.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleSelectMethod = async (next: VerificationMethodId) => {
    setLastActiveMethod(next);
    setView(next);
    if (next === "email_otp" && !emailOtpSent) {
      await sendEmailOtp();
    }
  };

  const handleEmailOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeSixDigitCode(emailCode);
    if (!isStrictSixDigitCode(cleaned)) {
      toast.error("Veuillez saisir les 6 chiffres du code reçu par e-mail.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/auth/verification/email/verify", {
        body: JSON.stringify({ code: cleaned }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        returnTo?: string;
        success?: boolean;
      };
      if (!(res.ok && json.success)) {
        const apiMessage = extractApiErrorMessage(json);
        toast.error(
          apiMessage ||
            (res.status >= 500
              ? "Le service est momentanément indisponible. Réessayez."
              : "Code invalide ou expiré.")
        );
        return;
      }
      await onAuthenticated(json.returnTo);
    } catch {
      toast.error("Le service est momentanément indisponible. Réessayez.");
    } finally {
      setBusy(false);
    }
  };

  const handleTotpOrRecoverySubmit = async (
    e: React.FormEvent,
    mode: "recovery" | "totp"
  ) => {
    e.preventDefault();
    const cleaned =
      mode === "totp"
        ? sanitizeSixDigitCode(totpCode)
        : sanitizeRecoveryCodeInput(recoveryCode);

    if (mode === "totp") {
      if (!isStrictSixDigitCode(cleaned)) {
        toast.error(
          "Veuillez saisir les 6 chiffres de votre application d'authentification."
        );
        return;
      }
    } else if (cleaned.replace(/-/g, "").length < 8) {
      toast.error("Veuillez saisir un code de récupération valide.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/auth/totp/challenge", {
        body: JSON.stringify({ code: cleaned }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        returnTo?: string;
        success?: boolean;
      };
      if (!(res.ok && json.success)) {
        const apiMessage = extractApiErrorMessage(json);
        toast.error(
          apiMessage ||
            (res.status >= 500
              ? "Le service est momentanément indisponible. Réessayez."
              : "Code de vérification invalide ou expiré.")
        );
        return;
      }
      await onAuthenticated(json.returnTo);
    } catch {
      toast.error("Le service est momentanément indisponible. Réessayez.");
    } finally {
      setBusy(false);
    }
  };

  const handlePasskeyVerify = async () => {
    if (!passkeySupported) {
      toast.error(
        "Votre navigateur ne prend pas en charge les clés d'accès (WebAuthn)."
      );
      return;
    }

    setBusy(true);
    try {
      const optRes = await fetch("/api/auth/verification/passkey/options", {
        credentials: "same-origin",
        method: "POST",
      });
      const optJson = (await optRes.json().catch(() => ({}))) as {
        challengeId?: string;
        message?: string;
        options?: SerializedAuthenticationOptions;
      };
      if (!(optRes.ok && optJson.challengeId && optJson.options)) {
        toast.error(
          extractApiErrorMessage(optJson) ||
            "Impossible de démarrer la vérification par clé d'accès."
        );
        return;
      }

      const credential = await getPasskeyAssertion(optJson.options);

      const verifyRes = await fetch("/api/auth/verification/passkey/verify", {
        body: JSON.stringify({
          challengeId: optJson.challengeId,
          credential,
        }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const verifyJson = (await verifyRes.json().catch(() => ({}))) as {
        message?: string;
        returnTo?: string;
        success?: boolean;
      };
      if (!(verifyRes.ok && verifyJson.success)) {
        toast.error(
          extractApiErrorMessage(verifyJson) ||
            "Échec de la vérification par clé d'accès."
        );
        return;
      }

      await onAuthenticated(verifyJson.returnTo);
    } catch (error) {
      toast.error(describePasskeyClientError(error));
    } finally {
      setBusy(false);
    }
  };

  const handleOAuthVerify = (provider: AuthOAuthProviderId) => {
    if (busy || pendingOAuthProvider) {
      return;
    }
    setPendingOAuthProvider(provider);
    const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    const params = new URLSearchParams({ mode: "verify" });
    if (returnTo && returnTo !== "/") {
      params.set("redirectUrl", returnTo);
    }
    window.location.assign(
      `${base}/api/auth/oauth/${provider}/connect?${params.toString()}`
    );
  };

  const otherMethodsButton = (
    <button
      className="flex h-10 w-full cursor-pointer items-center justify-between rounded-lg border border-border/70 bg-background px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 disabled:opacity-50"
      disabled={busy}
      onClick={() => {
        if (!methodsData && !methodsLoading) {
          void loadMethods();
        }
        setView("choose");
      }}
      type="button"
    >
      <span className="flex items-center gap-2">
        <KeyRoundIcon className="size-3.5 text-muted-foreground" />
        Autres méthodes de connexion
      </span>
      <ChevronRightIcon className="size-3.5 text-muted-foreground" />
    </button>
  );

  if (view === "choose") {
    const methods = methodsData?.methods;
    return (
      <div className="flex flex-col gap-5">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-primary">
            <ShieldCheckIcon className="size-4" />
            Vérification de connexion
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Autres méthodes de connexion
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Choisissez la méthode souhaitée pour confirmer votre connexion à{" "}
            <strong className="text-foreground">{displayEmail}</strong>.
          </p>
        </div>

        {methodsLoading && !methods ? (
          <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" />
            Chargement des méthodes disponibles...
          </div>
        ) : methodsError && !methods ? (
          <div className="surface-muted flex flex-col gap-2 text-xs text-destructive">
            <p>{methodsError}</p>
            <button
              className="w-fit cursor-pointer font-medium text-foreground underline underline-offset-4"
              onClick={() => void loadMethods()}
              type="button"
            >
              Réessayer
            </button>
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          {/* 1. Code par e-mail */}
          <button
            className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/70 bg-background px-3.5 py-3 text-left transition-colors hover:bg-muted/60 disabled:opacity-50"
            disabled={busy}
            onClick={() => void handleSelectMethod("email_otp")}
            type="button"
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40">
                <MailIcon className="size-4 text-foreground" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">
                  Code par e-mail
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  Recevoir un code à 6 chiffres à {displayEmail}
                </span>
              </span>
            </span>
            <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
          </button>

          {/* 2. Code d'application d'authentification (TOTP) */}
          {methods?.totp.available && (
            <button
              className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/70 bg-background px-3.5 py-3 text-left transition-colors hover:bg-muted/60 disabled:opacity-50"
              disabled={busy}
              onClick={() => void handleSelectMethod("totp")}
              type="button"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40">
                  <ShieldCheckIcon className="size-4 text-foreground" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-foreground">
                    Code d&apos;authentification (TOTP)
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    Code à 6 chiffres depuis votre application 2FA
                  </span>
                </span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
            </button>
          )}

          {/* 3. Clé d'accès (Passkey) */}
          {methods?.passkey.available && (
            <button
              className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/70 bg-background px-3.5 py-3 text-left transition-colors hover:bg-muted/60 disabled:opacity-50"
              disabled={busy}
              onClick={() => void handleSelectMethod("passkey")}
              type="button"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40">
                  <FingerprintPatternIcon className="size-4 text-foreground" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                    Clé d&apos;accès (Passkey)
                    <span className="rounded-full bg-info/10 px-2 py-0.5 text-[10px] font-medium text-info">
                      {methods.passkey.count} clé
                      {methods.passkey.count > 1 ? "s" : ""}
                    </span>
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    Biométrie, appareil de confiance ou clé de sécurité
                  </span>
                </span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
            </button>
          )}

          {/* 4. Code de récupération TOTP */}
          {methods?.recoveryCode.available && (
            <button
              className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/70 bg-background px-3.5 py-3 text-left transition-colors hover:bg-muted/60 disabled:opacity-50"
              disabled={busy}
              onClick={() => void handleSelectMethod("recovery")}
              type="button"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40">
                  <KeyRoundIcon className="size-4 text-foreground" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-foreground">
                    Code de récupération
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    Code de secours à usage unique (
                    {methods.recoveryCode.remainingCount} restant
                    {methods.recoveryCode.remainingCount > 1 ? "s" : ""})
                  </span>
                </span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
            </button>
          )}

          {/* 5. Comptes OAuth liés */}
          {methods?.oauth.available &&
            methods.oauth.providers.map((provider) => {
              const isPending = pendingOAuthProvider === provider.id;
              return (
                <button
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/70 bg-background px-3.5 py-3 text-left transition-colors hover:bg-muted/60 disabled:opacity-50"
                  disabled={busy || pendingOAuthProvider !== null}
                  key={provider.id}
                  onClick={() => handleOAuthVerify(provider.id)}
                  type="button"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40">
                      {isPending ? (
                        <Loader2Icon className="size-4 animate-spin" />
                      ) : (
                        <OAuthProviderLogo provider={provider.id} />
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">
                        Vérifier avec {provider.label}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {provider.providerEmail || "Compte externe lié"}
                      </span>
                    </span>
                  </span>
                  <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                </button>
              );
            })}
        </div>

        <div className="flex items-center justify-between pt-1 text-[13px] text-muted-foreground">
          <button
            className="flex cursor-pointer items-center gap-1 hover:text-foreground"
            onClick={() => setView(lastActiveMethod)}
            type="button"
          >
            <ArrowLeftIcon className="size-3.5" />
            Retour à la vérification
          </button>
          <button
            className="cursor-pointer underline-offset-4 hover:text-foreground hover:underline"
            onClick={onBackToCredentials}
            type="button"
          >
            Changer de compte
          </button>
        </div>
      </div>
    );
  }

  if (view === "passkey") {
    return (
      <div className="flex flex-col gap-5">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-primary">
            <FingerprintPatternIcon className="size-4" />
            Clé d&apos;accès (Passkey)
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Vérifiez votre identité
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Utilisez votre empreinte, reconnaissance faciale, code PIN ou clé de
            sécurité pour confirmer la connexion à{" "}
            <strong className="text-foreground">{displayEmail}</strong>.
          </p>
        </div>

        {passkeySupported ? (
          <Button
            className="h-11 w-full rounded-lg bg-foreground text-sm font-medium text-background hover:opacity-90"
            disabled={busy}
            onClick={() => void handlePasskeyVerify()}
            type="button"
          >
            {busy ? (
              <>
                <Loader2Icon className="size-4 animate-spin" />
                En attente de votre clé d&apos;accès...
              </>
            ) : (
              <>
                <FingerprintPatternIcon className="size-4" />
                Vérifier avec ma clé d&apos;accès
              </>
            )}
          </Button>
        ) : (
          <div className="surface-muted text-xs text-warning">
            Ce navigateur ne prend pas en charge les clés d&apos;accès
            (WebAuthn). Sélectionnez une autre méthode de connexion ci-dessous.
          </div>
        )}

        {otherMethodsButton}

        <div className="flex items-center justify-between pt-1 text-[13px] text-muted-foreground">
          <button
            className="flex cursor-pointer items-center gap-1 hover:text-foreground"
            onClick={onBackToCredentials}
            type="button"
          >
            <ArrowLeftIcon className="size-3.5" />
            Retour
          </button>
        </div>
      </div>
    );
  }

  if (view === "totp" || view === "recovery") {
    const isRecovery = view === "recovery";
    return (
      <div className="flex flex-col gap-5">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-primary">
            <ShieldCheckIcon className="size-4" />
            Double authentification (TOTP)
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {isRecovery
              ? "Code de récupération"
              : "Vérification en deux étapes"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isRecovery
              ? "Saisissez l'un de vos codes de récupération à usage unique (lettres, chiffres et tirets uniquement)."
              : "Saisissez le code à 6 chiffres généré par votre application d'authentification."}
          </p>
        </div>

        <form
          className="flex flex-col gap-4"
          onSubmit={(e) =>
            void handleTotpOrRecoverySubmit(e, isRecovery ? "recovery" : "totp")
          }
        >
          <div className="flex flex-col gap-2">
            <Label
              className="text-xs font-medium text-muted-foreground"
              htmlFor="totpCode"
            >
              {isRecovery
                ? "Code de récupération à usage unique"
                : "Code d'authentification (6 chiffres)"}
            </Label>
            {isRecovery ? (
              <Input
                autoComplete="off"
                autoFocus
                className="h-12 rounded-lg border-border/60 bg-muted/40 text-center font-mono text-sm font-bold uppercase tracking-wider focus:bg-background sm:text-base"
                id="totpCode"
                key="totp-recovery-input"
                maxLength={RECOVERY_CODE_INPUT_MAX_LENGTH}
                onChange={(e) =>
                  setRecoveryCode(sanitizeRecoveryCodeInput(e.target.value))
                }
                onKeyDown={preventInvalidRecoveryKeyDown}
                placeholder="XXXXX-XXXXX-XXXXX-..."
                required
                spellCheck={false}
                type="text"
                value={recoveryCode}
              />
            ) : (
              <Input
                autoComplete="one-time-code"
                autoFocus
                className="h-12 rounded-lg border-border/60 bg-muted/40 text-center font-mono text-xl font-bold tracking-[0.3em] focus:bg-background"
                id="totpCode"
                inputMode="numeric"
                key="totp-numeric-input"
                maxLength={SIX_DIGIT_CODE_LENGTH}
                onChange={(e) =>
                  setTotpCode(sanitizeSixDigitCode(e.target.value))
                }
                onKeyDown={preventNonDigitKeyDown}
                pattern="[0-9]{6}"
                placeholder="123456"
                required
                type="text"
                value={totpCode}
              />
            )}
          </div>

          <Button
            className="h-10 w-full rounded-lg bg-foreground text-sm font-medium text-background hover:opacity-90"
            disabled={busy}
            type="submit"
          >
            {busy ? (
              <>
                <Loader2Icon className="size-4 animate-spin" />
                Vérification...
              </>
            ) : (
              "Valider et se connecter"
            )}
          </Button>

          {otherMethodsButton}

          <div className="flex items-center justify-between gap-2 pt-1 text-[13px] text-muted-foreground">
            <button
              className="flex cursor-pointer items-center gap-1 hover:text-foreground"
              onClick={onBackToCredentials}
              type="button"
            >
              <ArrowLeftIcon className="size-3.5" />
              Retour
            </button>
            <button
              className="cursor-pointer underline-offset-4 hover:text-foreground hover:underline"
              onClick={() => {
                const next = isRecovery ? "totp" : "recovery";
                setLastActiveMethod(next);
                setView(next);
              }}
              type="button"
            >
              {isRecovery
                ? "Utiliser le code à 6 chiffres"
                : "Utiliser un code de récupération"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // Vue par défaut : code par e-mail (email_otp)
  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-primary">
          <ShieldCheckIcon className="size-4" />
          Double authentification
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Code de vérification
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Entrez le code à 6 chiffres envoyé à{" "}
          <strong className="text-foreground">{displayEmail}</strong>.
        </p>
      </div>

      <form className="flex flex-col gap-4" onSubmit={handleEmailOtpSubmit}>
        <div className="flex flex-col gap-2">
          <Label
            className="text-xs font-medium text-muted-foreground"
            htmlFor="otpCode"
          >
            Code de sécurité (6 chiffres)
          </Label>
          <Input
            autoComplete="one-time-code"
            autoFocus
            className="h-12 rounded-lg border-border/60 bg-muted/40 text-center font-mono text-xl font-bold tracking-[0.3em] focus:bg-background"
            id="otpCode"
            inputMode="numeric"
            maxLength={SIX_DIGIT_CODE_LENGTH}
            onChange={(e) => setEmailCode(sanitizeSixDigitCode(e.target.value))}
            onKeyDown={preventNonDigitKeyDown}
            pattern="[0-9]{6}"
            placeholder="123456"
            required
            type="text"
            value={emailCode}
          />
        </div>

        <Button
          className="h-10 w-full rounded-lg bg-foreground text-sm font-medium text-background hover:opacity-90"
          disabled={busy}
          type="submit"
        >
          {busy ? (
            <>
              <Loader2Icon className="size-4 animate-spin" />
              Validation...
            </>
          ) : (
            "Se connecter"
          )}
        </Button>

        {otherMethodsButton}

        <div className="flex items-center justify-between pt-1 text-[13px] text-muted-foreground">
          <button
            className="flex cursor-pointer items-center gap-1 hover:text-foreground"
            onClick={onBackToCredentials}
            type="button"
          >
            <ArrowLeftIcon className="size-3.5" />
            Retour
          </button>

          <button
            className="cursor-pointer hover:text-foreground disabled:opacity-50"
            disabled={emailCountdown > 0 || busy}
            onClick={() => void sendEmailOtp()}
            type="button"
          >
            {emailCountdown > 0
              ? `Renvoyer (${emailCountdown}s)`
              : "Renvoyer le code"}
          </button>
        </div>
      </form>
    </div>
  );
}
