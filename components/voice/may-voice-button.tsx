"use client";

import { AudioLinesIcon } from "@mdevs/icons";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { getChatHistoryPaginationKey } from "@/components/chat/sidebar-history";
import { readUiMessageTextStream } from "@/components/voice/chat-voice-button";
import { useOptionalActiveChat } from "@/hooks/use-active-chat";
import { cn, generateUUID } from "@/lib/utils";
import type {
  VoiceStreamParams,
  VoiceTurnEntry,
} from "@/lib/voice/use-voice-call";

const VoiceCallOverlay = dynamic(
  () =>
    import("@/components/voice/voice-call-overlay").then(
      (mod) => mod.VoiceCallOverlay
    ),
  { ssr: false }
);

/**
 * Bouton « Appel vocal » pour May (`/may`).
 *
 * Duplication fonctionnelle stricte de `ChatVoiceButton` : mêmes options,
 * même modèle actif, même mode fantôme et même isolation de conversation,
 * seul le libellé affiché remplace « mAI Voice » par « May ».
 */
export function MayVoiceButton({
  className,
  disabled = false,
  onCallEnded,
  selectedModelId,
}: {
  assistantName?: string;
  chatId?: string;
  className?: string;
  disabled?: boolean;
  onCallEnded?: () => Promise<void> | void;
  selectedModelId?: string;
}) {
  const activeChat = useOptionalActiveChat();
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const [open, setOpen] = useState(false);
  const voiceChatIdRef = useRef<string | null>(null);
  const ghostTurnsRef = useRef<
    Array<{
      id: string;
      parts: Array<{ text: string; type: "text" }>;
      role: "user" | "assistant";
    }>
  >([]);

  const openCall = useCallback(() => {
    voiceChatIdRef.current = generateUUID();
    ghostTurnsRef.current = [];
    setOpen(true);
  }, []);

  const streamReply = useCallback(
    async ({ onDelta, signal, text }: VoiceStreamParams): Promise<string> => {
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
      const isGhost = activeChat?.isGhostMode ?? false;
      const modelToUse =
        selectedModelId || activeChat?.currentModelId || "mai-3-omni";
      const targetVoiceChatId = voiceChatIdRef.current ?? generateUUID();
      voiceChatIdRef.current = targetVoiceChatId;

      const userMsgId = generateUUID();
      const response = await fetch(`${basePath}/api/chat`, {
        body: JSON.stringify({
          enabledTools: [],
          ...(isGhost ? { ghostHistory: ghostTurnsRef.current } : {}),
          id: targetVoiceChatId,
          isGhostMode: isGhost,
          message: {
            id: userMsgId,
            parts: [{ text, type: "text" }],
            role: "user",
          },
          selectedChatModel: modelToUse,
          selectedVisibilityType: "private",
          voiceMode: true,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
        signal,
      });

      if (!response.ok) {
        let message = "Impossible de joindre May en mode vocal.";
        try {
          const err = (await response.json()) as { message?: string };
          if (err?.message) message = err.message;
        } catch {
          // Ignore
        }
        throw new Error(message);
      }

      const fullReply = await readUiMessageTextStream(response, onDelta);
      if (isGhost && fullReply.trim()) {
        ghostTurnsRef.current = [
          ...ghostTurnsRef.current,
          { id: userMsgId, parts: [{ text, type: "text" }], role: "user" },
          {
            id: generateUUID(),
            parts: [{ text: fullReply, type: "text" }],
            role: "assistant",
          },
        ];
      }
      return fullReply;
    },
    [activeChat?.currentModelId, activeChat?.isGhostMode, selectedModelId]
  );

  const handleCallEnd = useCallback(
    async (transcript: VoiceTurnEntry[]) => {
      const savedChatId = voiceChatIdRef.current;
      if (transcript.length === 0 || !savedChatId || activeChat?.isGhostMode) {
        return;
      }
      await mutate(unstable_serialize(getChatHistoryPaginationKey));
      toast.success("Conversation vocale enregistrée séparément.", {
        action: {
          label: "Ouvrir",
          onClick: () => router.push(`/chat/${savedChatId}`),
        },
      });
      await onCallEnded?.();
    },
    [activeChat?.isGhostMode, mutate, onCallEnded, router]
  );

  return (
    <>
      <button
        aria-label="Lancer un appel vocal temps réel"
        className={cn(
          "flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        disabled={disabled}
        onClick={openCall}
        title="Appel vocal temps réel"
        type="button"
      >
        <AudioLinesIcon className="size-4" />
      </button>

      {open ? (
        <VoiceCallOverlay
          brandLabel="May"
          onCallEnd={handleCallEnd}
          onClose={() => setOpen(false)}
          open={open}
          streamReply={streamReply}
          title="May"
        />
      ) : null}
    </>
  );
}
