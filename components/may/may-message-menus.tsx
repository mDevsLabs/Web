"use client";

import {
  CheckIcon,
  ChevronDownIcon,
  CornerUpLeftIcon,
  ForwardIcon,
  Loader2Icon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  TrashIcon,
} from "@mdevs/icons";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { useMayDisplayName } from "@/hooks/use-may-display-name";
import {
  MAY_FEEDBACK_REASONS,
  type MayFeedbackRating,
  type MayFeedbackView,
} from "@/lib/may/contracts";
import { cn } from "@/lib/utils";

/**
 * Menu déroulant d'avis sur une réponse de May :
 * - Vote Bonne / Mauvaise
 * - Motifs rapides contextuels
 * - Commentaire libre optionnel
 * - Retrait possible de l'avis enregistré
 */
export function MayFeedbackMenu({
  disabled = false,
  feedback,
  onDeleteFeedback,
  onSubmitFeedback,
}: {
  disabled?: boolean;
  feedback?: MayFeedbackView | null;
  onDeleteFeedback: () => Promise<void>;
  onSubmitFeedback: (payload: {
    comment: string | null;
    rating: MayFeedbackRating;
    reasons: string[];
  }) => Promise<void>;
}) {
  const assistantName = useMayDisplayName();
  const [open, setOpen] = useState(false);
  const [selectedRating, setSelectedRating] =
    useState<MayFeedbackRating | null>(feedback?.rating ?? null);
  const [selectedReasons, setSelectedReasons] = useState<string[]>(
    feedback?.reasons ?? []
  );
  const [comment, setComment] = useState(feedback?.comment ?? "");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setSelectedRating(feedback?.rating ?? null);
      setSelectedReasons(feedback?.reasons ?? []);
      setComment(feedback?.comment ?? "");
    }
  }, [feedback, open]);

  const toggleReason = (reasonId: string) => {
    setSelectedReasons((prev) =>
      prev.includes(reasonId)
        ? prev.filter((id) => id !== reasonId)
        : [...prev, reasonId].slice(0, 5)
    );
  };

  const handleSelectRating = (nextRating: MayFeedbackRating) => {
    if (selectedRating !== nextRating) {
      setSelectedRating(nextRating);
      setSelectedReasons([]);
    }
  };

  const handleSave = async () => {
    if (!selectedRating) return;
    setBusy(true);
    try {
      await onSubmitFeedback({
        comment: comment.trim() || null,
        rating: selectedRating,
        reasons: selectedReasons,
      });
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    setBusy(true);
    try {
      await onDeleteFeedback();
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const triggerColor =
    feedback?.rating === "good"
      ? "text-success"
      : feedback?.rating === "bad"
        ? "text-destructive"
        : "text-muted-foreground hover:text-foreground";

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <Button
          aria-label={
            feedback?.rating === "good"
              ? "Avis : bonne réponse (modifier)"
              : feedback?.rating === "bad"
                ? "Avis : mauvaise réponse (modifier)"
                : "Donner son avis sur la réponse de May"
          }
          className={cn(
            "h-7 gap-0.5 px-1.5 transition-transform active:scale-95",
            triggerColor
          )}
          disabled={disabled}
          size="sm"
          title="Avis"
          type="button"
          variant="ghost"
        >
          {feedback?.rating === "bad" ? (
            <ThumbsDownIcon className="size-3.5" />
          ) : (
            <ThumbsUpIcon className="size-3.5" />
          )}
          <ChevronDownIcon className="size-3 opacity-70" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-72 space-y-3 rounded-2xl border border-border/60 bg-background/95 p-3 shadow-lg backdrop-blur-md"
        side="top"
      >
        <div className="space-y-1">
          <p className="text-xs font-semibold text-foreground">
            Avis sur cette réponse
          </p>
          <p className="text-[11px] text-muted-foreground">
            {assistantName} tient compte de vos retours pour s&apos;améliorer.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors",
              selectedRating === "good"
                ? "border-success/50 bg-success/10 text-success"
                : "border-border/60 bg-card/60 text-muted-foreground hover:border-border hover:text-foreground"
            )}
            onClick={() => handleSelectRating("good")}
            type="button"
          >
            <ThumbsUpIcon className="size-3.5" />
            Bonne
          </button>
          <button
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors",
              selectedRating === "bad"
                ? "border-destructive/50 bg-destructive/10 text-destructive"
                : "border-border/60 bg-card/60 text-muted-foreground hover:border-border hover:text-foreground"
            )}
            onClick={() => handleSelectRating("bad")}
            type="button"
          >
            <ThumbsDownIcon className="size-3.5" />
            Mauvaise
          </button>
        </div>

        {selectedRating ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              {MAY_FEEDBACK_REASONS[selectedRating].map((reason) => {
                const active = selectedReasons.includes(reason.id);
                return (
                  <button
                    className="chip cursor-pointer px-2 py-0.5 text-[11px]"
                    data-active={active ? "true" : undefined}
                    key={reason.id}
                    onClick={() => toggleReason(reason.id)}
                    type="button"
                  >
                    {reason.label}
                  </button>
                );
              })}
            </div>

            <Textarea
              className="min-h-[64px] resize-none text-xs"
              maxLength={1000}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Commentaire optionnel…"
              value={comment}
            />
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-2 pt-0.5">
          {feedback ? (
            <Button
              className="h-7 px-2 text-[11px] text-muted-foreground hover:text-destructive"
              disabled={busy}
              onClick={() => void handleRemove()}
              size="sm"
              type="button"
              variant="ghost"
            >
              <TrashIcon className="mr-1 size-3" />
              Retirer
            </Button>
          ) : (
            <span />
          )}
          <Button
            className="h-7 px-3 text-xs"
            disabled={busy || !selectedRating}
            onClick={() => void handleSave()}
            size="sm"
            type="button"
          >
            {busy ? (
              <Loader2Icon className="mr-1 size-3 animate-spin" />
            ) : (
              <CheckIcon className="mr-1 size-3" />
            )}
            Enregistrer
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Menu déroulant Répondre / Transférer pour tout message May (utilisateur ou May) :
 * - Répondre : cite/mentionne le message dans May (auto-mention supportée).
 * - Transférer vers Chat : prépare une pastille de mention amovible dans Chat.
 */
export function MayReplyForwardMenu({
  disabled = false,
  onForwardToChat,
  onReply,
}: {
  disabled?: boolean;
  onForwardToChat: () => void;
  onReply: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label="Répondre ou transférer ce message"
          className="h-7 gap-0.5 px-1.5 text-muted-foreground transition-transform hover:text-foreground active:scale-95"
          disabled={disabled}
          size="sm"
          title="Répondre / Transférer"
          type="button"
          variant="ghost"
        >
          <CornerUpLeftIcon className="size-3.5" />
          <ChevronDownIcon className="size-3 opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
          Citer ce message
        </DropdownMenuLabel>
        <DropdownMenuItem onClick={onReply}>
          <CornerUpLeftIcon className="size-4" />
          <span>Répondre</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onForwardToChat}>
          <ForwardIcon className="size-4" />
          <span>Transférer vers Chat</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
