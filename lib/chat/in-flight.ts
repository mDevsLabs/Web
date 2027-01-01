import { useSyncExternalStore } from "react";

/**
 * Conversation dont le flux vient de partir.
 *
 * L'envoi écrit `/chat/<id>` dans l'adresse. Ce changement d'identifiant ne
 * doit pas appeler `stop()` : ce serait couper la réponse au milieu d'un mot,
 * et ne doit pas non plus déclencher les requêtes SWR de lecture avant que la
 * conversation n'existe en base (ce qui produirait 4 requêtes 404 simultanées).
 * Le repère est effacé quand le flux se termine, pour qu'un vrai changement
 * de conversation coupe encore le flux précédent et recharge les métadonnées.
 */
let inFlightChatId: string | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

export function markInFlightChat(id: string) {
  if (inFlightChatId === id) {
    return;
  }
  inFlightChatId = id;
  notifyListeners();
}

export function clearInFlightChat(id: string) {
  if (inFlightChatId === id) {
    inFlightChatId = null;
    notifyListeners();
  }
}

export function isInFlightChat(id: string) {
  return inFlightChatId === id;
}

export function getInFlightChatId(): string | null {
  return inFlightChatId;
}

export function subscribeInFlightChat(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getServerInFlightChatId = (): string | null => null;

/**
 * Retourne `true` tant que le premier flux de `chatId` est en cours de
 * création côté serveur afin d'éviter les rafales de 404 SWR après `pushState`.
 */
export function useIsInFlightChat(chatId: string | null | undefined): boolean {
  const activeId = useSyncExternalStore(
    subscribeInFlightChat,
    getInFlightChatId,
    getServerInFlightChatId
  );
  return Boolean(chatId && activeId === chatId);
}
