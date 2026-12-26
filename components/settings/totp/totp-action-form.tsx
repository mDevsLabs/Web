"use client";

import { Loader2Icon } from "@mdevs/icons";
import { useState } from "react";
import { PasswordInput } from "@/components/ui/password-input";
import {
  preventInvalidRecoveryKeyDown,
  preventNonDigitKeyDown,
  RECOVERY_CODE_INPUT_MAX_LENGTH,
  SIX_DIGIT_CODE_LENGTH,
  sanitizeRecoveryCodeInput,
  sanitizeSixDigitCode,
} from "@/lib/auth/code-input";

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
 * - `replace` / `disable` : code TOTP (6 chiffres par défaut, ou bascule code
 *   de récupération filtré) OU mot de passe actuel.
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
  const [codeKind, setCodeKind] = useState<"totp" | "recovery">("totp");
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
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {codeKind === "totp" ? (
              <input
                aria-label="Code TOTP à 6 chiffres"
                autoComplete="one-time-code"
                className="field-input font-mono text-xs tracking-[0.2em]"
                inputMode="numeric"
                maxLength={SIX_DIGIT_CODE_LENGTH}
                onChange={(e) =>
                  onProofCodeChange(sanitizeSixDigitCode(e.target.value))
                }
                onKeyDown={preventNonDigitKeyDown}
                pattern="[0-9]{6}"
                placeholder="Code TOTP (6 chiffres)"
                type="text"
                value={proofCode}
              />
            ) : (
              <input
                aria-label="Code de récupération"
                autoComplete="off"
                className="field-input font-mono text-xs uppercase"
                maxLength={RECOVERY_CODE_INPUT_MAX_LENGTH}
                onChange={(e) =>
                  onProofCodeChange(sanitizeRecoveryCodeInput(e.target.value))
                }
                onKeyDown={preventInvalidRecoveryKeyDown}
                placeholder="Code de récupération"
                spellCheck={false}
                type="text"
                value={proofCode}
              />
            )}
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
          <div>
            <button
              className="text-[11px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline cursor-pointer"
              onClick={() => {
                onProofCodeChange("");
                setCodeKind((current) =>
                  current === "totp" ? "recovery" : "totp"
                );
              }}
              type="button"
            >
              {codeKind === "totp"
                ? "Utiliser un code de récupération"
                : "Utiliser un code TOTP à 6 chiffres"}
            </button>
          </div>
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
