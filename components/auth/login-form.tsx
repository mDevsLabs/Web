"use client";

import {
  ArrowLeftIcon,
  EyeIcon,
  EyeOffIcon,
  Loader2Icon,
  ShieldCheckIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  type AuthResponse,
  loginAction,
  resendCodeAction,
  verifyLoginAction,
} from "@/app/(auth)/actions";
import {
  OAuthLoginButtons,
  RecentMethodBadge,
} from "@/components/auth/oauth-login-buttons";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resolveFavoriteAppAfterLogin } from "@/hooks/use-favorite-app";
import { favoriteAppToPath } from "@/lib/apps/catalog";
import {
  isStrictSixDigitCode,
  preventInvalidRecoveryKeyDown,
  preventNonDigitKeyDown,
  RECOVERY_CODE_INPUT_MAX_LENGTH,
  SIX_DIGIT_CODE_LENGTH,
  sanitizeRecoveryCodeInput,
  sanitizeSixDigitCode,
} from "@/lib/auth/code-input";
import type {
  AuthLoginMethod,
  AuthOAuthProviderId,
} from "@/lib/auth/oauth/providers";
import { getReturnToFromSearch } from "@/lib/auth/return-to";
import { TERMS_URL } from "@/lib/constants";

export function LoginForm({
  configuredProviders,
  hasPendingTotpChallenge = false,
  lastLoginMethod,
}: {
  configuredProviders: readonly AuthOAuthProviderId[];
  hasPendingTotpChallenge?: boolean;
  lastLoginMethod: AuthLoginMethod | null;
}) {
  const router = useRouter();

  // Étape 1 : Identifiants | Étape 2 : OTP e-mail | Étape 3 : Challenge TOTP
  const [step, setStep] = useState<"credentials" | "otp" | "totp">(
    "credentials"
  );
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [targetEmail, setTargetEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [totpInputMode, setTotpInputMode] = useState<"totp" | "recovery">(
    "totp"
  );
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [returnTo, setReturnTo] = useState("/");
  // Une destination explicite (redirectUrl/next) prime sur le menu favori :
  // on ne redirige vers l'application préférée QUE pour une entrée neutre.
  const [hasExplicitReturnTo, setHasExplicitReturnTo] = useState(false);

  useEffect(() => {
    const target = getReturnToFromSearch(window.location.search);
    setReturnTo(target);
    setHasExplicitReturnTo(target !== "/");

    // R-02a : ouverture directe de l'étape 2FA TOTP après un retour OAuth
    // lorsque le serveur confirme un cookie `TOTP_CHALLENGE_COOKIE` valide.
    const params = new URLSearchParams(window.location.search);
    if (params.get("totp") === "1" && hasPendingTotpChallenge) {
      setTotpCode("");
      setTotpInputMode("totp");
      setStep("totp");
    }
  }, [hasPendingTotpChallenge]);

  const [isLoading, setIsLoading] = useState(false);
  const [countdown, setCountdown] = useState(60);
  const [canResend, setCanResend] = useState(false);

  // Gestion du compte à rebours pour le renvoi d'OTP
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (step === "otp" && countdown > 0) {
      timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    } else if (countdown === 0) {
      setCanResend(true);
    }
    return () => clearTimeout(timer);
  }, [step, countdown]);

  const finishAuthenticatedRedirect = async (overrideTarget?: string) => {
    toast.success("Connexion réussie ! Bienvenue sur mAI Web");
    if (overrideTarget && overrideTarget !== "/") {
      router.push(overrideTarget);
      router.refresh();
      return;
    }
    if (hasExplicitReturnTo) {
      router.push(returnTo);
      router.refresh();
      return;
    }
    const favorite = await resolveFavoriteAppAfterLogin();
    router.push(favoriteAppToPath(favorite));
    router.refresh();
  };

  // Étape 1 : Envoi des identifiants
  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptedTerms) {
      toast.error(
        "Veuillez accepter les conditions d'utilisation pour vous connecter."
      );
      return;
    }

    if (!(identifier && password)) {
      toast.error("Veuillez renseigner vos identifiants.");
      return;
    }

    setIsLoading(true);
    const formData = new FormData();
    formData.append("identifier", identifier);
    formData.append("password", password);
    formData.append("acceptedTerms", String(acceptedTerms));

    let res: AuthResponse | undefined;
    try {
      res = await loginAction(formData);
    } catch {
      toast.error("Le service est momentanément indisponible. Réessayez.");
      return;
    } finally {
      setIsLoading(false);
    }

    if (!res.success) {
      toast.error(res.error || "Identifiants invalides.");
      return;
    }

    if (res.status === "totp_required") {
      setTargetEmail(res.email || identifier);
      setTotpCode("");
      setTotpInputMode("totp");
      setStep("totp");
      return;
    }

    if (res.status === "authenticated") {
      await finishAuthenticatedRedirect();
      return;
    }

    setTargetEmail(res.email || identifier);
    setStep("otp");
    setCountdown(60);
    setCanResend(false);
    toast.success("Code de sécurité envoyé par e-mail !");
  };

  // Étape 2 : Vérification du code OTP e-mail
  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedOtp = sanitizeSixDigitCode(otpCode);
    if (!isStrictSixDigitCode(cleanedOtp)) {
      toast.error("Veuillez saisir les 6 chiffres du code de vérification.");
      return;
    }

    setIsLoading(true);
    let res: AuthResponse | undefined;
    try {
      res = await verifyLoginAction(targetEmail, cleanedOtp);
    } catch {
      toast.error("Le service est momentanément indisponible. Réessayez.");
      return;
    } finally {
      setIsLoading(false);
    }

    if (!res.success) {
      toast.error(res.error || "Code invalide ou expiré.");
      return;
    }

    if (res.status === "totp_required") {
      setTotpCode("");
      setTotpInputMode("totp");
      setStep("totp");
      return;
    }

    await finishAuthenticatedRedirect();
  };

  // Étape 3 : Validation du challenge 2FA TOTP (ou code de récupération)
  const handleTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned =
      totpInputMode === "totp"
        ? sanitizeSixDigitCode(totpCode)
        : sanitizeRecoveryCodeInput(totpCode);
    if (totpInputMode === "totp") {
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

    setIsLoading(true);
    let challengeReturnTo: string | undefined;
    try {
      const response = await fetch("/api/auth/totp/challenge", {
        body: JSON.stringify({ code: cleaned }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json = (await response.json()) as {
        message?: string;
        returnTo?: string;
        success?: boolean;
      };
      if (!(response.ok && json.success)) {
        toast.error(json.message || "Code de vérification invalide ou expiré.");
        return;
      }
      challengeReturnTo = json.returnTo;
    } catch {
      toast.error("Le service est momentanément indisponible. Réessayez.");
      return;
    } finally {
      setIsLoading(false);
    }

    await finishAuthenticatedRedirect(challengeReturnTo);
  };

  // Renvoi du code OTP e-mail
  const handleResend = async () => {
    if (!canResend) {
      return;
    }
    setIsLoading(true);
    let res: AuthResponse | undefined;
    try {
      res = await resendCodeAction(targetEmail, "login");
    } catch {
      toast.error("Le service est momentanément indisponible. Réessayez.");
      return;
    } finally {
      setIsLoading(false);
    }

    if (res.success) {
      setCountdown(60);
      setCanResend(false);
      toast.success("Un nouveau code a été envoyé !");
    } else {
      toast.error(res.error || "Impossible de renvoyer le code.");
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {step === "credentials" ? (
        <>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Connexion à mAI Web
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Accédez à votre espace d&apos;intelligence artificielle et vos
              modèles.
            </p>
          </div>

          <form
            className="flex flex-col gap-4"
            onSubmit={handleCredentialsSubmit}
          >
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <Label
                  className="text-xs font-medium text-muted-foreground"
                  htmlFor="identifier"
                >
                  E-mail ou Nom d&apos;utilisateur
                </Label>
                {lastLoginMethod === "email" && <RecentMethodBadge />}
              </div>
              <div className="relative">
                <Input
                  autoComplete="username"
                  autoFocus
                  className="h-10 rounded-lg border-border/60 bg-muted/40 pl-3 text-sm focus:bg-background"
                  id="identifier"
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="nom@exemple.fr ou pseudo"
                  required
                  type="text"
                  value={identifier}
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <Label
                className="text-xs font-medium text-muted-foreground"
                htmlFor="password"
              >
                Mot de passe
              </Label>
              <div className="relative">
                <Input
                  autoComplete="current-password"
                  className="h-10 rounded-lg border-border/60 bg-muted/40 pl-3 pr-10 text-sm focus:bg-background"
                  id="password"
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                  type={showPassword ? "text" : "password"}
                  value={password}
                />
                <button
                  aria-label={
                    showPassword
                      ? "Masquer le mot de passe"
                      : "Afficher le mot de passe"
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
                  onClick={() => setShowPassword((prev) => !prev)}
                  tabIndex={-1}
                  type="button"
                >
                  {showPassword ? (
                    <EyeOffIcon className="size-4" />
                  ) : (
                    <EyeIcon className="size-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 pt-1">
              <div className="flex items-center gap-2.5">
                <Checkbox
                  checked={acceptedTerms}
                  id="login-terms"
                  onCheckedChange={(checked) =>
                    setAcceptedTerms(checked === true)
                  }
                />
                <Label
                  className="cursor-pointer select-none text-xs font-normal leading-normal text-muted-foreground"
                  htmlFor="login-terms"
                >
                  J&apos;accepte les{" "}
                  <a
                    className="font-medium text-foreground underline underline-offset-4 transition-colors hover:text-primary"
                    href={TERMS_URL}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    conditions d&apos;utilisation
                  </a>
                </Label>
              </div>
              {!acceptedTerms && (
                <p className="pl-6 text-[11px] font-medium text-destructive">
                  Veuillez accepter les conditions pour continuer.
                </p>
              )}
            </div>

            <Button
              className="mt-1 h-10 w-full rounded-lg bg-foreground text-sm font-medium text-background hover:opacity-90"
              disabled={isLoading}
              type="submit"
            >
              {isLoading ? (
                <>
                  <Loader2Icon className="size-4 animate-spin" />
                  Vérification...
                </>
              ) : (
                "Continuer"
              )}
            </Button>
          </form>

          <OAuthLoginButtons
            acceptedTerms={acceptedTerms}
            configuredProviders={configuredProviders}
            disabled={isLoading}
            lastLoginMethod={lastLoginMethod}
            returnTo={returnTo}
          />

          <p className="text-center text-[13px] text-muted-foreground">
            Pas encore de compte ?{" "}
            <Link
              className="font-medium text-foreground underline-offset-4 hover:underline"
              href="/register"
            >
              Créer un compte
            </Link>
          </p>
        </>
      ) : step === "totp" ? (
        <>
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-medium text-primary">
              <ShieldCheckIcon className="size-4" />
              Double authentification (TOTP)
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Vérification en deux étapes
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {totpInputMode === "totp"
                ? "Saisissez le code à 6 chiffres généré par votre application d'authentification."
                : "Saisissez l'un de vos codes de récupération à usage unique (lettres, chiffres et tirets uniquement)."}
            </p>
          </div>

          <form className="flex flex-col gap-4" onSubmit={handleTotpSubmit}>
            <div className="flex flex-col gap-2">
              <Label
                className="text-xs font-medium text-muted-foreground"
                htmlFor="totpCode"
              >
                {totpInputMode === "totp"
                  ? "Code d'authentification (6 chiffres)"
                  : "Code de récupération à usage unique"}
              </Label>
              {totpInputMode === "totp" ? (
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
              ) : (
                <Input
                  autoComplete="off"
                  autoFocus
                  className="h-12 rounded-lg border-border/60 bg-muted/40 text-center font-mono text-sm font-bold uppercase tracking-wider focus:bg-background sm:text-base"
                  id="totpCode"
                  key="totp-recovery-input"
                  maxLength={RECOVERY_CODE_INPUT_MAX_LENGTH}
                  onChange={(e) =>
                    setTotpCode(sanitizeRecoveryCodeInput(e.target.value))
                  }
                  onKeyDown={preventInvalidRecoveryKeyDown}
                  placeholder="XXXXX-XXXXX-XXXXX-..."
                  required
                  spellCheck={false}
                  type="text"
                  value={totpCode}
                />
              )}
            </div>

            <Button
              className="h-10 w-full rounded-lg bg-foreground text-sm font-medium text-background hover:opacity-90"
              disabled={isLoading}
              type="submit"
            >
              {isLoading ? (
                <>
                  <Loader2Icon className="size-4 animate-spin" />
                  Vérification...
                </>
              ) : (
                "Valider et se connecter"
              )}
            </Button>

            <div className="flex items-center justify-between gap-2 pt-2 text-[13px] text-muted-foreground">
              <button
                className="flex cursor-pointer items-center gap-1 hover:text-foreground"
                onClick={() => {
                  setTotpCode("");
                  setTotpInputMode("totp");
                  setStep("credentials");
                }}
                type="button"
              >
                <ArrowLeftIcon className="size-3.5" />
                Retour
              </button>
              <button
                className="cursor-pointer underline-offset-4 hover:text-foreground hover:underline"
                onClick={() => {
                  setTotpCode("");
                  setTotpInputMode((current) =>
                    current === "totp" ? "recovery" : "totp"
                  );
                }}
                type="button"
              >
                {totpInputMode === "totp"
                  ? "Utiliser un code de récupération"
                  : "Utiliser le code à 6 chiffres"}
              </button>
            </div>
          </form>
        </>
      ) : (
        <>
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
              <strong className="text-foreground">{targetEmail}</strong>.
            </p>
          </div>

          <form className="flex flex-col gap-4" onSubmit={handleOtpSubmit}>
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
                onChange={(e) =>
                  setOtpCode(sanitizeSixDigitCode(e.target.value))
                }
                onKeyDown={preventNonDigitKeyDown}
                pattern="[0-9]{6}"
                placeholder="123456"
                required
                type="text"
                value={otpCode}
              />
            </div>

            <Button
              className="h-10 w-full rounded-lg bg-foreground text-sm font-medium text-background hover:opacity-90"
              disabled={isLoading}
              type="submit"
            >
              {isLoading ? (
                <>
                  <Loader2Icon className="size-4 animate-spin" />
                  Validation...
                </>
              ) : (
                "Se connecter"
              )}
            </Button>

            <div className="flex items-center justify-between pt-2 text-[13px] text-muted-foreground">
              <button
                className="flex cursor-pointer items-center gap-1 hover:text-foreground"
                onClick={() => setStep("credentials")}
                type="button"
              >
                <ArrowLeftIcon className="size-3.5" />
                Retour
              </button>

              <button
                className="cursor-pointer hover:text-foreground disabled:opacity-50"
                disabled={!canResend || isLoading}
                onClick={handleResend}
                type="button"
              >
                {canResend ? "Renvoyer le code" : `Renvoyer (${countdown}s)`}
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
