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
import type {
  AuthLoginMethod,
  AuthOAuthProviderId,
} from "@/lib/auth/oauth/providers";
import { getReturnToFromSearch } from "@/lib/auth/return-to";
import { BACKUP_CODE_MAX_INPUT_LENGTH } from "@/lib/auth/totp/recovery-codes";
import { TERMS_URL } from "@/lib/constants";

export function LoginForm({
  configuredProviders,
  lastLoginMethod,
}: {
  configuredProviders: readonly AuthOAuthProviderId[];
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
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [returnTo, setReturnTo] = useState("/");
  // Une destination explicite (redirectUrl/next) prime sur le menu favori :
  // on ne redirige vers l'application préférée QUE pour une entrée neutre.
  const [hasExplicitReturnTo, setHasExplicitReturnTo] = useState(false);

  useEffect(() => {
    const target = getReturnToFromSearch(window.location.search);
    setReturnTo(target);
    setHasExplicitReturnTo(target !== "/");
  }, []);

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

  const finishAuthenticatedRedirect = async () => {
    toast.success("Connexion réussie ! Bienvenue sur mAI Web");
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
    const cleanedOtp = otpCode.replace(/\D/g, "").slice(0, 6);
    if (cleanedOtp.length !== 6) {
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
      setStep("totp");
      return;
    }

    await finishAuthenticatedRedirect();
  };

  // Étape 3 : Validation du challenge 2FA TOTP (ou code de secours)
  const handleTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = totpCode.trim();
    if (cleaned.length < 6) {
      toast.error("Veuillez saisir un code TOTP ou un code de secours.");
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch("/api/auth/totp/challenge", {
        body: JSON.stringify({ code: cleaned }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json = (await response.json()) as {
        message?: string;
        success?: boolean;
      };
      if (!(response.ok && json.success)) {
        toast.error(json.message || "Code de vérification invalide ou expiré.");
        return;
      }
    } catch {
      toast.error("Le service est momentanément indisponible. Réessayez.");
      return;
    } finally {
      setIsLoading(false);
    }

    await finishAuthenticatedRedirect();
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
              Saisissez le code à 6 chiffres de votre application
              d&apos;authentification ou un code de récupération à usage unique
              (tirets et casse ignorés).
            </p>
          </div>

          <form className="flex flex-col gap-4" onSubmit={handleTotpSubmit}>
            <div className="flex flex-col gap-2">
              <Label
                className="text-xs font-medium text-muted-foreground"
                htmlFor="totpCode"
              >
                Code TOTP ou code de récupération
              </Label>
              <Input
                autoComplete="one-time-code"
                autoFocus
                className="h-12 rounded-lg border-border/60 bg-muted/40 text-center font-mono text-sm font-bold tracking-wider focus:bg-background sm:text-base"
                id="totpCode"
                maxLength={BACKUP_CODE_MAX_INPUT_LENGTH}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="123456 ou code de récupération"
                required
                type="text"
                value={totpCode}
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
                  Vérification...
                </>
              ) : (
                "Valider et se connecter"
              )}
            </Button>

            <div className="flex items-center justify-between pt-2 text-[13px] text-muted-foreground">
              <button
                className="flex cursor-pointer items-center gap-1 hover:text-foreground"
                onClick={() => {
                  setTotpCode("");
                  setStep("credentials");
                }}
                type="button"
              >
                <ArrowLeftIcon className="size-3.5" />
                Retour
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
                maxLength={6}
                onChange={(e) =>
                  setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                pattern="[0-9]*"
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
