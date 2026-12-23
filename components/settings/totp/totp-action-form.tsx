"use client";

import { Loader2Icon } from "@mdevs/icons";
import { PasswordInput } from "@/components/ui/password-input";
import { BACKUP_CODE_MAX_INPUT_LENGTH } from "@/lib/auth/totp/recovery-codes";

export type TotpActionMode = "disable" | "regenerate" | "replace";

type TotpActionFormProps = {
  busy: boolean;
  mode: TotpActionMode;
  onCancel: () => void;
  onProofCodeChange: (value: string) => void;
  onProofPasswordChange: (value: string) => void;
  onSubmit: (event: React.FormEvent) => void;
  proofCode: string;
  proofPassword: string;
};

/**
 * Formulaire de confirmation des actions sensibles TOTP :
 * - `regenerate` : mot de passe actuel OBLIGATOIRE ;
 * - `replace` / `disable` : code TOTP (ou récupération) OU mot de passe actuel.
 */
export function TotpActionForm({
  busy,
  mode,
  onCancel,
  onProofCodeChange,
  onProofPasswordChange,
  onSubmit,
  proofCode,
  proofPassword,
}: TotpActionFormProps) {
  const isRegenerate = mode === "regenerate";
  const isDisable = mode === "disable";

  const heading = isRegenerate
    ? "Confirmez la régénération des 10 codes de récupération avec votre mot de passe actuel (les anciens codes seront immédiatement invalidés) :"
    : isDisable
      ? "Confirmez la désactivation avec un code 2FA ou votre mot de passe actuel :"
      : "Confirmez le remplacement de votre application avec un code 2FA ou votre mot de passe actuel :";

  const submitLabel = isRegenerate
    ? "Régénérer les 10 codes"
    : isDisable
      ? "Confirmer la désactivation"
      : "Configurer une nouvelle application";

  return (
    <form className="surface-muted flex flex-col gap-3" onSubmit={onSubmit}>
      <p className="text-xs font-medium text-foreground leading-relaxed">
        {heading}
      </p>

      {isRegenerate ? (
        <PasswordInput
          aria-label="Mot de passe actuel"
          autoComplete="current-password"
          className="field-input w-full text-xs"
          native
          onChange={(e) => onProofPasswordChange(e.target.value)}
          placeholder="Mot de passe actuel (obligatoire)"
          required
          value={proofPassword}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            aria-label="Code TOTP ou code de récupération"
            autoComplete="one-time-code"
            className="field-input font-mono text-xs"
            maxLength={BACKUP_CODE_MAX_INPUT_LENGTH}
            onChange={(e) => onProofCodeChange(e.target.value)}
            placeholder="Code TOTP ou de récupération"
            type="text"
            value={proofCode}
          />
          <PasswordInput
            aria-label="Mot de passe actuel"
            autoComplete="current-password"
            className="field-input w-full text-xs"
            native
            onChange={(e) => onProofPasswordChange(e.target.value)}
            placeholder="Ou mot de passe actuel"
            value={proofPassword}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-50 ${
            isDisable
              ? "bg-destructive text-destructive-foreground"
              : "bg-foreground text-background"
          }`}
          disabled={busy}
          type="submit"
        >
          {busy && <Loader2Icon className="size-3.5 animate-spin" />}
          {submitLabel}
        </button>
        <button
          className="rounded-xl px-3 py-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
          disabled={busy}
          onClick={onCancel}
          type="button"
        >
          Annuler
        </button>
      </div>
    </form>
  );
}
