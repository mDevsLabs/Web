import type { Chat } from "@/lib/db/schema";

/**
 * Clé de pagination et type partagés de l'historique des discussions.
 *
 * Isolé hors de `components/chat/sidebar-history.tsx` pour éviter de tirer
 * l'arbre complet de la barre latérale (et `SessionRecovery` ->
 * `@/app/(auth)/actions`, `ChatItem` -> `@/app/(chat)/actions`) dans les
 * consommateurs légers comme `hooks/use-active-chat.tsx` (chargé par
 * `AppSwitcherMenu` sur `/site`) ou `lib/chat/optimistic-history.ts`, et pour
 * supprimer le cycle `sidebar-history.tsx` <-> `sidebar-history-item.tsx`.
 */

export type ChatHistory = {
  chats: Chat[];
  hasMore: boolean;
};

const PAGE_SIZE = 20;

export function getChatHistoryPaginationKey(
  pageIndex: number,
  previousPageData: ChatHistory | null
) {
  if (
    previousPageData &&
    (previousPageData.hasMore === false ||
      !Array.isArray(previousPageData.chats))
  ) {
    return null;
  }

  if (pageIndex === 0) {
    return `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/history?limit=${PAGE_SIZE}`;
  }

  const firstChatFromPage = previousPageData?.chats?.at(-1);

  if (!firstChatFromPage) {
    return null;
  }

  return `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/history?ending_before=${firstChatFromPage.id}&limit=${PAGE_SIZE}`;
}
