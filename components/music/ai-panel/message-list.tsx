"use client";

import {
  BarChart3Icon,
  BrainIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  ExternalLinkIcon,
  Loader2Icon,
  RefreshCwIcon,
  SparklesIcon,
} from "@mdevs/icons";
import Link from "next/link";
import type { RefObject } from "react";
import { MessageResponse } from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import type { MusicTrackDTO } from "@/lib/music/types";
import { cn } from "@/lib/utils";
import { PlaylistResultCard, TrackSelectionCard } from "./result-cards";
import {
  type MusicPanelMessage,
  QUICK_CATEGORIES,
  type QuickCategoryId,
} from "./storage";

/**
 * Fil de messages et état vide guidé par catégories du panneau mAI Music.
 */
export function MusicAiMessageList({
  activeCategory,
  activeCategoryPrompts,
  copiedMessageId,
  favoriteIds,
  lastAssistantId,
  lastFailedText,
  messages,
  onCopyReply,
  onEnqueue,
  onPlayQueue,
  onPlayTrack,
  onRegenerateLast,
  onSaveSelectionAsPlaylist,
  onSelectCategory,
  onSendSuggestion,
  onToggleFavorite,
  scrollRef,
  sending,
}: {
  activeCategory: QuickCategoryId;
  activeCategoryPrompts: string[];
  copiedMessageId: string | null;
  favoriteIds: ReadonlySet<string>;
  lastAssistantId: string | null;
  lastFailedText: string | null;
  messages: MusicPanelMessage[];
  onCopyReply: (message: MusicPanelMessage) => void;
  onEnqueue: (track: MusicTrackDTO) => void;
  onPlayQueue: (tracks: MusicTrackDTO[], startIndex?: number) => void;
  onPlayTrack: (track: MusicTrackDTO, queue: MusicTrackDTO[]) => void;
  onRegenerateLast: () => void;
  onSaveSelectionAsPlaylist: (
    title: string,
    trackIds: string[]
  ) => Promise<void>;
  onSelectCategory: (category: QuickCategoryId) => void;
  onSendSuggestion: (text: string) => void;
  onToggleFavorite: (trackId: string) => Promise<void>;
  scrollRef: RefObject<HTMLDivElement | null>;
  sending: boolean;
}) {
  return (
    <div
      className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-3.5 py-4"
      ref={scrollRef}
    >
      {messages.length === 0 ? (
        <div className="space-y-4 py-1">
          <div className="surface-muted space-y-1.5 text-xs">
            <p className="font-semibold text-foreground">Demandez à mAI</p>
            <p className="text-muted-foreground">
              Créez, dupliquez ou triez des playlists, gérez vos favoris,
              consultez vos statistiques et pilotez la lecture en direct depuis
              le catalogue mAI Music.
            </p>
          </div>

          <div className="flex flex-wrap gap-1">
            {QUICK_CATEGORIES.map((category) => (
              <button
                className="chip text-[11px]"
                data-active={activeCategory === category.id}
                key={category.id}
                onClick={() => onSelectCategory(category.id)}
                type="button"
              >
                {category.id === "stats" ? (
                  <BarChart3Icon className="mr-1 size-3" />
                ) : null}
                {category.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-1.5">
            {activeCategoryPrompts.map((suggestion) => (
              <button
                className="chip justify-start text-left text-xs leading-snug"
                disabled={sending}
                key={suggestion}
                onClick={() => onSendSuggestion(suggestion)}
                type="button"
              >
                <SparklesIcon className="mr-1.5 size-3 shrink-0 text-muted-foreground" />
                <span className="line-clamp-2">{suggestion}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        messages.map((message) => {
          if (message.role === "user") {
            return (
              <div className="flex justify-end" key={message.id}>
                <div className="max-w-[88%] rounded-2xl bg-primary px-3.5 py-2 text-xs leading-relaxed text-primary-foreground">
                  {message.content}
                </div>
              </div>
            );
          }

          const tracks = message.tracks ?? [];
          const playlists = message.playlists ?? [];
          const actions = message.actions ?? [];
          const isLastAssistant = message.id === lastAssistantId;

          return (
            <div className="space-y-2.5" key={message.id}>
              {actions.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {actions.map((label) => (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-info/15 px-2 py-0.5 text-[10px] font-medium text-info"
                      key={`${message.id}-${label}`}
                    >
                      <CheckIcon className="size-2.5" />
                      {label}
                    </span>
                  ))}
                </div>
              ) : null}

              {message.reasoning ? (
                <details className="group rounded-xl border border-border/50 bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
                  <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium hover:text-foreground">
                    <BrainIcon className="size-3 text-warning" />
                    <span>Réflexion</span>
                    <ChevronDownIcon className="ml-auto size-3 transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="mt-1.5 whitespace-pre-wrap leading-relaxed">
                    {message.reasoning}
                  </p>
                </details>
              ) : null}

              <div
                className={cn(
                  "rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed",
                  message.error
                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                    : "border-border/50 bg-background/80 text-foreground"
                )}
              >
                {message.error ? (
                  <div className="space-y-2">
                    <p>{message.content}</p>
                    {lastFailedText ? (
                      <Button
                        onClick={() => onSendSuggestion(lastFailedText)}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        Réessayer
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <MessageResponse className="prose-xs text-xs leading-relaxed">
                    {message.content}
                  </MessageResponse>
                )}
              </div>

              {message.error ? null : (
                <div className="flex items-center gap-1 px-1">
                  <button
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={() => onCopyReply(message)}
                    type="button"
                  >
                    {copiedMessageId === message.id ? (
                      <CheckIcon className="size-3 text-success" />
                    ) : (
                      <CopyIcon className="size-3" />
                    )}
                    Copier
                  </button>
                  {isLastAssistant && !sending ? (
                    <button
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
                      onClick={onRegenerateLast}
                      type="button"
                    >
                      <RefreshCwIcon className="size-3" />
                      Régénérer
                    </button>
                  ) : null}
                  <Link
                    className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
                    href="/"
                  >
                    Ouvrir mAI Chat
                    <ExternalLinkIcon className="size-2.5" />
                  </Link>
                </div>
              )}

              {playlists.length > 0 ? (
                <div className="space-y-2">
                  {playlists.map((item) => (
                    <PlaylistResultCard
                      item={item}
                      key={`${message.id}-${item.playlist.id}`}
                      onPlayPlaylist={(list) => onPlayQueue(list, 0)}
                    />
                  ))}
                </div>
              ) : null}

              {tracks.length > 0 ? (
                <TrackSelectionCard
                  favoriteIds={favoriteIds}
                  messageId={message.id}
                  onEnqueue={onEnqueue}
                  onPlayAll={(list) => onPlayQueue(list, 0)}
                  onPlayTrack={onPlayTrack}
                  onSaveAsPlaylist={onSaveSelectionAsPlaylist}
                  onToggleFavorite={onToggleFavorite}
                  tracks={tracks}
                />
              ) : null}
            </div>
          );
        })
      )}

      {sending ? (
        <div className="flex items-center gap-2 rounded-2xl border border-border/50 bg-background/70 px-3.5 py-2.5 text-xs text-muted-foreground">
          <Loader2Icon className="size-3.5 animate-spin" />
          <span>mAI réfléchit…</span>
        </div>
      ) : null}
    </div>
  );
}
