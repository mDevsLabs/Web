import { useMessagesGroupAndModeration } from "@/components/vibe/messages/useMessagesGroupAndModeration";
import { useMessagesItemActions } from "@/components/vibe/messages/useMessagesItemActions";
import { useMessagesPageActions } from "./useMessagesPageActions";
import { useMessagesPageData } from "./useMessagesPageData";
import {
  type MessagesPageProps,
  useMessagesPageState,
} from "./useMessagesPageState";

/**
 * Point d'entrée du modèle de la messagerie : compose l'état, les données et
 * les actions, puis appelle les deux hooks de groupe et d'actions par message.
 */
export function useMessagesPage({ hydration }: MessagesPageProps) {
  const state = useMessagesPageState();
  const data = useMessagesPageData(state, hydration);
  const group = useMessagesGroupAndModeration({ ...state, ...data });
  const item = useMessagesItemActions({ ...state, ...data });
  const actions = useMessagesPageActions(state, data);

  return { ...state, ...data, ...group, ...item, ...actions };
}

export type MessagesPageState = ReturnType<typeof useMessagesPage>;
