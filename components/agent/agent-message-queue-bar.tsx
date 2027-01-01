"use client";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  PaperclipIcon,
  PencilIcon,
  PlayIcon,
  SendIcon,
  Trash2Icon,
  XIcon,
} from "@mdevs/icons";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { QueuedAgentMessage } from "@/lib/agent/message-queue";
import { cn } from "@/lib/utils";

/**
 * Bandeau de file d'attente affiché au-dessus du compositeur dans les modes
 * Agent et Plan. Permet d'inspecter, éditer, réordonner, supprimer ou
 * injecter immédiatement (`reorient`) les messages en attente.
 */
export function AgentMessageQueueBar({
  canInjectMidRun,
  injectingId,
  items,
  mode,
  onClear,
  onInjectNow,
  onMoveDown,
  onMoveUp,
  onRemove,
  onResume,
  onUpdateText,
  paused,
}: {
  canInjectMidRun: boolean;
  injectingId: string | null;
  items: readonly QueuedAgentMessage[];
  mode: "agent" | "plan";
  onClear: () => void;
  onInjectNow: (id: string) => void;
  onMoveDown: (id: string) => void;
  onMoveUp: (id: string) => void;
  onRemove: (id: string) => void;
  onResume: () => void;
  onUpdateText: (id: string, nextText: string) => void;
  paused: boolean;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");

  if (items.length === 0) {
    return null;
  }

  const startEdit = (item: QueuedAgentMessage) => {
    setEditingId(item.id);
    setDraftText(item.text);
  };

  const commitEdit = (id: string) => {
    const trimmed = draftText.trim();
    if (trimmed) {
      onUpdateText(id, trimmed);
    }
    setEditingId(null);
    setDraftText("");
  };

  return (
    <section
      aria-label={`File d'attente des messages ${mode === "plan" ? "Plan" : "Agent"}`}
      className="mb-2 overflow-hidden rounded-2xl border border-border/60 bg-card/85 shadow-sm backdrop-blur-md"
      data-testid="agent-message-queue-bar"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 px-3 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-foreground">
            File d&apos;attente ({items.length})
          </span>
          {paused ? (
            <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[10.5px] font-medium text-warning">
              En pause
            </span>
          ) : (
            <span className="text-[11px] text-muted-foreground">
              Envoi auto à la fin du tour
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {paused ? (
            <Button
              className="h-7 px-2 text-xs"
              onClick={onResume}
              size="sm"
              type="button"
              variant="secondary"
            >
              <PlayIcon className="mr-1 size-3" />
              Reprendre
            </Button>
          ) : null}
          <button
            className="cursor-pointer rounded-md px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
            onClick={onClear}
            type="button"
          >
            Vider
          </button>
        </div>
      </div>

      <ul className="max-h-48 divide-y divide-border/40 overflow-y-auto p-1.5 text-xs">
        {items.map((item, idx) => {
          const isEditing = editingId === item.id;
          const isInjecting = injectingId === item.id;
          return (
            <li
              className="flex items-start justify-between gap-2 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted/40"
              key={item.id}
            >
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-[10px] font-semibold text-muted-foreground">
                {idx + 1}
              </span>

              <div className="min-w-0 flex-1">
                {isEditing ? (
                  <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                    <input
                      aria-label="Modifier le message en file"
                      className="field-input h-8 flex-1 text-xs"
                      onChange={(e) => setDraftText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitEdit(item.id);
                        } else if (e.key === "Escape") {
                          setEditingId(null);
                        }
                      }}
                      type="text"
                      value={draftText}
                    />
                    <div className="flex items-center gap-1">
                      <Button
                        aria-label="Enregistrer la modification"
                        onClick={() => commitEdit(item.id)}
                        size="icon-sm"
                        type="button"
                        variant="secondary"
                      >
                        <CheckIcon className="size-3.5" />
                      </Button>
                      <Button
                        aria-label="Annuler la modification"
                        onClick={() => setEditingId(null)}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                      >
                        <XIcon className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    <p className="line-clamp-2 break-words text-foreground">
                      {item.text || "(Pièces jointes uniquement)"}
                    </p>
                    {item.attachments.length > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
                        <PaperclipIcon className="size-3" />
                        {item.attachments.length} pièce(s) jointe(s)
                      </span>
                    ) : null}
                  </div>
                )}
              </div>

              {isEditing ? null : (
                <div className="flex shrink-0 items-center gap-0.5">
                  {canInjectMidRun && item.text.trim() ? (
                    <button
                      aria-label="Injecter maintenant dans le run en cours"
                      className={cn(
                        "inline-flex min-h-8 cursor-pointer touch-manipulation items-center gap-1 rounded-lg border border-info/30 bg-info/10 px-2 py-1 text-[11px] font-medium text-info transition-colors hover:bg-info/20 disabled:opacity-50"
                      )}
                      disabled={isInjecting}
                      onClick={() => onInjectNow(item.id)}
                      title="Injecter cette consigne dès l'étape suivante du run en cours"
                      type="button"
                    >
                      <SendIcon className="size-3" />
                      <span className="hidden sm:inline">
                        {isInjecting ? "Envoi…" : "Injecter"}
                      </span>
                    </button>
                  ) : null}
                  <Button
                    aria-label="Monter dans la file"
                    disabled={idx === 0}
                    onClick={() => onMoveUp(item.id)}
                    size="icon-sm"
                    title="Monter"
                    type="button"
                    variant="ghost"
                  >
                    <ArrowUpIcon className="size-3.5" />
                  </Button>
                  <Button
                    aria-label="Descendre dans la file"
                    disabled={idx === items.length - 1}
                    onClick={() => onMoveDown(item.id)}
                    size="icon-sm"
                    title="Descendre"
                    type="button"
                    variant="ghost"
                  >
                    <ArrowDownIcon className="size-3.5" />
                  </Button>
                  <Button
                    aria-label="Modifier ce message"
                    onClick={() => startEdit(item)}
                    size="icon-sm"
                    title="Modifier"
                    type="button"
                    variant="ghost"
                  >
                    <PencilIcon className="size-3.5" />
                  </Button>
                  <Button
                    aria-label="Retirer de la file"
                    className="hover:text-destructive"
                    onClick={() => onRemove(item.id)}
                    size="icon-sm"
                    title="Retirer"
                    type="button"
                    variant="ghost"
                  >
                    <Trash2Icon className="size-3.5" />
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
