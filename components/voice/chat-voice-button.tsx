"use client";

import { AudioLinesIcon } from "@mdevs/icons";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { getChatHistoryPaginationKey } from "@/components/chat/sidebar-history";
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

/** Extrait le texte utile d'un flux SSE AI SDK (`text-delta`). */
export async function readUiMessageTextStream(
  response: Response,
  onDelta: (delta: string) => void
): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    return "";
  }
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload) as {
          delta?: string;
          text?: string;
          textDelta?: string;
          type?: string;
        };
        if (parsed.type === "text-delta") {
          const piece = parsed.delta ?? parsed.textDelta ?? parsed.text ?? "";
          if (piece) {
            full += piece;
            onDelta(piece);
          }
        }
      } catch {
        // Fragment non JSON ou commentaire SSE : ignoré.
      }
    }
  }
  return full;
}

/**
 * Bouton « Appel vocal » pour mAI Chat.
 *
 * Chaque appel crée une **conversation vocale dédiée et isolée**
 * (`voiceChatId`) : rien n'est ajouté au chat écrit actuellement ouvert.
 */
export function ChatVoiceButton({
  className,
  disabled = false,
  selectedModelId,
}: {
  chatId: string;
  className?: string;
  disabled?: boolean;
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
      const modelToUse = selectedModelId || "mai-3-omni";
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
        let message = "Impossible de joindre mAI en mode vocal.";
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
    [activeChat?.isGhostMode, selectedModelId]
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
    },
    [activeChat?.isGhostMode, mutate, router]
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
          onCallEnd={handleCallEnd}
          onClose={() => setOpen(false)}
          open={open}
          streamReply={streamReply}
          title="mAI"
        />
      ) : null}
    </>
  );
}
