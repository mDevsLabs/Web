"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { RotateCwIcon, SparklesIcon } from "@mdevs/icons";
import { AnimatePresence, motion } from "framer-motion";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useSettings } from "@/hooks/use-settings";
import { markInFlightChat } from "@/lib/chat/in-flight";
import {
  CHAT_HOME_SUGGESTIONS,
  type ChatSuggestionCategory,
} from "@/lib/constants";
import trendingSuggestions from "@/lib/search/trending-suggestions.json";
import type { TrendItem } from "@/lib/search/trends";
import type { ChatMessage } from "@/lib/types";
import { Suggestion } from "../ai-elements/suggestion";
import type { VisibilityType } from "./visibility-selector";

type SuggestedActionsProps = {
  chatId: string;
  sendMessage: UseChatHelpers<ChatMessage>["sendMessage"];
  selectedVisibilityType: VisibilityType;
};

type CategoryFilter = "all" | ChatSuggestionCategory;

type DisplaySuggestion = {
  id: string;
  title: string;
  prompt: string;
  category: ChatSuggestionCategory;
  badge?: "Tendance" | "Récent";
};

const RECENT_CHAT_PROMPTS_KEY = "mai.chat.recent-prompts";
const MAX_RECENT_LOCAL = 4;

const CATEGORIES: readonly { id: CategoryFilter; label: string }[] = [
  { id: "all", label: "Tout" },
  { id: "tendances", label: "Tendances" },
  { id: "redaction", label: "Rédiger" },
  { id: "analyse", label: "Analyser" },
  { id: "code", label: "Coder" },
  { id: "creation", label: "Créer" },
];

const CATEGORY_LABELS: Record<ChatSuggestionCategory, string> = {
  analyse: "Analyse",
  code: "Code",
  creation: "Création",
  redaction: "Rédaction",
  tendances: "Tendance",
};

const TREND_CHAT_ITEMS: readonly DisplaySuggestion[] = (
  trendingSuggestions.items as TrendItem[]
)
  .slice(0, 6)
  .map((trend) => ({
    badge: "Tendance",
    category: "tendances",
    id: `trend-${trend.id}`,
    prompt: `Fais une synthèse structurée et à jour sur : ${trend.query}`,
    title: trend.title,
  }));

function readRecentLocalPrompts(): DisplaySuggestion[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(RECENT_CHAT_PROMPTS_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter(
        (entry): entry is string =>
          typeof entry === "string" && entry.trim().length >= 8
      )
      .slice(0, 2)
      .map((prompt, idx) => ({
        badge: "Récent" as const,
        category: "tendances" as const,
        id: `local-recent-${idx}`,
        prompt: prompt.trim(),
        title:
          prompt.trim().length > 36
            ? `${prompt.trim().slice(0, 33).trimEnd()}…`
            : prompt.trim(),
      }));
  } catch {
    return [];
  }
}

function saveRecentLocalPrompt(prompt: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const clean = prompt.trim();
  if (clean.length < 8) {
    return;
  }
  try {
    const raw = window.localStorage.getItem(RECENT_CHAT_PROMPTS_KEY);
    const existing = raw ? (JSON.parse(raw) as unknown) : [];
    const list = Array.isArray(existing)
      ? existing.filter((item): item is string => typeof item === "string")
      : [];
    const deduped = [
      clean,
      ...list.filter(
        (item) => item.toLocaleLowerCase() !== clean.toLocaleLowerCase()
      ),
    ].slice(0, MAX_RECENT_LOCAL);
    window.localStorage.setItem(
      RECENT_CHAT_PROMPTS_KEY,
      JSON.stringify(deduped)
    );
  } catch {
    // Stockage local optionnel (navigation privée, quota plein) : ignoré sans erreur.
  }
}

function selectInitialChatItems(
  pool: readonly DisplaySuggestion[],
  category: CategoryFilter,
  count = 4
): DisplaySuggestion[] {
  const filtered =
    category === "all"
      ? pool
      : pool.filter((item) => item.category === category);
  if (category !== "all" || filtered.length <= count) {
    return filtered.slice(0, count);
  }
  const picked: DisplaySuggestion[] = [];
  const seen = new Set<ChatSuggestionCategory>();
  for (const item of filtered) {
    if (!seen.has(item.category)) {
      picked.push(item);
      seen.add(item.category);
      if (picked.length === count) {
        return picked;
      }
    }
  }
  const ids = new Set(picked.map((p) => p.id));
  for (const item of filtered) {
    if (!ids.has(item.id)) {
      picked.push(item);
      if (picked.length === count) {
        break;
      }
    }
  }
  return picked;
}

function rotateChatItems(
  pool: readonly DisplaySuggestion[],
  category: CategoryFilter,
  excludeIds: readonly string[],
  count = 4
): DisplaySuggestion[] {
  const filtered =
    category === "all"
      ? pool
      : pool.filter((item) => item.category === category);
  if (filtered.length <= count) {
    return [...filtered];
  }
  const excluded = new Set(excludeIds);
  const candidates = filtered.filter((item) => !excluded.has(item.id));
  const source = [...(candidates.length >= count ? candidates : filtered)];
  for (let i = source.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = source[i];
    const target = source[j];
    if (current !== undefined && target !== undefined) {
      source[i] = target;
      source[j] = current;
    }
  }
  return source.slice(0, count);
}

function PureSuggestedActions({ chatId, sendMessage }: SuggestedActionsProps) {
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [localRecent, setLocalRecent] = useState<DisplaySuggestion[]>([]);
  const [isRotating, setIsRotating] = useState(false);

  const baseCatalog = useMemo<DisplaySuggestion[]>(() => {
    const staticItems: DisplaySuggestion[] = CHAT_HOME_SUGGESTIONS.map(
      (item) => ({
        category: item.category,
        id: item.id,
        prompt: item.prompt,
        title: item.title,
      })
    );
    const merged = [...TREND_CHAT_ITEMS, ...staticItems];
    if (localRecent.length === 0) {
      return merged;
    }
    const existingPrompts = new Set(
      merged.map((m) => m.prompt.toLocaleLowerCase())
    );
    const extraRecent = localRecent.filter(
      (r) => !existingPrompts.has(r.prompt.toLocaleLowerCase())
    );
    return [...extraRecent, ...merged];
  }, [localRecent]);

  // Initialisation déterministe identique SSR/client avant le montage.
  const [displayedList, setDisplayedList] = useState<DisplaySuggestion[]>(() =>
    selectInitialChatItems(
      [
        ...TREND_CHAT_ITEMS,
        ...CHAT_HOME_SUGGESTIONS.map((item) => ({
          category: item.category,
          id: item.id,
          prompt: item.prompt,
          title: item.title,
        })),
      ],
      "all",
      4
    )
  );

  const { data: costSettings } = useSettings();
  const quotaKnown = Boolean(costSettings?.aiUsage);
  const costAiUsed = quotaKnown ? (costSettings?.aiUsage?.tokensUsed ?? 0) : 0;
  const costAiLimit = quotaKnown ? (costSettings?.aiUsage?.limit ?? 0) : 0;
  const isQuotaExhausted =
    quotaKnown && costAiLimit > 0 && costAiUsed >= costAiLimit;

  useEffect(() => {
    setLocalRecent(readRecentLocalPrompts());
  }, []);

  useEffect(() => {
    setDisplayedList(selectInitialChatItems(baseCatalog, category, 4));
  }, [baseCatalog, category]);

  const handleRefresh = useCallback(() => {
    setIsRotating(true);
    setDisplayedList((prev) =>
      rotateChatItems(
        baseCatalog,
        category,
        prev.map((item) => item.id),
        4
      )
    );
    setTimeout(() => setIsRotating(false), 400);
  }, [baseCatalog, category]);

  const handleSuggestionClick = useCallback(
    (suggestion: string) => {
      if (isQuotaExhausted) {
        toast.error(
          "Votre limite hebdomadaire d'usage mAI est atteinte (100%). Mettez à niveau votre forfait pour continuer !"
        );
        return;
      }
      saveRecentLocalPrompt(suggestion);
      markInFlightChat(chatId);
      window.history.pushState(
        {},
        "",
        `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/chat/${chatId}`
      );
      sendMessage({
        parts: [{ text: suggestion, type: "text" }],
        role: "user",
      });
    },
    [chatId, sendMessage, isQuotaExhausted]
  );

  return (
    <div
      className="flex flex-col gap-2.5 w-full"
      data-testid="suggested-actions"
    >
      <div className="flex flex-wrap items-center gap-1.5 px-1">
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground/90 mr-1">
          <SparklesIcon className="size-3.5" />
          <span>Tendances & pistes</span>
        </div>

        <fieldset className="m-0 flex flex-wrap items-center gap-1 border-0 p-0">
          <legend className="sr-only">Filtrer les suggestions par thème</legend>
          {CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                aria-pressed={active}
                className="chip cursor-pointer px-2 py-0.5 text-[11px]"
                data-active={active ? "true" : undefined}
                key={cat.id}
                onClick={() => setCategory(cat.id)}
                type="button"
              >
                {cat.label}
              </button>
            );
          })}
        </fieldset>

        <button
          className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground/70 hover:text-foreground transition-colors px-2 py-1 rounded-md hover:bg-muted/40 cursor-pointer"
          onClick={handleRefresh}
          title="Nouvelles suggestions"
          type="button"
        >
          <RotateCwIcon
            className={`size-3 transition-transform ${isRotating ? "animate-spin" : ""}`}
          />
          <span>Actualiser</span>
        </button>
      </div>

      <div className="flex w-full gap-2.5 overflow-x-auto pb-2 sm:grid sm:grid-cols-2 sm:overflow-visible no-scrollbar snap-x snap-mandatory sm:snap-none scroll-px-2">
        <AnimatePresence mode="popLayout">
          {displayedList.map((item, index) => (
            <motion.div
              animate={{ opacity: 1, scale: 1, y: 0 }}
              className="min-w-[220px] max-w-[280px] shrink-0 snap-start sm:min-w-0 sm:max-w-none sm:shrink"
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              initial={{ opacity: 0, scale: 0.98, y: 8 }}
              key={item.id}
              transition={{
                delay: 0.04 * index,
                duration: 0.25,
                ease: "easeOut",
              }}
            >
              <Suggestion
                className="h-full w-full min-h-[68px] flex flex-col items-start justify-between gap-1 whitespace-normal rounded-xl border border-border/50 bg-card/55 backdrop-blur-xs px-3.5 py-2.5 text-left text-muted-foreground transition-all duration-200 hover:-translate-y-0.5 hover:bg-card/85 hover:text-foreground hover:border-border/80 hover:shadow-[var(--shadow-card)] active:scale-[0.98]"
                onClick={handleSuggestionClick}
                suggestion={item.prompt}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground line-clamp-1">
                    {item.title}
                  </span>
                  <span
                    className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                      item.badge === "Récent"
                        ? "border-warning/30 bg-warning/10 text-warning"
                        : item.badge === "Tendance"
                          ? "border-info/30 bg-info/10 text-info"
                          : "border-border/60 bg-muted/40 text-muted-foreground"
                    }`}
                  >
                    {item.badge ?? CATEGORY_LABELS[item.category]}
                  </span>
                </div>
                <span className="text-[12px] leading-snug text-muted-foreground line-clamp-2">
                  {item.prompt}
                </span>
              </Suggestion>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

export const SuggestedActions = memo(
  PureSuggestedActions,
  (prevProps, nextProps) => {
    if (prevProps.chatId !== nextProps.chatId) {
      return false;
    }
    if (prevProps.selectedVisibilityType !== nextProps.selectedVisibilityType) {
      return false;
    }

    return true;
  }
);
