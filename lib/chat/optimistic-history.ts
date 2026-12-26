"use client";

import type { ScopedMutator } from "swr";
import { unstable_serialize } from "swr/infinite";
import {
  type ChatHistory,
  getChatHistoryPaginationKey,
} from "@/components/chat/sidebar-history";
import { deriveInitialChatTitle } from "@/lib/chat/initial-title";
import type { Chat } from "@/lib/db/schema";

export { deriveInitialChatTitle };

export type OptimisticChatInput = {
  id: string;
  title: string;
  mode?: "chat" | "agent" | "plan" | "may";
  projectId?: string | null;
  visibility?: "private" | "public";
  executionTarget?: "cloud" | "device";
  executionDeviceId?: string | null;
  executionDirectory?: string | null;
};

/**
 * Insère ou met à jour de façon optimiste une conversation en tête de la
 * première page de l'historique paginé (`useSWRInfinite`), sans doublon.
 */
export function applyOptimisticChatToPages(
  pages: ChatHistory[] | undefined,
  input: OptimisticChatInput,
  now = new Date()
): ChatHistory[] {
  const optimisticRow = {
    agentId: null,
    cliSessionId: null,
    createdAt: now,
    customInstructions: null,
    executionDeviceId: input.executionDeviceId ?? null,
    executionDirectory: input.executionDirectory ?? null,
    executionRootId: null,
    executionTarget: input.executionTarget ?? "cloud",
    id: input.id,
    isArchived: false,
    isPinned: false,
    isSecured: false,
    lastContext: null,
    lastMessageAt: now,
    mode: input.mode ?? "chat",
    parentChatId: null,
    planMeta: null,
    projectId: input.projectId ?? null,
    syncSeq: 0,
    title: deriveInitialChatTitle(input.title),
    userId: "",
    visibility: input.visibility ?? "private",
  } as unknown as Chat;

  if (!Array.isArray(pages) || pages.length === 0) {
    return [{ chats: [optimisticRow], hasMore: false }];
  }

  let found = false;
  const cleanedPages = pages.map((page) => {
    const list = Array.isArray(page?.chats) ? page.chats : [];
    const filtered = list.filter((item) => {
      if (item.id === input.id) {
        found = true;
        return false;
      }
      return true;
    });
    return {
      ...page,
      chats: filtered,
    };
  });

  const existing = found
    ? pages
        .flatMap((p) => (Array.isArray(p?.chats) ? p.chats : []))
        .find((c) => c.id === input.id)
    : undefined;

  const merged: Chat = existing
    ? {
        ...existing,
        lastMessageAt: now,
        title:
          input.title.trim() && existing.title === "Nouvelle discussion"
            ? deriveInitialChatTitle(input.title)
            : existing.title,
      }
    : optimisticRow;

  const [firstPage, ...rest] = cleanedPages;
  return [
    {
      ...firstPage,
      chats: [merged, ...(firstPage?.chats ?? [])],
    },
    ...rest,
  ];
}

/**
 * Inscrit immédiatement la nouvelle conversation dans le cache SWR de la barre
 * latérale pour qu'elle apparaisse dès l'envoi du premier message.
 */
export function upsertChatInHistoryCache(
  mutate: ScopedMutator,
  input: OptimisticChatInput
): void {
  const key = unstable_serialize(getChatHistoryPaginationKey);
  void mutate(
    key,
    (current: ChatHistory[] | undefined) =>
      applyOptimisticChatToPages(current, input),
    { revalidate: false }
  );
}
