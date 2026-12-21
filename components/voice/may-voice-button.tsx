"use client";

import { AudioLinesIcon } from "@mdevs/icons";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { getChatHistoryPaginationKey } from "@/components/chat/sidebar-history";
import { Button } from "@/components/ui/button";
import { readUiMessageTextStream } from "@/components/voice/chat-voice-button";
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
 * Isolé dans une conversation vocale dédiée (`voiceChatId`) afin de ne jamais
 * polluer le fil écrit unique de May avec la transcription de l'appel.
 */
export function MayVoiceButton({
  assistantName = "May",
  className,
  disabled = false,
}: {
  assistantName?: string;
  className?: string;
  disabled?: boolean;
  onCallEnded?: () => Promise<void> | void;
}) {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const [open, setOpen] = useState(false);
  const voiceChatIdRef = useRef<string | null>(null);

  const openCall = useCallback(() => {
    voiceChatIdRef.current = generateUUID();
    setOpen(true);
  }, []);

  const streamReply = useCallback(
    async ({ onDelta, signal, text }: VoiceStreamParams): Promise<string> => {
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
      const targetVoiceChatId = voiceChatIdRef.current ?? generateUUID();
      voiceChatIdRef.current = targetVoiceChatId;

      const response = await fetch(`${basePath}/api/chat`, {
        body: JSON.stringify({
          customInstructions: `Tu réponds en mode appel vocal sous l'identité de ${assistantName}, l'assistante personnelle bienveillante de l'utilisateur.`,
          enabledTools: [],
          id: targetVoiceChatId,
          isGhostMode: false,
          message: {
            id: generateUUID(),
            parts: [{ text, type: "text" }],
            role: "user",
          },
          selectedChatModel: "mai-3-omni",
          selectedVisibilityType: "private",
          voiceLabel: assistantName,
          voiceMode: true,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
        signal,
      });

      if (!response.ok) {
        let message = `${assistantName} n'a pas pu répondre en mode vocal.`;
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
    [assistantName]
  );

  const handleCallEnd = useCallback(
    async (transcript: VoiceTurnEntry[]) => {
      const savedChatId = voiceChatIdRef.current;
      if (transcript.length === 0 || !savedChatId) {
        return;
      }
      await mutate(unstable_serialize(getChatHistoryPaginationKey));
      toast.success(
        `Appel vocal avec ${assistantName} enregistré séparément.`,
        {
          action: {
            label: "Ouvrir",
            onClick: () => router.push(`/chat/${savedChatId}`),
          },
        }
      );
    },
    [assistantName, mutate, router]
  );

  return (
    <>
      <Button
        aria-label={`Appeler ${assistantName} en temps réel`}
        className={cn(
          "size-8 rounded-full text-muted-foreground transition-transform hover:text-foreground active:scale-90",
          className
        )}
        disabled={disabled}
        onClick={openCall}
        size="icon-sm"
        title={`Appel vocal temps réel avec ${assistantName}`}
        type="button"
        variant="ghost"
      >
        <AudioLinesIcon className="size-4" />
      </Button>

      {open ? (
        <VoiceCallOverlay
          onCallEnd={handleCallEnd}
          onClose={() => setOpen(false)}
          open={open}
          streamReply={streamReply}
          title={assistantName}
        />
      ) : null}
    </>
  );
}
