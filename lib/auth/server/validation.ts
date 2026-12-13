// Un pseudonyme purement numérique se confond avec un ID dans les colonnes
// polymorphes : au moins une lettre ou un underscore est exigé.
export const PROFILE_USERNAME_PATTERN = /^(?=.*[a-z_])[a-z0-9_]{2,30}$/;
export const PROFILE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// `phone` sert d'identifiant de connexion : il est normalisé (espaces, points,
// parenthèses, tirets retirés) puis validé, sinon deux écritures du même numéro
// créent deux identités distinctes et le login ne retrouve plus le compte.
export const PROFILE_PHONE_PATTERN = /^\+?\d{6,15}$/;
export const PROFILE_AUTO_LOGOUT_MAX_MINUTES = 10_080; // 7 jours
export const LEADING_AT_PATTERN = /^@/;
export const NEW_EMAIL_ACTION = "verify_new_email";

export function normalizePhone(input: string): string {
  return input.replace(/[\s().-]/g, "").trim();
}
