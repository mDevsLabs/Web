"use client";

import {
  CheckIcon,
  CopyIcon,
  Loader2Icon,
  ShieldCheckIcon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import {
  preventNonDigitKeyDown,
  SIX_DIGIT_CODE_LENGTH,
  sanitizeSixDigitCode,
} from "@/lib/auth/code-input";

type TotpEnrollPanelProps = {
  busy: boolean;
  confirmCode: string;
  onCancel: () => void;
  onConfirm: (event: React.FormEvent) => void;
  onConfirmCodeChange: (value: string) => void;
  qrDataUrl: string;
  secret: string;
};

function groupSecret(secret: string): string {
  const clean = secret.trim().toUpperCase().replace(/\s+/g, "");
  return clean.match(/.{1,4}/g)?.join(" ") ?? clean;
}

/**
 * Étape de scan du QR code (noir sur blanc garanti pour la lecture caméra en
 * thème sombre) et de saisie manuelle compatible Microsoft Authenticator,
 * Google Authenticator et Mots de passe d'Apple.
 */
export function TotpEnrollPanel({
  busy,
  confirmCode,
  onCancel,
  onConfirm,
  onConfirmCodeChange,
  qrDataUrl,
  secret,
}: TotpEnrollPanelProps) {
  const [copiedSecret, setCopiedSecret] = useState(false);

  const handleCopySecret = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
      toast.success("Clé secrète copiée.");
    } catch {
      toast.error("Impossible de copier dans le presse-papiers.");
    }
  };

  return (
    <div className="surface-muted flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row items-start gap-4">
        <div className="rounded-xl border border-border bg-white p-2 shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt="QR code d'activation TOTP"
            className="size-40 block"
            height={160}
            src={qrDataUrl}
            width={160}
          />
        </div>
        <div className="flex flex-col gap-2 text-xs min-w-0 flex-1">
          <p className="font-medium text-foreground">
            1. Scannez ce QR code avec votre application d&apos;authentification
          </p>
          <p className="text-muted-foreground leading-relaxed">
            Compatible avec Microsoft Authenticator, Google Authenticator, Mots
            de passe d&apos;Apple, 1Password, Bitwarden et Proton Pass.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <code className="flex-1 min-w-0 rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground break-all select-all">
              {groupSecret(secret)}
            </code>
            <button
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs hover:bg-muted cursor-pointer shrink-0"
              onClick={handleCopySecret}
              type="button"
            >
              {copiedSecret ? (
                <CheckIcon className="size-3.5 text-success" />
              ) : (
                <CopyIcon className="size-3.5" />
              )}
              Copier la clé
            </button>
          </div>
          <p className="text-muted-foreground pt-1">
            2. Saisissez le code à 6 chiffres généré pour finaliser
            l&apos;activation.
          </p>
        </div>
      </div>

      <form
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
        onSubmit={onConfirm}
      >
        <input
          aria-label="Code de confirmation TOTP à 6 chiffres"
          autoComplete="one-time-code"
          className="field-input flex-1 font-mono tracking-[0.2em] text-center"
          inputMode="numeric"
          maxLength={SIX_DIGIT_CODE_LENGTH}
          onChange={(e) =>
            onConfirmCodeChange(sanitizeSixDigitCode(e.target.value))
          }
          onKeyDown={preventNonDigitKeyDown}
          pattern="[0-9]{6}"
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
        <button
          className="rounded-xl px-3 py-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
          disabled={busy}
          onClick={onCancel}
          type="button"
        >
          Annuler
        </button>
      </form>
    </div>
  );
}
