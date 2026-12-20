"use client";

import { AudioLinesIcon } from "@mdevs/icons";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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
 * Extrait les fragments texte du flux SSE produit par `POST /api/may/messages`.
 */
async function readMayTextStream(
  response: Response,
  onDelta: (delta: string) => void
): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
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
          type?: string;
        };
        if (parsed.type === "delta" || parsed.type === "text-delta") {
          const piece = parsed.delta ?? parsed.text ?? "";
          if (piece) {
            full += piece;
            onDelta(piece);
          }
        }
      } catch {
        // Ignore les commentaires ou lignes partielles.
      }
    }
  }
  return full;
}

/**
 * Bouton « Appel vocal » pour May (`/may`).
 * Suit l'accès May (comptes payants), réutilise `/api/may/messages` avec
 * `voiceMode: true` et recharge le fil unique May à la fin de l'appel.
 */
export function MayVoiceButton({
  className,
  disabled = false,
  onCallEnded,
}: {
  className?: string;
  disabled?: boolean;
  onCallEnded?: () => Promise<void> | void;
}) {
  const [open, setOpen] = useState(false);

  const streamReply = useCallback(
    async ({ onDelta, signal, text }: VoiceStreamParams): Promise<string> => {
      const response = await fetch("/api/may/messages", {
        body: JSON.stringify({
          text,
          voiceMode: true,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
        signal,
      });

      if (!response.ok) {
        let message = "May n'a pas pu répondre en mode vocal.";
        try {
          const err = (await response.json()) as { message?: string };
          if (err?.message) message = err.message;
        } catch {
          // Ignore
        }
        throw new Error(message);
      }

      return await readMayTextStream(response, onDelta);
    },
    []
  );

  const handleCallEnd = useCallback(
    async (transcript: VoiceTurnEntry[]) => {
      if (transcript.length > 0) {
        await onCallEnded?.();
        toast.success("Appel vocal ajouté au fil May.");
      }
    },
    [onCallEnded]
  );

  return (
    <>
      <Button
        aria-label="Appeler May en temps réel"
        className={cn(
          "size-8 rounded-full text-muted-foreground transition-transform hover:text-foreground active:scale-90",
          className
        )}
        disabled={disabled}
        onClick={() => setOpen(true)}
        size="icon-sm"
        title="Appel vocal temps réel avec May"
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
          title="May"
        />
      ) : null}
    </>
  );
}
