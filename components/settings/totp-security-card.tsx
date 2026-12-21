"use client";

import {
  AlertTriangleIcon,
  CheckIcon,
  CopyIcon,
  KeyRoundIcon,
  Loader2Icon,
  RefreshCwIcon,
  ShieldCheckIcon,
  Trash2Icon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";

type TotpStatusResponse = {
  backupCodesRemaining: number;
  enrolled: boolean;
  vaultConfigured: boolean;
  verified: boolean;
  verifiedAt: string | null;
};

type EnrollResponse = {
  backupCodes: string[];
  otpauthUrl: string;
  qrDataUrl: string;
  secret: string;
};

const fetcher = async (url: string): Promise<TotpStatusResponse> => {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) {
    throw new Error("Impossible de charger l'état 2FA.");
  }
  return res.json();
};

/**
 * Carte de gestion 2FA TOTP (enrôlement, confirmation, affichage unique des
 * codes de secours, régénération et désactivation) dans Paramètres > Profil.
 *
 * Cohérence transverse : les changements de mot de passe et d'e-mail conservent
 * leur double garde existante (`requireSensitiveUser` + mot de passe courant +
 * OTP e-mail sur la nouvelle adresse) ; l'activation TOTP protège l'ouverture
 * de session et les opérations TOTP (désactivation, régénération des secours).
 */
export function TotpSecurityCard() {
  const { data, error, isLoading, mutate } = useSWR<TotpStatusResponse>(
    "/api/auth/totp/status",
    fetcher,
    { revalidateOnFocus: false }
  );

  const [enrollment, setEnrollment] = useState<EnrollResponse | null>(null);
  const [oneTimeBackupCodes, setOneTimeBackupCodes] = useState<string[] | null>(
    null
  );
  const [confirmCode, setConfirmCode] = useState("");
  const [actionMode, setActionMode] = useState<null | "disable" | "regenerate">(
    null
  );
  const [proofCode, setProofCode] = useState("");
  const [proofPassword, setProofPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const handleStartEnroll = async () => {
    setBusy(true);
    setOneTimeBackupCodes(null);
    try {
      const res = await fetch("/api/auth/totp/enroll", {
        credentials: "same-origin",
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.message || "Impossible de démarrer l'activation 2FA.");
        return;
      }
      setEnrollment(json as EnrollResponse);
      setOneTimeBackupCodes((json as EnrollResponse).backupCodes);
      setConfirmCode("");
      await mutate();
    } catch {
      toast.error("Erreur réseau lors de l'enrôlement 2FA.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedCode = confirmCode.replace(/\D/g, "").slice(0, 6);
    if (cleanedCode.length !== 6) {
      toast.error("Saisissez les 6 chiffres du code de votre application.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/totp/verify", {
        body: JSON.stringify({ code: cleanedCode }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.message || "Code invalide.");
        return;
      }
      toast.success("Double authentification TOTP activée.");
      setEnrollment(null);
      setConfirmCode("");
      await mutate();
    } catch {
      toast.error("Erreur réseau lors de la vérification.");
    } finally {
      setBusy(false);
    }
  };

  const handleProofSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionMode) {
      return;
    }
    const payload: { code?: string; password?: string } = {};
    if (proofCode.trim()) {
      payload.code = proofCode.trim();
    }
    if (proofPassword) {
      payload.password = proofPassword;
    }
    if (!payload.code && !payload.password) {
      toast.error("Saisissez un code TOTP ou votre mot de passe actuel.");
      return;
    }

    const endpoint =
      actionMode === "disable"
        ? "/api/auth/totp/disable"
        : "/api/auth/totp/backup-codes/regenerate";

    setBusy(true);
    try {
      const res = await fetch(endpoint, {
        body: JSON.stringify(payload),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.message || "Opération refusée.");
        return;
      }
      if (actionMode === "disable") {
        toast.success("Double authentification TOTP désactivée.");
        setOneTimeBackupCodes(null);
        setEnrollment(null);
      } else {
        toast.success("Nouveaux codes de secours générés.");
        setOneTimeBackupCodes(json.backupCodes as string[]);
      }
      setActionMode(null);
      setProofCode("");
      setProofPassword("");
      await mutate();
    } catch {
      toast.error("Erreur réseau.");
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (value: string, kind: "codes" | "secret") => {
    try {
      await navigator.clipboard.writeText(value);
      if (kind === "secret") {
        setCopiedSecret(true);
        setTimeout(() => setCopiedSecret(false), 2000);
      } else {
        setCopiedCodes(true);
        setTimeout(() => setCopiedCodes(false), 2000);
      }
      toast.success("Copié dans le presse-papiers.");
    } catch {
      toast.error("Impossible de copier dans le presse-papiers.");
    }
  };

  return (
    <section
      aria-labelledby="totp-security-heading"
      className="surface-card flex flex-col gap-4"
      id="profile-totp"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheckIcon className="size-4 text-foreground" />
          <h3
            className="text-sm font-semibold text-foreground"
            id="totp-security-heading"
          >
            Double authentification (TOTP)
          </h3>
        </div>
        {data?.verified ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-0.5 text-xs font-medium text-success">
            <CheckIcon className="size-3.5" />
            Activée
          </span>
        ) : data?.enrolled ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-warning/10 px-2.5 py-0.5 text-xs font-medium text-warning">
            En attente de confirmation
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
            Désactivée
          </span>
        )}
      </div>

      <p className="text-xs text-muted-foreground leading-relaxed">
        Protégez votre compte avec une application d&apos;authentification
        (Authenticator, 1Password, Bitwarden, Proton Pass). Un code à 6 chiffres
        sera demandé à chaque connexion.
      </p>

      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          Chargement de l&apos;état 2FA...
        </div>
      ) : error ? (
        <div className="surface-muted text-xs text-destructive">
          Impossible de vérifier l&apos;état de la double authentification.
        </div>
      ) : data && !data.vaultConfigured ? (
        <div className="surface-muted flex items-start gap-2.5 border border-warning/30 bg-warning/10 text-xs text-foreground">
          <AlertTriangleIcon className="size-4 shrink-0 text-warning mt-0.5" />
          <div>
            <p className="font-medium">
              La protection de sécurité n&apos;est pas encore activée sur ce
              service.
            </p>
            <p className="text-muted-foreground mt-0.5">
              L&apos;activation de la double authentification est momentanément
              indisponible. Réessayez un peu plus tard.
            </p>
          </div>
        </div>
      ) : null}

      {/* Affichage unique des codes de secours */}
      {oneTimeBackupCodes && oneTimeBackupCodes.length > 0 && (
        <div className="surface-muted flex flex-col gap-3 border border-warning/30 bg-warning/10">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangleIcon className="size-4 shrink-0 text-warning mt-0.5" />
              <div className="text-xs">
                <p className="font-semibold text-foreground">
                  Enregistrez vos codes de secours maintenant
                </p>
                <p className="text-muted-foreground mt-0.5">
                  Ces codes ne seront plus affichés après fermeture. Chaque code
                  est à usage unique si vous perdez votre téléphone.
                </p>
              </div>
            </div>
            <button
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer shrink-0"
              onClick={() => copyText(oneTimeBackupCodes.join("\n"), "codes")}
              type="button"
            >
              {copiedCodes ? (
                <CheckIcon className="size-3.5 text-success" />
              ) : (
                <CopyIcon className="size-3.5" />
              )}
              Copier
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {oneTimeBackupCodes.map((code) => (
              <code
                className="rounded-lg border border-border/60 bg-background px-2.5 py-1.5 text-center font-mono text-xs text-foreground"
                key={code}
              >
                {code}
              </code>
            ))}
          </div>
        </div>
      )}

      {/* Parcours d'enrôlement en cours */}
      {enrollment && (
        <div className="surface-muted flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row items-start gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              alt="QR code d'activation TOTP"
              className="size-40 rounded-xl border border-border bg-background p-2 shrink-0"
              height={160}
              src={enrollment.qrDataUrl}
              width={160}
            />
            <div className="flex flex-col gap-2 text-xs min-w-0 flex-1">
              <p className="font-medium text-foreground">
                1. Scannez ce QR code ou saisissez la clé manuellement
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground">
                  {enrollment.secret}
                </code>
                <button
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs hover:bg-muted cursor-pointer"
                  onClick={() => copyText(enrollment.secret, "secret")}
                  type="button"
                >
                  {copiedSecret ? (
                    <CheckIcon className="size-3.5 text-success" />
                  ) : (
                    <CopyIcon className="size-3.5" />
                  )}
                  Clé
                </button>
              </div>
              <p className="text-muted-foreground">
                2. Saisissez le code à 6 chiffres affiché dans votre application
                pour finaliser l&apos;activation.
              </p>
            </div>
          </div>

          <form
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
            onSubmit={handleConfirmEnroll}
          >
            <input
              aria-label="Code de confirmation TOTP à 6 chiffres"
              autoComplete="one-time-code"
              className="field-input flex-1 font-mono tracking-[0.2em] text-center"
              inputMode="numeric"
              maxLength={6}
              onChange={(e) =>
                setConfirmCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              pattern="[0-9]*"
              placeholder="123456"
              required
              type="text"
              value={confirmCode}
            />
            <button
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-foreground text-background px-4 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
              disabled={busy}
              type="submit"
            >
              {busy ? (
                <Loader2Icon className="size-3.5 animate-spin" />
              ) : (
                <ShieldCheckIcon className="size-3.5" />
              )}
              Confirmer l&apos;activation
            </button>
          </form>
        </div>
      )}

      {/* Actions selon l'état */}
      {data?.vaultConfigured && !data.verified && !enrollment && (
        <div>
          <button
            className="inline-flex items-center gap-2 rounded-xl bg-foreground text-background px-4 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
            disabled={busy}
            onClick={handleStartEnroll}
            type="button"
          >
            {busy ? (
              <Loader2Icon className="size-3.5 animate-spin" />
            ) : (
              <KeyRoundIcon className="size-3.5" />
            )}
            Activer la double authentification
          </button>
        </div>
      )}

      {data?.verified && (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">
            Codes de secours restants :{" "}
            <strong className="text-foreground">
              {data.backupCodesRemaining}
            </strong>
          </p>

          <div className="flex flex-wrap gap-2">
            <button
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
              disabled={busy}
              onClick={() => {
                setActionMode(
                  actionMode === "regenerate" ? null : "regenerate"
                );
                setProofCode("");
                setProofPassword("");
              }}
              type="button"
            >
              <RefreshCwIcon className="size-3.5" />
              Régénérer les codes de secours
            </button>

            <button
              className="inline-flex items-center gap-1.5 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2 text-xs font-medium text-destructive hover:bg-destructive/15 cursor-pointer"
              disabled={busy}
              onClick={() => {
                setActionMode(actionMode === "disable" ? null : "disable");
                setProofCode("");
                setProofPassword("");
              }}
              type="button"
            >
              <Trash2Icon className="size-3.5" />
              Désactiver la 2FA
            </button>
          </div>

          {actionMode && (
            <form
              className="surface-muted flex flex-col gap-3"
              onSubmit={handleProofSubmit}
            >
              <p className="text-xs font-medium text-foreground">
                {actionMode === "disable"
                  ? "Confirmez la désactivation avec un code 2FA ou votre mot de passe actuel :"
                  : "Confirmez la régénération des codes de secours avec un code TOTP ou votre mot de passe actuel :"}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  aria-label="Code TOTP ou code de secours"
                  autoComplete="one-time-code"
                  className="field-input font-mono text-xs"
                  onChange={(e) => setProofCode(e.target.value)}
                  placeholder="Code TOTP (ex. 123456)"
                  type="text"
                  value={proofCode}
                />
                <input
                  aria-label="Mot de passe actuel"
                  autoComplete="current-password"
                  className="field-input text-xs"
                  onChange={(e) => setProofPassword(e.target.value)}
                  placeholder="Ou mot de passe actuel"
                  type="password"
                  value={proofPassword}
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-50 ${
                    actionMode === "disable"
                      ? "bg-destructive text-destructive-foreground"
                      : "bg-foreground text-background"
                  }`}
                  disabled={busy}
                  type="submit"
                >
                  {busy && <Loader2Icon className="size-3.5 animate-spin" />}
                  {actionMode === "disable"
                    ? "Confirmer la désactivation"
                    : "Générer de nouveaux codes"}
                </button>
                <button
                  className="rounded-xl px-3 py-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                  onClick={() => setActionMode(null)}
                  type="button"
                >
                  Annuler
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
