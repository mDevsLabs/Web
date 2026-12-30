import { z } from "zod";

/**
 * Schémas Zod de validation des entrées API pour les clés d'accès (Passkeys)
 * et la vérification multi-méthodes.
 */

const ALLOWED_TRANSPORTS = [
  "ble",
  "hybrid",
  "internal",
  "nfc",
  "smart-card",
  "usb",
] as const;

const base64UrlField = z
  .string()
  .trim()
  .min(1, "Champ cryptographique manquant.")
  .max(16_384, "Champ cryptographique trop volumineux.")
  .regex(/^[A-Za-z0-9_-]+={0,2}$/, "Format base64url invalide.");

export const passkeyNameSchema = z
  .string()
  .trim()
  .min(1, "Veuillez donner un nom à votre clé d'accès.")
  .max(80, "Le nom de la clé d'accès ne doit pas dépasser 80 caractères.");

export const passkeyToggleSchema = z
  .object({
    enabled: z.boolean(),
    password: z
      .string()
      .min(1, "Votre mot de passe actuel est requis.")
      .max(200),
  })
  .strict();

export const passkeyRegisterOptionsSchema = z
  .object({
    name: passkeyNameSchema,
    password: z
      .string()
      .min(1, "Votre mot de passe actuel est requis.")
      .max(200),
  })
  .strict();

export const passkeyRegisterVerifySchema = z
  .object({
    challengeId: base64UrlField,
    credential: z
      .object({
        id: base64UrlField,
        rawId: base64UrlField.optional(),
        response: z
          .object({
            attestationObject: base64UrlField,
            clientDataJSON: base64UrlField,
            transports: z.array(z.enum(ALLOWED_TRANSPORTS)).max(8).optional(),
          })
          .strict(),
        type: z.literal("public-key"),
      })
      .strict(),
  })
  .strict();

export const passkeyAuthenticateVerifySchema = z
  .object({
    challengeId: base64UrlField,
    credential: z
      .object({
        id: base64UrlField,
        rawId: base64UrlField.optional(),
        response: z
          .object({
            authenticatorData: base64UrlField,
            clientDataJSON: base64UrlField,
            signature: base64UrlField,
            userHandle: z.string().max(1024).nullable().optional(),
          })
          .strict(),
        type: z.literal("public-key"),
      })
      .strict(),
  })
  .strict();

export const passkeyRenameSchema = z
  .object({
    name: passkeyNameSchema,
  })
  .strict();

export const passkeyDeleteSchema = z
  .object({
    password: z
      .string()
      .min(1, "Votre mot de passe actuel est requis.")
      .max(200),
  })
  .strict();

export const passkeyUuidSchema = z
  .string()
  .uuid("Identifiant de clé invalide.");
