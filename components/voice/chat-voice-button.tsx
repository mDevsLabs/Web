"use client";

import { AudioLinesIcon } from "@mdevs/icons";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { useOptionalActiveChat } from "@/hooks/use-active-chat";
import type { ChatMessage } from "@/lib/types";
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
async function readUiMessageTextStream(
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
 * Utilise le routeur gratuit mAI déjà en place (`voiceMode: true`), conserve
 * le contexte du fil ouvert et ajoute la transcription à la fin de l'appel.
 */
export function ChatVoiceButton({
  chatId,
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
  const [open, setOpen] = useState(false);

  const streamReply = useCallback(
    async ({ onDelta, signal, text }: VoiceStreamParams): Promise<string> => {
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
      const isGhost = activeChat?.isGhostMode ?? false;
      const modelToUse = selectedModelId || "mai-3-omni";

      const response = await fetch(`${basePath}/api/chat`, {
        body: JSON.stringify({
          enabledTools: [],
          ...(isGhost && activeChat?.messages
            ? { ghostHistory: activeChat.messages }
            : {}),
          id: chatId,
          isGhostMode: isGhost,
          message: {
            id: generateUUID(),
            parts: [{ text, type: "text" }],
            role: "user",
          },
          selectedChatModel: modelToUse,
          selectedVisibilityType: activeChat?.visibilityType ?? "private",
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

      return await readUiMessageTextStream(response, onDelta);
    },
    [activeChat, chatId, selectedModelId]
  );

  const handleCallEnd = useCallback(
    async (transcript: VoiceTurnEntry[]) => {
      if (!activeChat || transcript.length === 0) {
        return;
      }
      // En mode non-fantôme, les tours ont déjà été persistés par /api/chat :
      // on rafraîchit simplement le fil pour une continuité immédiate.
      if (!activeChat.isGhostMode) {
        activeChat.refreshChat();
        toast.success("Transcription vocale ajoutée à la discussion.");
        return;
      }
      const appended: ChatMessage[] = transcript.map((entry) => ({
        id: entry.id,
        parts: [{ text: entry.text, type: "text" }],
        role: entry.role,
      }));
      activeChat.setMessages((prev) => [...prev, ...appended]);
      toast.success("Transcription vocale ajoutée à la session éphémère.");
    },
    [activeChat]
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
        onClick={() => setOpen(true)}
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
