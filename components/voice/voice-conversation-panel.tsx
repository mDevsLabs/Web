"use client";

import { ChevronDownIcon } from "@mdevs/icons";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { VoiceTurnEntry } from "@/lib/voice/use-voice-call";

/**
 * Espace de conversation scrollable en bulles pour l'overlay mAI Voice.
 *
 * Affiche l'intégralité des échanges (sans troncature `line-clamp`) tout en
 * permettant à l'utilisateur de remonter et descendre librement : l'auto-scroll
 * ne reprend que lorsque la vue est proche du bas.
 */
export function VoiceConversationPanel({
  isThinking,
  liveUserText,
  messages,
}: {
  isThinking: boolean;
  liveUserText: string;
  messages: VoiceTurnEntry[];
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [pinnedToBottom, setPinnedToBottom] = useState(true);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setPinnedToBottom(distance <= 48);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: déclenche le défilement à chaque nouveau message/transcription
  useEffect(() => {
    if (!pinnedToBottom) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ behavior: "smooth", top: el.scrollHeight });
  }, [liveUserText, messages, pinnedToBottom, isThinking]);

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    setPinnedToBottom(true);
    el.scrollTo({ behavior: "smooth", top: el.scrollHeight });
  };

  const isEmpty = messages.length === 0 && !liveUserText.trim();

  return (
    <div className="relative w-full max-w-xl">
      <div
        aria-label="Conversation vocale"
        className="max-h-[34vh] min-h-[5.5rem] w-full overflow-y-auto overscroll-contain rounded-3xl border border-white/75 bg-white/62 px-4 py-3.5 shadow-sm backdrop-blur-xl sm:px-5"
        onScroll={handleScroll}
        ref={scrollRef}
        role="log"
      >
        {isEmpty ? (
          <p className="py-4 text-center text-sm text-slate-500">
            Parlez naturellement ou utilisez le clavier ci-dessous…
          </p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {messages.map((entry) => {
              const isUser = entry.role === "user";
              const showThinking =
                !isUser && entry.streaming && entry.text.trim().length === 0;
              return (
                <div
                  className={cn(
                    "flex w-full",
                    isUser ? "justify-end" : "justify-start"
                  )}
                  key={entry.id}
                >
                  <div
                    className={cn(
                      "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-left text-sm leading-relaxed shadow-xs",
                      isUser
                        ? "rounded-br-md bg-slate-900 text-white"
                        : "rounded-bl-md border border-slate-200/80 bg-white/90 text-slate-900"
                    )}
                  >
                    {showThinking ? (
                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        <span className="size-1.5 animate-pulse rounded-full bg-warning" />
                        Réflexion en cours…
                      </span>
                    ) : (
                      <>
                        {entry.text}
                        {entry.streaming ? (
                          <span
                            aria-hidden="true"
                            className="ml-1 inline-block h-3.5 w-1 animate-pulse rounded-full bg-info align-middle"
                          />
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              );
            })}

            {liveUserText.trim() ? (
              <div className="flex w-full justify-end">
                <div className="max-w-[85%] break-words rounded-2xl rounded-br-md border border-slate-300/80 bg-slate-900/10 px-3.5 py-2 text-left text-sm italic leading-relaxed text-slate-700">
                  {liveUserText}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {!pinnedToBottom && !isEmpty ? (
        <button
          aria-label="Revenir au dernier message"
          className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border border-slate-200 bg-white/95 px-3 py-1 text-[11px] font-semibold text-slate-800 shadow-md backdrop-blur-md transition-transform hover:bg-white active:scale-95"
          onClick={scrollToBottom}
          type="button"
        >
          <ChevronDownIcon className="size-3.5" />
          <span>Nouveaux messages</span>
        </button>
      ) : null}
    </div>
  );
}
