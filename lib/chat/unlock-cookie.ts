import "server-only";

import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import {
  chatUnlockCookieAttributes,
  chatUnlockCookieName,
  isProductionCookieEnvironment,
  legacyChatUnlockCookieName,
} from "./unlock-cookie-name";
import { createChatUnlockToken, verifyChatUnlockToken } from "./unlock-token";

export { chatUnlockCookieName } from "./unlock-cookie-name";

export async function readChatUnlockToken(
  chatId: string
): Promise<string | null> {
  try {
    const store = await cookies();
    return store.get(chatUnlockCookieName(chatId))?.value ?? null;
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

// Cookie de SESSION (aucun maxAge/expires) : le PIN est redemandé à chaque
// nouvelle session navigateur. Le JWT conserve une expiration de 12 h comme
// garde-fou pour les navigateurs qui restaurent les cookies de session.
export async function setChatUnlockCookie({
  chatId,
  userId,
  pinVersion,
}: {
  chatId: string;
  userId: string;
  pinVersion: number;
}): Promise<boolean> {
  const token = await createChatUnlockToken({ chatId, pinVersion, userId });
  if (!token) {
    return false;
  }
  const store = await cookies();
  store.set(
    chatUnlockCookieName(chatId),
    token,
    chatUnlockCookieAttributes(isProductionCookieEnvironment())
  );
  return true;
}

export async function clearChatUnlockCookie(chatId: string): Promise<void> {
  try {
    const store = await cookies();
    store.delete(chatUnlockCookieName(chatId));
    // Cookie hérité d'un déploiement antérieur au préfixe `__Host-` : sa
    // présence ne donne plus aucun accès (le nom lu n'est plus le sien), mais
    // autant ne pas le laisser traîner.
    const legacyName = legacyChatUnlockCookieName(chatId);
    if (legacyName !== chatUnlockCookieName(chatId)) {
      store.delete(legacyName);
    }
  } catch (error) {
    unstable_rethrow(error);
    // Hors Route Handler / Server Action, l'écriture de cookie n'est pas
    // permise. La lecture reste protégée : le jeton expirera de lui-même.
  }
}

export async function isChatUnlockCookieValid({
  chatId,
  userId,
  pinVersion,
}: {
  chatId: string;
  userId: string;
  pinVersion: number;
}): Promise<boolean> {
  const token = await readChatUnlockToken(chatId);
  return verifyChatUnlockToken({ chatId, pinVersion, token, userId });
}
