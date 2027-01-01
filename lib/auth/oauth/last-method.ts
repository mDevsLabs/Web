import { type AuthLoginMethod, isAuthOAuthProviderId } from "./providers";

/**
 * Cookie non-PII mémorisant uniquement la dernière méthode de connexion
 * réussie (`email` ou l'identifiant d'un des 5 fournisseurs OAuth), afin
 * d'afficher le badge « Utilisé récemment » sur /login et /register.
 */
export const LAST_LOGIN_METHOD_COOKIE = "mai_last_login_method";

/** Durée de conservation : 180 jours. */
export const LAST_LOGIN_METHOD_MAX_AGE_S = 60 * 60 * 24 * 180;

export function parseLastLoginMethod(
  raw: string | null | undefined
): AuthLoginMethod | null {
  if (!raw) {
    return null;
  }
  const value = raw.trim().toLowerCase();
  if (value === "email") {
    return "email";
  }
  return isAuthOAuthProviderId(value) ? value : null;
}
