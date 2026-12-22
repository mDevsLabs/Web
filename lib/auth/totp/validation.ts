import { z } from "zod";
import { BACKUP_CODE_MAX_INPUT_LENGTH } from "./recovery-codes";

/**
 * Schémas Zod partagés entre les routes API TOTP afin d'aligner la longueur
 * maximale des codes de récupération (40 caractères + séparateurs) et la
 * politique de confirmation de chaque opération sensible.
 */

export const totpVerifyCodeSchema = z
  .object({
    code: z.string().trim().min(6).max(16),
  })
  .strict();

export const totpChallengeCodeSchema = z
  .object({
    code: z.string().trim().min(6).max(BACKUP_CODE_MAX_INPUT_LENGTH),
  })
  .strict();

export const totpEnrollSchema = z
  .object({
    code: z.string().trim().min(6).max(BACKUP_CODE_MAX_INPUT_LENGTH).optional(),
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
    code: z.string().trim().min(6).max(BACKUP_CODE_MAX_INPUT_LENGTH).optional(),
    password: z.string().min(1).max(200).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.code || data.password), {
    message:
      "Un code TOTP valide ou votre mot de passe actuel est requis pour désactiver la 2FA.",
  });
