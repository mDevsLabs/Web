"use client";

import { ListChecksIcon, RotateCwIcon, SparklesIcon } from "@mdevs/icons";
import { AnimatePresence, motion } from "framer-motion";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useActiveChat } from "@/hooks/use-active-chat";
import {
  AGENT_CATEGORY_LABELS,
  AGENT_HOME_SUGGESTIONS,
  AGENT_SUGGESTION_CATEGORIES,
  type HomeSuggestionItem,
  PLAN_CATEGORY_LABELS,
  PLAN_HOME_SUGGESTIONS,
  PLAN_SUGGESTION_CATEGORIES,
} from "@/lib/agent/home-suggestions";

type AnySuggestion = HomeSuggestionItem<string>;

function selectBalancedItems(
  pool: readonly AnySuggestion[],
  category: string,
  count = 4
): AnySuggestion[] {
  const filtered =
    category === "all"
      ? pool
      : pool.filter((item) => item.category === category);
  if (category !== "all" || filtered.length <= count) {
    return filtered.slice(0, count);
  }
  const picked: AnySuggestion[] = [];
  const seen = new Set<string>();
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

function rotateItems(
  pool: readonly AnySuggestion[],
  category: string,
  excludeIds: readonly string[],
  count = 4
): AnySuggestion[] {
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

function PureAgentHomeSuggestions({ mode }: { mode: "agent" | "plan" }) {
  const { setInput } = useActiveChat();
  const [category, setCategory] = useState<string>("all");
  const [isRotating, setIsRotating] = useState(false);

  const isPlan = mode === "plan";

  const categories = useMemo(
    () => (isPlan ? PLAN_SUGGESTION_CATEGORIES : AGENT_SUGGESTION_CATEGORIES),
    [isPlan]
  );

  const catalog = useMemo<readonly AnySuggestion[]>(
    () => (isPlan ? PLAN_HOME_SUGGESTIONS : AGENT_HOME_SUGGESTIONS),
    [isPlan]
  );

  const categoryLabels = useMemo<Record<string, string>>(
    () => (isPlan ? PLAN_CATEGORY_LABELS : AGENT_CATEGORY_LABELS),
    [isPlan]
  );

  const [displayedList, setDisplayedList] = useState<AnySuggestion[]>(() =>
    selectBalancedItems(
      isPlan ? PLAN_HOME_SUGGESTIONS : AGENT_HOME_SUGGESTIONS,
      "all",
      4
    )
  );

  // Réinitialise la catégorie et la grille lors du passage Agent ⇄ Plan.
  useEffect(() => {
    setCategory("all");
    setDisplayedList(selectBalancedItems(catalog, "all", 4));
  }, [catalog]);

  useEffect(() => {
    setDisplayedList(selectBalancedItems(catalog, category, 4));
  }, [catalog, category]);

  const handleRefresh = useCallback(() => {
    setIsRotating(true);
    setDisplayedList((current) =>
      rotateItems(
        catalog,
        category,
        current.map((item) => item.id),
        4
      )
    );
    window.setTimeout(() => setIsRotating(false), 320);
  }, [catalog, category]);

  const handlePick = useCallback(
    (prompt: string) => {
      setInput(prompt);
      window.requestAnimationFrame(() => {
        const textarea = document.querySelector<HTMLTextAreaElement>(
          '[data-testid="agent-composer-input"]'
        );
        if (!textarea) {
          return;
        }
        textarea.focus();
        textarea.style.height = "auto";
        textarea.style.height = `${Math.min(textarea.scrollHeight, 320)}px`;
        const end = prompt.length;
        textarea.setSelectionRange(end, end);
      });
    },
    [setInput]
  );

  const HeaderIcon = isPlan ? ListChecksIcon : SparklesIcon;

  return (
    <div
      className="flex w-full flex-col gap-2.5"
      data-testid={`${mode}-home-suggestions`}
    >
      <div className="flex flex-wrap items-center gap-1.5 px-1">
        <div className="mr-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground/90">
          <HeaderIcon className="size-3.5" />
          <span>{isPlan ? "Idées de plans" : "Missions suggérées"}</span>
        </div>

        <fieldset className="m-0 flex flex-wrap items-center gap-1 border-0 p-0">
          <legend className="sr-only">Filtrer les suggestions par thème</legend>
          {categories.map((cat) => {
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
          className="ml-auto flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground/70 transition-colors hover:bg-muted/40 hover:text-foreground"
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

      <div className="flex w-full gap-2.5 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible no-scrollbar snap-x snap-mandatory sm:snap-none scroll-px-2">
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
              <button
                className="flex h-full min-h-[68px] w-full cursor-pointer flex-col items-start justify-between gap-1 rounded-xl border border-border/50 bg-card/55 px-3.5 py-2.5 text-left text-muted-foreground backdrop-blur-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-border/80 hover:bg-card/85 hover:text-foreground hover:shadow-[var(--shadow-card)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border active:scale-[0.98]"
                data-testid={`${mode}-suggestion-${item.id}`}
                onClick={() => handlePick(item.prompt)}
                type="button"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="line-clamp-1 text-xs font-semibold text-foreground">
                    {item.title}
                  </span>
                  <span className="shrink-0 rounded-full border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {categoryLabels[item.category] ?? item.category}
                  </span>
                </div>
                <span className="line-clamp-2 text-[12px] leading-snug text-muted-foreground">
                  {item.prompt}
                </span>
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

export const AgentHomeSuggestions = memo(PureAgentHomeSuggestions);
