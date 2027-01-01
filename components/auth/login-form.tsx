"use client";

import { EyeIcon, EyeOffIcon, Loader2Icon } from "@mdevs/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { type AuthResponse, loginAction } from "@/app/(auth)/actions";
import {
  OAuthLoginButtons,
  RecentMethodBadge,
} from "@/components/auth/oauth-login-buttons";
import { VerificationMethodsPanel } from "@/components/auth/verification-methods-panel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resolveFavoriteAppAfterLogin } from "@/hooks/use-favorite-app";
import { favoriteAppToPath } from "@/lib/apps/catalog";
import {
  type AuthLoginMethod,
  type AuthOAuthProviderId,
  resolveAuthOAuthErrorMessage,
} from "@/lib/auth/oauth/providers";
import { getReturnToFromSearch } from "@/lib/auth/return-to";
import { TERMS_URL } from "@/lib/constants";

export type PendingVerificationContext = {
  email: string;
  initialMethod: "email_otp" | "passkey" | "totp";
};

export function LoginForm({
  configuredProviders,
  hasPendingTotpChallenge = false,
  lastLoginMethod,
  pendingVerification = null,
}: {
  configuredProviders: readonly AuthOAuthProviderId[];
  hasPendingTotpChallenge?: boolean;
  lastLoginMethod: AuthLoginMethod | null;
  pendingVerification?: PendingVerificationContext | null;
}) {
  const router = useRouter();

  // Étape 1 : Identifiants | Étape 2 : Vérification multi-méthodes
  const [step, setStep] = useState<"credentials" | "verify">("credentials");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [targetEmail, setTargetEmail] = useState("");
  const [verifyInitialMethod, setVerifyInitialMethod] = useState<
    "email_otp" | "passkey" | "totp"
  >("email_otp");
  const [verifyEmailAlreadySent, setVerifyEmailAlreadySent] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [returnTo, setReturnTo] = useState("/");
  // Une destination explicite (redirectUrl/next) prime sur le menu favori :
  // on ne redirige vers l'application préférée QUE pour une entrée neutre.
  const [hasExplicitReturnTo, setHasExplicitReturnTo] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const oauthErrorShownRef = useRef<string | null>(null);

  const finishAuthenticatedRedirect = useCallback(
    async (overrideTarget?: string) => {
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
    },
    [hasExplicitReturnTo, returnTo, router]
  );

  useEffect(() => {
    const target = getReturnToFromSearch(window.location.search);
    setReturnTo(target);
    setHasExplicitReturnTo(target !== "/");

    const params = new URLSearchParams(window.location.search);

    // Retour vers l'étape 2 après un callback OAuth (?totp=1 ou ?verify=1)
    const oauthErrorCode = params.get("oauthError");
    const activePending =
      pendingVerification ??
      (hasPendingTotpChallenge
        ? { email: "", initialMethod: "totp" as const }
        : null);

    if (
      (params.get("totp") === "1" || params.get("verify") === "1") &&
      activePending
    ) {
      if (oauthErrorCode && oauthErrorShownRef.current !== oauthErrorCode) {
        const message = resolveAuthOAuthErrorMessage(oauthErrorCode);
        if (message) {
          oauthErrorShownRef.current = oauthErrorCode;
          toast.error(message);
        }
        params.delete("oauthError");
        const cleanSearch = params.toString();
        const nextUrl = cleanSearch
          ? `${window.location.pathname}?${cleanSearch}`
          : window.location.pathname;
        window.history.replaceState(null, "", nextUrl);
      }
      setTargetEmail(activePending.email);
      setVerifyInitialMethod(activePending.initialMethod);
      setVerifyEmailAlreadySent(activePending.initialMethod === "email_otp");
      setStep("verify");
    }
  }, [hasPendingTotpChallenge, pendingVerification]);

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
    if (returnTo && returnTo !== "/") {
      formData.append("returnTo", returnTo);
    }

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

    if (res.status === "authenticated") {
      await finishAuthenticatedRedirect();
      return;
    }

    setTargetEmail(res.email || identifier);
    if (res.status === "totp_required") {
      setVerifyInitialMethod("totp");
      setVerifyEmailAlreadySent(false);
      setStep("verify");
      return;
    }

    if (res.status === "passkey_required") {
      setVerifyInitialMethod("passkey");
      setVerifyEmailAlreadySent(false);
      setStep("verify");
      return;
    }

    setVerifyInitialMethod("email_otp");
    setVerifyEmailAlreadySent(true);
    setStep("verify");
    toast.success("Code de sécurité envoyé par e-mail !");
  };

  if (step === "verify") {
    return (
      <VerificationMethodsPanel
        email={targetEmail}
        initialEmailAlreadySent={verifyEmailAlreadySent}
        initialMethod={verifyInitialMethod}
        onAuthenticated={finishAuthenticatedRedirect}
        onBackToCredentials={() => setStep("credentials")}
        returnTo={returnTo}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Connexion à mAI Web
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Accédez à votre espace d&apos;intelligence artificielle et vos
          modèles.
        </p>
      </div>

      <form className="flex flex-col gap-4" onSubmit={handleCredentialsSubmit}>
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
              onCheckedChange={(checked) => setAcceptedTerms(checked === true)}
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
    </div>
  );
}
