"use client";

import { MoodHappyIcon } from "@mdevs/icons";
import { useMemo, useState } from "react";
import { MayAvatar } from "@/components/may/may-avatar";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  describeEmojiInFrench,
  MAY_QUICK_EMOJIS,
  type MayReactionView,
} from "@/lib/may/contracts";
import { cn } from "@/lib/utils";

const EXTENDED_EMOJIS = [
  "❤️",
  "😂",
  "😮",
  "😢",
  "👍",
  "👎",
  "👏",
  "🔥",
  "🎉",
  "✨",
  "🙏",
  "💡",
  "🤔",
  "🥳",
  "💪",
  "🌟",
  "😍",
  "🤯",
  "🙌",
  "💛",
  "🚀",
  "🫶",
  "😎",
  "🤝",
] as const;

type GroupedReaction = {
  emoji: string;
  hasMay: boolean;
  hasUser: boolean;
};

/**
 * Chips de réactions emoji sous un message May + sélecteur rapide/étendu.
 *
 * - Clic sur sa propre réaction : retrait.
 * - Clic sur une réaction de May : l'utilisateur pose le même emoji à son tour
 *   (jamais de retrait de celle de May).
 * - Libellés lecteurs d'écran complets en français.
 */
export function MayMessageReactionsBar({
  disabled = false,
  onToggleUserReaction,
  reactions,
}: {
  disabled?: boolean;
  onToggleUserReaction: (emoji: string, currentlyHasUser: boolean) => void;
  reactions: MayReactionView[];
}) {
  const grouped = useMemo<GroupedReaction[]>(() => {
    const map = new Map<string, GroupedReaction>();
    for (const r of reactions) {
      const existing = map.get(r.emoji) ?? {
        emoji: r.emoji,
        hasMay: false,
        hasUser: false,
      };
      if (r.actor === "may") existing.hasMay = true;
      if (r.actor === "user") existing.hasUser = true;
      map.set(r.emoji, existing);
    }
    return [...map.values()];
  }, [reactions]);

  if (grouped.length === 0) {
    return null;
  }

  return (
    <fieldset
      aria-label="Réactions au message"
      className="m-0 mt-1.5 flex flex-wrap items-center gap-1.5 border-0 p-0"
    >
      {grouped.map((group) => {
        const emojiName = describeEmojiInFrench(group.emoji);
        const ariaLabel =
          group.hasMay && group.hasUser
            ? `Vous et May avez réagi avec ${emojiName}. Cliquer pour retirer votre réaction.`
            : group.hasMay
              ? `May a réagi avec ${emojiName}. Cliquer pour réagir également.`
              : `Vous avez réagi avec ${emojiName}. Cliquer pour retirer votre réaction.`;

        const count = (group.hasMay ? 1 : 0) + (group.hasUser ? 1 : 0);

        return (
          <button
            aria-label={ariaLabel}
            aria-pressed={group.hasUser}
            className={cn(
              "inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
              group.hasUser
                ? "border-foreground/40 bg-foreground/10 text-foreground"
                : "border-border/60 bg-muted/30 text-muted-foreground hover:border-border hover:text-foreground"
            )}
            disabled={disabled}
            key={group.emoji}
            onClick={() => onToggleUserReaction(group.emoji, group.hasUser)}
            type="button"
          >
            <span aria-hidden className="text-sm leading-none">
              {group.emoji}
            </span>
            {group.hasMay ? <MayAvatar alt="" variant="reaction" /> : null}
            {count > 1 ? (
              <span className="text-[11px] font-medium tabular-nums">
                {count}
              </span>
            ) : null}
          </button>
        );
      })}
    </fieldset>
  );
}

export function MayReactionPickerButton({
  disabled = false,
  onPickEmoji,
}: {
  disabled?: boolean;
  onPickEmoji: (emoji: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const emojis = showAll ? EXTENDED_EMOJIS : MAY_QUICK_EMOJIS;

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <Button
          aria-label="Réagir avec un emoji"
          className="h-7 w-7 text-muted-foreground hover:text-foreground"
          disabled={disabled}
          size="icon-sm"
          title="Réagir"
          type="button"
          variant="ghost"
        >
          <MoodHappyIcon className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-auto max-w-[280px] rounded-2xl border border-border/60 bg-background p-2 shadow-lg"
        side="top"
      >
        <div
          aria-label="Sélectionner une réaction emoji"
          className="flex flex-wrap items-center gap-1"
          role="listbox"
        >
          {emojis.map((emoji) => (
            <button
              aria-label={`Réagir avec ${describeEmojiInFrench(emoji)}`}
              className="flex size-9 cursor-pointer items-center justify-center rounded-full text-base transition-transform hover:scale-110 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              key={emoji}
              onClick={() => {
                onPickEmoji(emoji);
                setOpen(false);
              }}
              role="option"
              type="button"
            >
              {emoji}
            </button>
          ))}
          <button
            aria-label={
              showAll ? "Afficher moins d'emojis" : "Afficher plus d'emojis"
            }
            className="flex h-9 cursor-pointer items-center justify-center rounded-full px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => setShowAll((prev) => !prev)}
            type="button"
          >
            {showAll ? "Moins" : "+"}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
