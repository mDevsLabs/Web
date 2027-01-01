"use client";

import {
  AlertTriangleIcon,
  CheckIcon,
  KeyRoundIcon,
  Loader2Icon,
  RefreshCwIcon,
  ShieldCheckIcon,
  Trash2Icon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { RecoveryCodesPanel } from "@/components/settings/totp/recovery-codes-panel";
import {
  TotpActionForm,
  type TotpActionMode,
} from "@/components/settings/totp/totp-action-form";
import { TotpEnrollPanel } from "@/components/settings/totp/totp-enroll-panel";

type TotpStatusResponse = {
  backupCodesRemaining: number;
  enrolled: boolean;
  recoveryCodesTotal?: number;
  secretReadable?: boolean;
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
 * Carte de gestion 2FA TOTP dans Paramètres > Mon Profil :
 * enrôlement / remplacement, confirmation, téléchargement unique des 10 codes
 * de récupération de 40 caractères, régénération par mot de passe et
 * désactivation.
 */
export function TotpSecurityCard({ accountLabel }: { accountLabel?: string }) {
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
  const [actionMode, setActionMode] = useState<TotpActionMode | null>(null);
  const [proofCode, setProofCode] = useState("");
  const [proofPassword, setProofPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const resetAction = () => {
    setActionMode(null);
    setProofCode("");
    setProofPassword("");
  };

  const startEnrollRequest = async (proof?: {
    code?: string;
    password?: string;
  }) => {
    setBusy(true);
    try {
      const res = await fetch("/api/auth/totp/enroll", {
        body: proof ? JSON.stringify(proof) : undefined,
        credentials: "same-origin",
        headers: proof ? { "Content-Type": "application/json" } : undefined,
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.message || "Impossible de démarrer l'activation 2FA.");
        return;
      }
      const nextEnrollment = json as EnrollResponse;
      setEnrollment(nextEnrollment);
      setOneTimeBackupCodes(nextEnrollment.backupCodes);
      setConfirmCode("");
      resetAction();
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
      // On conserve `oneTimeBackupCodes` affiché jusqu'à fermeture explicite
      // afin que l'utilisateur puisse les télécharger après confirmation.
      setEnrollment(null);
      setConfirmCode("");
      await mutate();
    } catch {
      toast.error("Erreur réseau lors de la vérification.");
    } finally {
      setBusy(false);
    }
  };

  const handleActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionMode) {
      return;
    }

    if (actionMode === "replace") {
      const payload: { code?: string; password?: string } = {};
      if (proofCode.trim()) {
        payload.code = proofCode.trim();
      }
      if (proofPassword) {
        payload.password = proofPassword;
      }
      if (!payload.code && !payload.password) {
        toast.error("Saisissez un code 2FA ou votre mot de passe actuel.");
        return;
      }
      await startEnrollRequest(payload);
      return;
    }

    if (actionMode === "regenerate") {
      if (!proofPassword) {
        toast.error("Saisissez votre mot de passe actuel.");
        return;
      }
    } else if (!proofCode.trim() && !proofPassword) {
      toast.error("Saisissez un code 2FA ou votre mot de passe actuel.");
      return;
    }

    const endpoint =
      actionMode === "disable"
        ? "/api/auth/totp/disable"
        : "/api/auth/totp/backup-codes/regenerate";
    const payload =
      actionMode === "regenerate"
        ? { password: proofPassword }
        : {
            ...(proofCode.trim() ? { code: proofCode.trim() } : {}),
            ...(proofPassword ? { password: proofPassword } : {}),
          };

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
        toast.success("10 nouveaux codes de récupération générés.");
        setOneTimeBackupCodes(json.backupCodes as string[]);
      }
      resetAction();
      await mutate();
    } catch {
      toast.error("Erreur réseau.");
    } finally {
      setBusy(false);
    }
  };

  const toggleAction = (nextMode: TotpActionMode) => {
    setActionMode(actionMode === nextMode ? null : nextMode);
    setProofCode("");
    setProofPassword("");
  };

  const recoveryTotal = data?.recoveryCodesTotal ?? 10;

  return (
    <section
      aria-labelledby="totp-security-heading"
      className="surface-card flex flex-col gap-4 scroll-mt-6"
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
        (Microsoft Authenticator, Google Authenticator, Mots de passe
        d&apos;Apple, 1Password, Bitwarden, Proton Pass). Lorsqu&apos;elle est
        activée, un code à 6 chiffres remplace le code par e-mail à chaque
        connexion.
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

      {oneTimeBackupCodes && oneTimeBackupCodes.length > 0 && (
        <RecoveryCodesPanel
          accountLabel={accountLabel}
          codes={oneTimeBackupCodes}
          onClose={enrollment ? undefined : () => setOneTimeBackupCodes(null)}
        />
      )}

      {enrollment && (
        <TotpEnrollPanel
          busy={busy}
          confirmCode={confirmCode}
          onCancel={() => {
            setEnrollment(null);
            setConfirmCode("");
          }}
          onConfirm={handleConfirmEnroll}
          onConfirmCodeChange={setConfirmCode}
          qrDataUrl={enrollment.qrDataUrl}
          secret={enrollment.secret}
        />
      )}

      {data?.vaultConfigured && !data.verified && !enrollment && (
        <div>
          <button
            className="inline-flex items-center gap-2 rounded-xl bg-foreground text-background px-4 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
            disabled={busy}
            onClick={() => startEnrollRequest()}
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
          {data.secretReadable === false && (
            <div className="surface-muted flex items-start gap-2.5 border border-warning/30 bg-warning/10 text-xs text-foreground">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
              <div>
                <p className="font-medium">
                  Votre clé TOTP enregistrée doit être ré-initialisée.
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  La clé chiffrée de votre application d&apos;authentification
                  n&apos;est plus lisible sur cette instance. Cliquez sur «
                  Remplacer l&apos;application » et confirmez avec votre mot de
                  passe actuel pour restaurer les codes à 6 chiffres.
                </p>
              </div>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            Codes de récupération restants :{" "}
            <strong className="text-foreground">
              {data.backupCodesRemaining} / {recoveryTotal}
            </strong>
          </p>

          <div className="flex flex-wrap gap-2">
            <button
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
              disabled={busy}
              onClick={() => toggleAction("regenerate")}
              type="button"
            >
              <RefreshCwIcon className="size-3.5" />
              Régénérer les codes de récupération
            </button>

            <button
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
              disabled={busy}
              onClick={() => toggleAction("replace")}
              type="button"
            >
              <KeyRoundIcon className="size-3.5" />
              Remplacer l&apos;application
            </button>

            <button
              className="inline-flex items-center gap-1.5 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2 text-xs font-medium text-destructive hover:bg-destructive/15 cursor-pointer"
              disabled={busy}
              onClick={() => toggleAction("disable")}
              type="button"
            >
              <Trash2Icon className="size-3.5" />
              Désactiver la 2FA
            </button>
          </div>

          {actionMode && (
            <TotpActionForm
              busy={busy}
              mode={actionMode}
              onCancel={resetAction}
              onProofCodeChange={setProofCode}
              onProofPasswordChange={setProofPassword}
              onSubmit={handleActionSubmit}
              proofCode={proofCode}
              proofPassword={proofPassword}
            />
          )}
        </div>
      )}
    </section>
  );
}
