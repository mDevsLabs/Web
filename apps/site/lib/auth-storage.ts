/**
 * Session du site officiel — plus aucun jeton dans le navigateur.
 *
 * AVANT : le JWT (30 jours) était écrit dans `localStorage` (`mai_auth`) et
 * dans les cookies `mai_user` / `mai_token` via `document.cookie`. Toute XSS
 * ou extension lisait le bearer et usurpait la session pendant 30 jours.
 *
 * DEPUIS : le jeton est posé par `/api/auth/session` dans un cookie
 * `HttpOnly`, `Secure` en production, `SameSite=Lax`, `Path=/`. Ce module ne
 * fait plus que :
 *  - demander au serveur de poser/effacer ce cookie ;
 *  - lire les métadonnées non sensibles via `/api/auth/me` ;
 *  - purger les traces héritées (`mai_auth`, `mai_user`, `mai_token`).
 */

export type MaiSessionUser = {
  avatarUrl?: string;
  email?: string;
  id?: string;
  tier?: string;
  username?: string;
};

const LEGACY_LOCAL_KEY = "mai_auth";
const LEGACY_COOKIES = ["mai_user", "mai_token"] as const;

/**
 * Efface les traces de l'ancien stockage lisible par JavaScript.
 * N'écrit jamais de valeur : les cookies sont expirés dans le passé.
 */
export function purgeLegacyAuthStorage(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(LEGACY_LOCAL_KEY);
  } catch {
    // localStorage inaccessible (mode privé, quota) : rien à effacer.
  }
  if (typeof document === "undefined") return;
  for (const name of LEGACY_COOKIES) {
    document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax`;
  }
}

/** Supprime le cookie de session. */
export async function clearSession(): Promise<void> {
  try {
    await fetch("/api/auth/session", {
      credentials: "same-origin",
      method: "DELETE",
    });
  } catch {
    // Panne réseau : l'état React est purgé par l'appelant quoi qu'il arrive.
  }
}

/**
 * Métadonnées de la session courante (jamais le jeton).
 * `null` si le cookie est absent, expiré ou révoqué.
 */
export async function getSessionUser(): Promise<MaiSessionUser | null> {
  try {
    const res = await fetch("/api/auth/me", {
      cache: "no-store",
      credentials: "same-origin",
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as
      | { user?: MaiSessionUser | null }
      | null;
    return data?.user ?? null;
  } catch {
    return null;
  }
}
