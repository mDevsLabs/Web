"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { getChatHistoryPaginationKey } from "@/components/chat/sidebar-history";
import { useActiveChat } from "@/hooks/use-active-chat";
import { extractApiErrorMessage } from "@/lib/api/client-error";

export function useDeleteAllChats() {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const { resetChat } = useActiveChat();
  const [isDeleting, setIsDeleting] = useState(false);
  const deletingRef = useRef(false);

  const deleteAll = useCallback(async () => {
    // BUG-60b : garde d'entrée synchrone + ne vider/naviguer qu'après succès HTTP.
    if (deletingRef.current) {
      return false;
    }
    deletingRef.current = true;
    setIsDeleting(true);
    const historyKey = unstable_serialize(getChatHistoryPaginationKey);

    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/history`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          extractApiErrorMessage(data) ||
            "La suppression de l'historique a échoué."
        );
      }
      mutate(historyKey, [], { revalidate: false });
      resetChat();
      router.replace("/");
      toast.success("Toutes les discussions ont été supprimées");
      return true;
    } catch (error) {
      await mutate(historyKey);
      toast.error(
        error instanceof Error
          ? error.message
          : "La suppression de l'historique a échoué."
      );
      return false;
    } finally {
      deletingRef.current = false;
      setIsDeleting(false);
    }
  }, [mutate, resetChat, router]);

  return { deleteAll, isDeleting };
}
