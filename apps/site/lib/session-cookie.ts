import "server-only";

import { cookies } from "next/headers";

/**
 * Cookie de session mAI du site officiel (issue de sécurité : jeton lisible
 * par JavaScript).
 *
 * AVANT : le jeton JWT (30 jours) était écrit dans `localStorage` et dans des
 * cookies `mai_user` / `mai_token` posés par `document.cookie` — donc lisibles
 * par tout script de l'origine.
 *
 * DEPUIS : le jeton ne quitte plus le serveur. Il vit dans ce cookie
 * `HttpOnly` (posé par `/api/auth/session`, lu par `/api/auth/me` et le
 * relais BFF), et le navigateur ne reçoit que des métadonnées non sensibles.
 *
 * Les flags reprennent ceux de l'application principale : `HttpOnly`,
 * `Secure` en production, `SameSite=Lax`, `Path=/`.
 */

export const MAI_SESSION_COOKIE = "mai_session_token";

/** Le JWT émis par le backend est valable 30 jours : le cookie suit. */
export const MAI_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    maxAge,
    path: "/",
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
  };
}

export async function setSessionCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(
    MAI_SESSION_COOKIE,
    token,
    cookieOptions(MAI_SESSION_MAX_AGE_SECONDS)
  );
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  // `maxAge: 0` efface le cookie sur tous les navigateurs, y compris ceux qui
  // ignorent `delete()` sur un cookie déjà absent.
  store.set(MAI_SESSION_COOKIE, "", cookieOptions(0));
}

export async function readSessionCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(MAI_SESSION_COOKIE)?.value || null;
}
