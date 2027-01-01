"use client";

import { Trash2Icon } from "@mdevs/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { MusicPanelThread } from "./storage";

/**
 * Tiroir interne affichant les conversations mAI Music enregistrées en local.
 */
export function MusicAiHistoryDrawer({
  activeThreadId,
  onBack,
  onDeleteThread,
  onSelectThread,
  threads,
}: {
  activeThreadId: string | null;
  onBack: () => void;
  onDeleteThread: (threadId: string) => void;
  onSelectThread: (thread: MusicPanelThread) => void;
  threads: MusicPanelThread[];
}) {
  return (
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3.5 py-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Discussions récentes ({threads.length})
        </span>
        <button
          className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
          onClick={onBack}
          type="button"
        >
          Retour
        </button>
      </div>
      {threads.length === 0 ? (
        <p className="surface-muted text-xs text-muted-foreground">
          Aucune discussion enregistrée sur cet appareil.
        </p>
      ) : (
        <ul className="space-y-1">
          {threads.map((thread) => (
            <li
              className={cn(
                "flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs transition-colors",
                thread.id === activeThreadId
                  ? "border-border bg-muted font-medium text-foreground"
                  : "border-border/40 bg-background/50 text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              )}
              key={thread.id}
            >
              <button
                className="min-w-0 flex-1 cursor-pointer text-left"
                onClick={() => onSelectThread(thread)}
                type="button"
              >
                <p className="truncate">{thread.title}</p>
                <p className="text-[10.5px] opacity-70">
                  {thread.messages.length} message
                  {thread.messages.length > 1 ? "s" : ""}
                </p>
              </button>
              <Button
                aria-label="Supprimer cette discussion"
                onClick={() => onDeleteThread(thread.id)}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <Trash2Icon className="size-3.5 text-destructive" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
