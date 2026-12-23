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
  registerAction,
  resendCodeAction,
  verifyRegisterAction,
} from "@/app/(auth)/actions";
import {
  OAuthLoginButtons,
  RecentMethodBadge,
} from "@/components/auth/oauth-login-buttons";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  isStrictSixDigitCode,
  preventNonDigitKeyDown,
  SIX_DIGIT_CODE_LENGTH,
  sanitizeSixDigitCode,
} from "@/lib/auth/code-input";
import type {
  AuthLoginMethod,
  AuthOAuthProviderId,
} from "@/lib/auth/oauth/providers";
// Politique PARTAGÉE avec le serveur : le message affiché ne peut pas annoncer
// un minimum plus faible que celui réellement appliqué.
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password-policy";
import { getReturnToFromSearch } from "@/lib/auth/return-to";
import { TERMS_URL } from "@/lib/constants";

export function RegisterForm({
  configuredProviders,
  lastLoginMethod,
}: {
  configuredProviders: readonly AuthOAuthProviderId[];
  lastLoginMethod: AuthLoginMethod | null;
}) {
  const router = useRouter();

  // Étape 1 : Formulaire d'inscription | Étape 2 : Vérification OTP
  const [step, setStep] = useState<"form" | "otp">("form");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [returnTo, setReturnTo] = useState("/");

  useEffect(() => {
    setReturnTo(getReturnToFromSearch(window.location.search));
  }, []);

  const [isLoading, setIsLoading] = useState(false);
  const [countdown, setCountdown] = useState(60);
  const [canResend, setCanResend] = useState(false);

  // Gestion du compte à rebours
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (step === "otp" && countdown > 0) {
      timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    } else if (countdown === 0) {
      setCanResend(true);
    }
    return () => clearTimeout(timer);
  }, [step, countdown]);

  // Étape 1 : Envoi de l'inscription
  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptedTerms) {
      toast.error(
        "Veuillez accepter les conditions d'utilisation pour créer un compte."
      );
      return;
    }

    if (!(username && email && password)) {
      toast.error("Veuillez renseigner tous les champs.");
      return;
    }

    if (password.length < PASSWORD_MIN_LENGTH) {
      toast.error(
        `Le mot de passe doit comporter au moins ${PASSWORD_MIN_LENGTH} caractères.`
      );
      return;
    }

    setIsLoading(true);
    const formData = new FormData();
    formData.append("username", username.trim());
    formData.append("email", email.trim());
    formData.append("password", password);
    formData.append("acceptedTerms", String(acceptedTerms));

    let res: AuthResponse | undefined;
    try {
      res = await registerAction(formData);
    } catch {
      toast.error("Le service est momentanément indisponible. Réessayez.");
      return;
    } finally {
      setIsLoading(false);
    }

    if (!res.success) {
      toast.error(res.error || "Erreur lors de l'inscription.");
      return;
    }

    setStep("otp");
    setCountdown(60);
    setCanResend(false);
    toast.success("Code de vérification envoyé par e-mail !");
  };

  // Étape 2 : Validation du code OTP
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
      res = await verifyRegisterAction(
        email.trim(),
        username.trim(),
        password,
        cleanedOtp
      );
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

    toast.success("Compte mAI Web créé avec succès ! Bienvenue");
    if (typeof window !== "undefined") {
      localStorage.setItem("mai_onboarding_pending", "1");
    }
    router.push(returnTo);
    router.refresh();
  };

  // Renvoi du code
  const handleResend = async () => {
    if (!canResend) {
      return;
    }
    setIsLoading(true);
    let res: AuthResponse | undefined;
    try {
      res = await resendCodeAction(email.trim(), "register");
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
      {step === "form" ? (
        <>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Créer un compte mAI Web
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Rejoignez mAI Web et accédez gratuitement à vos modèles d&apos;IA.
            </p>
          </div>

          <form className="flex flex-col gap-4" onSubmit={handleFormSubmit}>
            <div className="flex flex-col gap-2">
              <Label
                className="text-xs font-medium text-muted-foreground"
                htmlFor="username"
              >
                Nom d&apos;utilisateur
              </Label>
              <Input
                autoComplete="username"
                autoFocus
                className="h-10 rounded-lg border-border/60 bg-muted/40 pl-3 text-sm focus:bg-background"
                id="username"
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Mathias_Tss"
                required
                type="text"
                value={username}
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <Label
                  className="text-xs font-medium text-muted-foreground"
                  htmlFor="email"
                >
                  Adresse e-mail
                </Label>
                {lastLoginMethod === "email" && <RecentMethodBadge />}
              </div>
              <Input
                autoComplete="email"
                className="h-10 rounded-lg border-border/60 bg-muted/40 pl-3 text-sm focus:bg-background"
                id="email"
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nom@exemple.fr"
                required
                type="email"
                value={email}
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label
                className="text-xs font-medium text-muted-foreground"
                htmlFor="password"
              >
                Mot de passe ({PASSWORD_MIN_LENGTH} caractères min.)
              </Label>
              <div className="relative">
                <Input
                  autoComplete="new-password"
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
                  id="register-terms"
                  onCheckedChange={(checked) =>
                    setAcceptedTerms(checked === true)
                  }
                />
                <Label
                  className="cursor-pointer select-none text-xs font-normal leading-normal text-muted-foreground"
                  htmlFor="register-terms"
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
                  Création en cours...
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
            Vous avez déjà un compte ?{" "}
            <Link
              className="font-medium text-foreground underline-offset-4 hover:underline"
              href="/login"
            >
              Se connecter
            </Link>
          </p>
        </>
      ) : (
        <>
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-medium text-primary">
              <ShieldCheckIcon className="size-4" />
              Confirmation d&apos;inscription
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Vérifiez votre e-mail
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Entrez le code à 6 chiffres envoyé à{" "}
              <strong className="text-foreground">{email}</strong> pour activer
              votre compte.
            </p>
          </div>

          <form className="flex flex-col gap-4" onSubmit={handleOtpSubmit}>
            <div className="flex flex-col gap-2">
              <Label
                className="text-xs font-medium text-muted-foreground"
                htmlFor="otpCode"
              >
                Code de vérification (6 chiffres)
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
                  Activation...
                </>
              ) : (
                "Activer mon compte"
              )}
            </Button>

            <div className="flex items-center justify-between pt-2 text-[13px] text-muted-foreground">
              <button
                className="flex cursor-pointer items-center gap-1 hover:text-foreground"
                onClick={() => setStep("form")}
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
