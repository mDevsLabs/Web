import { z } from "zod";
import { SIX_DIGIT_CODE_REGEX } from "@/lib/auth/code-input";
import { BACKUP_CODE_MAX_INPUT_LENGTH } from "./recovery-codes";

/**
 * Schémas Zod partagés entre les routes API TOTP afin d'aligner la longueur
 * maximale des codes de récupération (40 caractères + séparateurs) et la
 * politique de confirmation de chaque opération sensible.
 */

const RECOVERY_ALLOWED_CHARS_RE = /^[A-Za-z0-9-\s]+$/;

function isValidTotpOrRecoveryCode(value: string): boolean {
  const trimmed = value.trim();
  if (SIX_DIGIT_CODE_REGEX.test(trimmed)) {
    return true;
  }
  if (!RECOVERY_ALLOWED_CHARS_RE.test(trimmed)) {
    return false;
  }
  const compact = trimmed.replace(/[-\s]+/g, "");
  return compact.length >= 8 && !/^\d+$/.test(compact);
}

const totpOrRecoveryCodeSchema = z
  .string()
  .trim()
  .min(6, "Le code doit contenir au moins 6 caractères.")
  .max(BACKUP_CODE_MAX_INPUT_LENGTH)
  .refine(
    isValidTotpOrRecoveryCode,
    "Saisissez un code TOTP à 6 chiffres ou un code de récupération valide."
  );

export const totpVerifyCodeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(
        SIX_DIGIT_CODE_REGEX,
        "Le code TOTP doit contenir exactement 6 chiffres."
      ),
  })
  .strict();

export const totpChallengeCodeSchema = z
  .object({
    code: totpOrRecoveryCodeSchema,
  })
  .strict();

export const totpEnrollSchema = z
  .object({
    code: totpOrRecoveryCodeSchema.optional(),
    password: z.string().min(1).max(200).optional(),
  })
  .strict();

export const totpRegenerateSchema = z
  .object({
    password: z
      .string({
        error:
          "Votre mot de passe actuel est obligatoire pour régénérer les codes de récupération.",
      })
      .min(1, "Votre mot de passe actuel est obligatoire.")
      .max(200),
  })
  .strict();

export const totpDisableSchema = z
  .object({
    code: totpOrRecoveryCodeSchema.optional(),
    password: z.string().min(1).max(200).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.code || data.password), {
    message:
      "Un code TOTP valide ou votre mot de passe actuel est requis pour désactiver la 2FA.",
  });
