"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { useEffect, useRef } from "react";
import { useDataStream } from "@/components/chat/data-stream-provider";
import type { ChatMessage } from "@/lib/types";

export type UseAutoResumeParams = {
  autoResume: boolean;
  initialMessages: ChatMessage[];
  resumeStream: UseChatHelpers<ChatMessage>["resumeStream"];
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
};

export function useAutoResume({
  autoResume,
  initialMessages,
  resumeStream,
  setMessages,
}: UseAutoResumeParams) {
  const { dataStream } = useDataStream();
  const processedCountRef = useRef(0);

  useEffect(() => {
    if (!autoResume) {
      return;
    }

    const mostRecentMessage = initialMessages.at(-1);

    if (mostRecentMessage?.role === "user") {
      resumeStream();
    }
  }, [autoResume, initialMessages.at, resumeStream]);

  useEffect(() => {
    if (!dataStream || dataStream.length === 0) {
      processedCountRef.current = 0;
      return;
    }

    // BUG-58 : traiter toutes les parts `data-appendMessage` (pas seulement
    // la première) et fusionner par identifiant sur l'état courant.
    const startIdx =
      dataStream.length < processedCountRef.current
        ? 0
        : processedCountRef.current;
    const toAppend: ChatMessage[] = [];
    for (let i = startIdx; i < dataStream.length; i += 1) {
      const dataPart = dataStream[i];
      if (dataPart?.type === "data-appendMessage") {
        try {
          const parsed = JSON.parse(dataPart.data) as ChatMessage;
          if (parsed && typeof parsed.id === "string") {
            toAppend.push(parsed);
          }
        } catch (err) {
          console.warn(
            "[useAutoResume] Part data-appendMessage invalide:",
            err
          );
        }
      }
    }
    processedCountRef.current = dataStream.length;

    if (toAppend.length === 0) {
      return;
    }

    setMessages((prev) => {
      const base = prev.length > 0 ? prev : initialMessages;
      const seen = new Set(base.map((m) => m.id));
      const added = toAppend.filter((m) => !seen.has(m.id));
      return added.length > 0 ? [...base, ...added] : base;
    });
  }, [dataStream, initialMessages, setMessages]);
}
