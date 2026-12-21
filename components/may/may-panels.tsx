"use client";

import {
  CalendarIcon,
  PinIcon,
  SearchIcon,
  StarIcon,
  TrashIcon,
  Volume2Icon,
  XIcon,
} from "@mdevs/icons";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VoiceSettingsPanel } from "@/components/voice/voice-settings-panel";
import { cn } from "@/lib/utils";

type SearchHit = {
  createdAt: string;
  excerpt: string;
  messageId: string;
  role: string;
};

type PinItem = {
  createdAt: string;
  excerpt: string;
  id: string;
  kind: "pin" | "favorite";
  messageCreatedAt: string;
  messageId: string;
  role: string;
};

function highlightMatch(text: string, query: string) {
  const clean = query.trim();
  if (!clean) return text;
  const idx = text.toLowerCase().indexOf(clean.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded bg-foreground/15 px-0.5 text-foreground">
        {text.slice(idx, idx + clean.length)}
      </mark>
      {text.slice(idx + clean.length)}
    </>
  );
}

/**
 * Panneau latéral (Desktop/Web) ou plein écran (mobile) de recherche dans le
 * fil May, saut à une date et gestion des épingles / favoris.
 */
export function MaySidePanel({
  assistantName = "May",
  mode,
  onClose,
  onJumpToDate,
  onJumpToMessage,
  onUnpin,
}: {
  assistantName?: string;
  mode: "search" | "pins" | "voice" | null;
  onClose: () => void;
  onJumpToDate: (date: string) => void;
  onJumpToMessage: (messageId: string) => void;
  onUnpin: (messageId: string, kind: "pin" | "favorite") => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [searching, setSearching] = useState(false);
  const [jumpDate, setJumpDate] = useState("");

  const [pins, setPins] = useState<PinItem[]>([]);
  const [loadingPins, setLoadingPins] = useState(false);

  const runSearch = useCallback(async (q: string, cursor?: string | null) => {
    const clean = q.trim();
    if (!clean) {
      setHits([]);
      setHasMore(false);
      setNextCursor(null);
      return;
    }
    setSearching(true);
    try {
      const params = new URLSearchParams({ q: clean });
      if (cursor) params.set("cursor", cursor);
      const res = await fetch(`/api/may/messages/search?${params.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        hasMore: boolean;
        nextCursor: string | null;
        results: SearchHit[];
      };
      setHits((prev) => (cursor ? [...prev, ...data.results] : data.results));
      setHasMore(data.hasMore);
      setNextCursor(data.nextCursor);
    } finally {
      setSearching(false);
    }
  }, []);

  const loadPins = useCallback(async () => {
    setLoadingPins(true);
    try {
      const res = await fetch("/api/may/pins");
      if (!res.ok) return;
      const data = (await res.json()) as { items: PinItem[] };
      setPins(data.items ?? []);
    } finally {
      setLoadingPins(false);
    }
  }, []);

  useEffect(() => {
    if (mode === "pins") {
      void loadPins();
    }
  }, [loadPins, mode]);

  const filteredPins = pins;

  return (
    <AnimatePresence>
      {mode ? (
        <motion.aside
          animate={{ opacity: 1, x: 0 }}
          aria-label={
            mode === "search"
              ? `Rechercher dans le fil ${assistantName}`
              : mode === "voice"
                ? `Paramètres mAI Voice de ${assistantName}`
                : `Épingles et favoris ${assistantName}`
          }
          className="fixed inset-0 z-40 flex flex-col bg-background/98 backdrop-blur-md md:static md:inset-auto md:w-80 md:shrink-0 md:border-l md:border-border/50 lg:w-96"
          exit={{ opacity: 0, x: 24 }}
          initial={{ opacity: 0, x: 24 }}
          key="may-side-panel"
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-border/50 px-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              {mode === "search" ? (
                <>
                  <SearchIcon className="size-4" />
                  <span>Rechercher dans le fil</span>
                </>
              ) : mode === "voice" ? (
                <>
                  <Volume2Icon className="size-4" />
                  <span>mAI Voice &amp; Appel</span>
                </>
              ) : (
                <>
                  <PinIcon className="size-4" />
                  <span>Épingles &amp; favoris</span>
                </>
              )}
            </div>
            <Button
              aria-label="Fermer le panneau"
              className="transition-transform active:scale-90"
              onClick={onClose}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <XIcon className="size-4" />
            </Button>
          </div>

          <AnimatePresence mode="wait">
            {mode === "voice" ? (
              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4"
                exit={{ opacity: 0, y: -4 }}
                initial={{ opacity: 0, y: 4 }}
                key="panel-voice"
                transition={{ duration: 0.16 }}
              >
                <p className="mb-4 text-xs text-muted-foreground">
                  Réglez la voix, la vitesse, le moteur audio local 0 € et la
                  détection d'interruption pour vos appels avec {assistantName}{" "}
                  et mAI.
                </p>
                <VoiceSettingsPanel compact />
              </motion.div>
            ) : mode === "search" ? (
              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="flex min-h-0 flex-1 flex-col p-4"
                exit={{ opacity: 0, y: -4 }}
                initial={{ opacity: 0, y: 4 }}
                key="panel-search"
                transition={{ duration: 0.16 }}
              >
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runSearch(query);
                  }}
                >
                  <div className="relative flex-1">
                    <Input
                      aria-label="Rechercher un mot ou une phrase"
                      className="field-input w-full pr-7 text-sm"
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Rechercher dans tout le fil…"
                      value={query}
                    />
                    {query ? (
                      <button
                        aria-label="Effacer la recherche"
                        className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          setQuery("");
                          setHits([]);
                          setHasMore(false);
                          setNextCursor(null);
                        }}
                        type="button"
                      >
                        <XIcon className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <Button disabled={searching} size="sm" type="submit">
                    Chercher
                  </Button>
                </form>

                <div className="mt-3 flex items-center gap-2 border-b border-border/50 pb-3">
                  <CalendarIcon className="size-4 shrink-0 text-muted-foreground" />
                  <Input
                    aria-label="Aller à une date"
                    className="h-8 flex-1 text-xs"
                    onChange={(e) => setJumpDate(e.target.value)}
                    type="date"
                    value={jumpDate}
                  />
                  <Button
                    disabled={!jumpDate}
                    onClick={() => {
                      if (jumpDate) onJumpToDate(jumpDate);
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Aller
                  </Button>
                </div>

                <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-0.5">
                  {searching && hits.length === 0 ? (
                    <div className="space-y-2 py-2">
                      <div className="h-16 animate-pulse rounded-xl bg-muted/40" />
                      <div className="h-16 animate-pulse rounded-xl bg-muted/30" />
                    </div>
                  ) : hits.length === 0 && query.trim() ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      Aucun résultat pour « {query.trim()} ».
                    </p>
                  ) : (
                    hits.map((hit) => (
                      <button
                        className="w-full cursor-pointer rounded-xl border border-border/50 bg-card/60 p-3 text-left transition-all duration-150 hover:border-border hover:bg-muted/40 hover:shadow-2xs active:scale-[0.99]"
                        key={hit.messageId}
                        onClick={() => onJumpToMessage(hit.messageId)}
                        type="button"
                      >
                        <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                          <span className="font-medium text-foreground">
                            {hit.role === "user" ? "Vous" : assistantName}
                          </span>
                          <span>
                            {new Date(hit.createdAt).toLocaleDateString(
                              "fr-FR",
                              {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              }
                            )}
                          </span>
                        </div>
                        <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                          {highlightMatch(hit.excerpt, query)}
                        </p>
                      </button>
                    ))
                  )}

                  {hasMore && nextCursor ? (
                    <Button
                      className="w-full"
                      disabled={searching}
                      onClick={() => void runSearch(query, nextCursor)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      Charger plus de résultats
                    </Button>
                  ) : null}
                </div>
              </motion.div>
            ) : (
              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="flex min-h-0 flex-1 flex-col p-4"
                exit={{ opacity: 0, y: -4 }}
                initial={{ opacity: 0, y: 4 }}
                key="panel-pins"
                transition={{ duration: 0.16 }}
              >
                <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
                  {loadingPins ? (
                    <div className="space-y-2 py-2">
                      <div className="h-16 animate-pulse rounded-xl bg-muted/40" />
                      <div className="h-16 animate-pulse rounded-xl bg-muted/30" />
                    </div>
                  ) : filteredPins.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      Aucun favori enregistré pour le moment.
                    </p>
                  ) : (
                    filteredPins.map((item) => (
                      <div
                        className="rounded-xl border border-border/50 bg-card/60 p-3 transition-all duration-150 hover:border-border hover:bg-muted/30"
                        key={item.id}
                      >
                        <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span className="inline-flex items-center gap-1 font-medium text-foreground">
                            <StarIcon className="size-3 text-warning" />
                            {item.role === "user" ? "Vous" : assistantName}
                          </span>
                          <div className="flex items-center gap-1">
                            <span>
                              {new Date(
                                item.messageCreatedAt
                              ).toLocaleDateString("fr-FR")}
                            </span>
                            <button
                              aria-label="Retirer"
                              className="cursor-pointer rounded p-1 text-muted-foreground transition-colors hover:text-destructive"
                              onClick={async () => {
                                await onUnpin(item.messageId, item.kind);
                                setPins((prev) =>
                                  prev.filter((p) => p.id !== item.id)
                                );
                              }}
                              type="button"
                            >
                              <TrashIcon className="size-3" />
                            </button>
                          </div>
                        </div>
                        <button
                          className={cn(
                            "w-full cursor-pointer text-left text-xs leading-relaxed text-muted-foreground transition-colors hover:text-foreground"
                          )}
                          onClick={() => onJumpToMessage(item.messageId)}
                          type="button"
                        >
                          {item.excerpt || "Message multimédia"}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.aside>
      ) : null}
    </AnimatePresence>
  );
}
