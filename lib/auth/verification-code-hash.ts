import "server-only";

import { createHmac } from "node:crypto";

/**
 * Empreinte des codes de vérification OTP.
 *
 * Pourquoi : `verification_codes.code` contenait le code EN CLAIR. Un dump de
 * la base (ou une lecture SQL élargie) exposait tous les codes actifs, donc
 * permettait de prendre n'importe quel compte dont un OTP était en attente.
 *
 * La clé est dédiée (`OTP_HMAC_SECRET`) ; à défaut, `MAI_JWT_SECRET` sert de
 * repli pour ne pas casser un déploiement existant. Aucune clé ⇒ erreur
 * explicite : ce n'est pas un mode dégradé.
 *
 * L'OTP n'est jamais journalisé ni renvoyé par ce module.
 */
const OTP_HMAC_SECRET_ENV = "OTP_HMAC_SECRET";

function readSecret(): string {
  const dedicated = process.env.OTP_HMAC_SECRET?.trim();
  const shared = process.env.MAI_JWT_SECRET?.trim();
  const secret = dedicated || shared;
  if (!secret) {
    throw new Error(
      `[auth] ${OTP_HMAC_SECRET_ENV} (ou MAI_JWT_SECRET) est requis pour stocker les codes de vérification.`
    );
  }
  return secret;
}

/**
 * Empreinte déterministe : le code n'est comparé qu'à travers elle, et la
 * portée (email + action) empêche de réutiliser l'empreinte d'un autre flux.
 */
export function hashVerificationCode(
  email: string,
  action: string,
  code: string
): string {
  return createHmac("sha256", readSecret())
    .update(`${email.trim().toLowerCase()}:${action}:${String(code).trim()}`)
    .digest("hex");
}
