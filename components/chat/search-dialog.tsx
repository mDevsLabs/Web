"use client";

import {
  ClockIcon,
  FileIcon,
  FolderKanbanIcon,
  GlobeIcon,
  HistoryIcon,
  MessageSquareIcon,
  MusicIcon,
  SearchIcon,
  SettingsIcon,
  SparklesIcon,
  Trash2Icon,
  XIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useQuickSearch } from "@/hooks/use-quick-search";
import { countQuickSearchResults } from "@/lib/chat/quick-search";
import { MAI_PENDING_ATTACHMENT_KEY } from "@/lib/constants";
import {
  parseInternalSearchOperators,
  SEARCH_SOURCE_LABELS,
  type SearchHit,
  type SearchIndexResponse,
  type SearchSourceKey,
} from "@/lib/search/types";
import { cn } from "@/lib/utils";

type SearchFilter =
  "all" | "chats" | "messages" | "projects" | "files" | "music" | "tools";

const FILTER_ORDER: readonly SearchFilter[] = [
  "all",
  "chats",
  "messages",
  "projects",
  "files",
  "music",
  "tools",
];

const FILTER_TO_SOURCES: Record<SearchFilter, SearchSourceKey[] | undefined> = {
  all: undefined,
  chats: ["chat"],
  files: ["file", "doc", "image", "audio"],
  messages: ["message"],
  music: ["music"],
  projects: ["project"],
  tools: [
    "skill",
    "plugin",
    "mcp",
    "bot",
    "command",
    "memory",
    "planning",
    "alert",
    "device",
    "settings",
    "quizzly",
    "vibe",
    "site",
    "model",
    "page",
  ],
};

const RECENT_STORAGE_KEY = "mai.quick-search.recent.v1";
const MAX_RECENT_QUERIES = 6;
const SEARCH_LIMIT = 10;

const QUICK_SHORTCUTS = [
  { href: "/music", icon: MusicIcon, label: "mAI Music", meta: "Application" },
  {
    href: "/tools",
    icon: SparklesIcon,
    label: "Outils & Plugins",
    meta: "Catalogue",
  },
  {
    href: "/projects",
    icon: FolderKanbanIcon,
    label: "Mes Projets",
    meta: "Espace",
  },
  {
    href: "/settings",
    icon: SettingsIcon,
    label: "Paramètres",
    meta: "Compte",
  },
] as const;

function readRecentQueries(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed
          .filter(
            (v): v is string => typeof v === "string" && v.trim().length >= 2
          )
          .slice(0, MAX_RECENT_QUERIES)
      : [];
  } catch {
    return [];
  }
}

function HighlightText({ text, query }: { query: string; text: string }) {
  const parts = useMemo(() => {
    const terms = query
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 2)
      .slice(0, 4);
    if (terms.length === 0) return [text];
    const escaped = terms
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");
    const regex = new RegExp(`(${escaped})`, "gi");
    return text.split(regex);
  }, [text, query]);

  if (parts.length <= 1) return <>{text}</>;
  const loweredTerms = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  return (
    <>
      {parts.map((part, idx) =>
        loweredTerms.includes(part.toLowerCase()) ? (
          <mark
            className="rounded-xs bg-foreground/12 px-0.5 font-semibold text-foreground"
            key={`${idx}-${part}`}
          >
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  );
}

export function SearchDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SearchFilter>("all");
  const [recentQueries, setRecentQueries] = useState<string[]>([]);

  useEffect(() => {
    if (open) {
      setRecentQueries(readRecentQueries());
    }
  }, [open]);

  const parsedInput = useMemo(
    () => parseInternalSearchOperators(query),
    [query]
  );

  const effectiveSources = useMemo(() => {
    if (parsedInput.sources.length > 0) {
      return parsedInput.sources;
    }
    return FILTER_TO_SOURCES[filter];
  }, [filter, parsedInput.sources]);

  const { data, error, loading, retry, retrying } =
    useQuickSearch<SearchIndexResponse>(
      parsedInput.query,
      open,
      SEARCH_LIMIT,
      effectiveSources
    );

  const persistRecentQuery = useCallback((value: string) => {
    const cleaned = value.trim();
    if (cleaned.length < 2 || typeof window === "undefined") return;
    setRecentQueries((prev) => {
      const next = [cleaned, ...prev.filter((q) => q !== cleaned)].slice(
        0,
        MAX_RECENT_QUERIES
      );
      try {
        window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignorer si le stockage local est indisponible.
      }
      return next;
    });
  }, []);

  const clearRecentQueries = useCallback(() => {
    setRecentQueries([]);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(RECENT_STORAGE_KEY);
      } catch {
        // Ignorer.
      }
    }
  }, []);

  const grouped = useMemo(() => {
    const hits = data?.hits ?? [];
    const chats: SearchHit[] = [];
    const messages: SearchHit[] = [];
    const projects: SearchHit[] = [];
    const files: SearchHit[] = [];
    const music: SearchHit[] = [];
    const tools: SearchHit[] = [];

    for (const hit of hits) {
      if (hit.source === "chat") {
        chats.push(hit);
      } else if (hit.source === "message") {
        messages.push(hit);
      } else if (hit.source === "project") {
        projects.push(hit);
      } else if (hit.source === "music") {
        music.push(hit);
      } else if (
        hit.source === "file" ||
        hit.source === "doc" ||
        hit.source === "image" ||
        hit.source === "audio"
      ) {
        files.push(hit);
      } else {
        tools.push(hit);
      }
    }

    return { chats, files, messages, music, projects, tools };
  }, [data]);

  useEffect(() => {
    const handleOpen = () => setOpen(true);
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("open-search-dialog", handleOpen);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("open-search-dialog", handleOpen);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleSelectHit = (hit: SearchHit) => {
    persistRecentQuery(query);
    setOpen(false);
    if (hit.pendingPrompt) {
      try {
        localStorage.setItem(MAI_PENDING_ATTACHMENT_KEY, hit.pendingPrompt);
      } catch {
        // Stockage indisponible : on navigue tout de même.
      }
    }
    if (hit.external) {
      window.open(hit.href, "_blank", "noopener,noreferrer");
      return;
    }
    router.push(hit.href);
  };

  const hasOperatorScope = parsedInput.sources.length > 0;
  const showChats = hasOperatorScope || filter === "all" || filter === "chats";
  const showMessages =
    hasOperatorScope || filter === "all" || filter === "messages";
  const showProjects =
    hasOperatorScope || filter === "all" || filter === "projects";
  const showFiles = hasOperatorScope || filter === "all" || filter === "files";
  const showMusic = hasOperatorScope || filter === "all" || filter === "music";
  const showTools = hasOperatorScope || filter === "all" || filter === "tools";

  const coreCount = countQuickSearchResults(
    {
      chats: grouped.chats,
      files: grouped.files,
      messages: grouped.messages,
      projects: grouped.projects,
    },
    filter === "tools" || filter === "music" ? "all" : filter
  );
  const totalResults =
    countQuickSearchResults(
      {
        chats: grouped.chats,
        files: grouped.files,
        messages: grouped.messages,
        projects: grouped.projects,
      },
      "all"
    ) +
    grouped.music.length +
    grouped.tools.length;
  const visibleResults = hasOperatorScope
    ? totalResults
    : filter === "all"
      ? totalResults
      : filter === "tools"
        ? grouped.tools.length
        : filter === "music"
          ? grouped.music.length
          : coreCount;

  const hasAny = totalResults > 0;
  const isSaturated = Boolean(data?.nextOffset);
  const effectiveTextQuery = parsedInput.query;

  const cycleFilter = (direction: 1 | -1) => {
    const idx = FILTER_ORDER.indexOf(filter);
    const next =
      FILTER_ORDER[
        (idx + direction + FILTER_ORDER.length) % FILTER_ORDER.length
      ];
    setFilter(next);
  };

  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
        showCloseButton={false}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Rechercher dans mon compte</DialogTitle>
          <DialogDescription>
            Rechercher discussions, messages, projets, fichiers, mAI Music,
            paramètres, skills et outils de votre compte.
          </DialogDescription>
        </DialogHeader>
        <Command
          className="min-h-0"
          onKeyDown={(e) => {
            if (e.key === "Tab") {
              e.preventDefault();
              cycleFilter(e.shiftKey ? -1 : 1);
            }
          }}
          shouldFilter={false}
        >
          <div className="flex flex-col border-b border-border/60">
            <CommandInput
              aria-label="Rechercher dans mon compte"
              className="pr-14"
              onValueChange={setQuery}
              placeholder="Rechercher partout (ex. in:music lofi, in:chat bilan, thème…)"
              value={query}
            />
            {hasOperatorScope ? (
              <div className="flex flex-wrap items-center gap-1.5 bg-muted/25 px-3 py-1.5 text-[11px] text-muted-foreground">
                <span>Filtre opérateur :</span>
                {parsedInput.sources.map((src) => (
                  <span
                    className="chip py-0.5 text-[10.5px]"
                    data-active="true"
                    data-static="true"
                    key={src}
                  >
                    {SEARCH_SOURCE_LABELS[src]}
                  </span>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 overflow-x-auto bg-muted/20 px-3 py-1.5 text-xs no-scrollbar">
                {(
                  [
                    { count: totalResults, id: "all", label: "Tous" },
                    {
                      count: grouped.chats.length,
                      icon: MessageSquareIcon,
                      id: "chats",
                      label: "Discussions",
                    },
                    {
                      count: grouped.messages.length,
                      icon: ClockIcon,
                      id: "messages",
                      label: "Messages",
                    },
                    {
                      count: grouped.music.length,
                      icon: MusicIcon,
                      id: "music",
                      label: "Music",
                    },
                    {
                      count: grouped.projects.length,
                      icon: FolderKanbanIcon,
                      id: "projects",
                      label: "Projets",
                    },
                    {
                      count: grouped.files.length,
                      icon: FileIcon,
                      id: "files",
                      label: "Fichiers",
                    },
                    {
                      count: grouped.tools.length,
                      icon: SparklesIcon,
                      id: "tools",
                      label: "Outils & apps",
                    },
                  ] as Array<{
                    count: number;
                    icon?: React.ComponentType<{ className?: string }>;
                    id: SearchFilter;
                    label: string;
                  }>
                ).map((item) => {
                  const Icon = item.icon;
                  const active = filter === item.id;
                  return (
                    <button
                      aria-pressed={active}
                      className={cn(
                        "flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition",
                        active
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                      key={item.id}
                      onClick={() => setFilter(item.id)}
                      type="button"
                    >
                      {Icon ? <Icon className="size-3" /> : null}
                      <span>
                        {item.label}
                        {item.count > 0 ? ` (${item.count})` : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <CommandList className="min-h-0 max-h-[60dvh] flex-1">
            {!visibleResults &&
              effectiveTextQuery.length >= 2 &&
              !loading &&
              !error && (
                <CommandEmpty>
                  Aucun résultat{" "}
                  {filter === "all" && !hasOperatorScope
                    ? ""
                    : "dans cette catégorie "}
                  pour « {effectiveTextQuery} »
                </CommandEmpty>
              )}
            {error && (
              <div
                className="flex flex-col items-center gap-2 p-6 text-center text-sm"
                role="alert"
              >
                <p className="text-destructive">
                  Impossible de charger les résultats.
                </p>
                <Button
                  disabled={retrying}
                  onClick={() => void retry()}
                  size="sm"
                  variant="outline"
                >
                  Réessayer
                </Button>
              </div>
            )}
            {!hasAny && effectiveTextQuery.length < 2 && (
              <div className="space-y-3 p-3">
                {recentQueries.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                        <HistoryIcon className="size-3" />
                        Recherches récentes
                      </span>
                      <button
                        className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                        onClick={clearRecentQueries}
                        type="button"
                      >
                        <Trash2Icon className="size-3" />
                        Effacer
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 px-1">
                      {recentQueries.map((recent) => (
                        <button
                          className="chip text-xs"
                          key={recent}
                          onClick={() => setQuery(recent)}
                          type="button"
                        >
                          {recent}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <span className="px-1 text-[11px] font-medium text-muted-foreground">
                    Accès rapides
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {QUICK_SHORTCUTS.map((shortcut) => {
                      const Icon = shortcut.icon;
                      return (
                        <button
                          className="flex cursor-pointer items-center gap-2 rounded-xl border border-border/60 bg-card/60 px-3 py-2 text-left text-xs transition-colors hover:bg-muted/60"
                          key={shortcut.href}
                          onClick={() => {
                            setOpen(false);
                            router.push(shortcut.href);
                          }}
                          type="button"
                        >
                          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="truncate font-medium text-foreground">
                            {shortcut.label}
                          </span>
                          <span className="ml-auto text-[10px] text-muted-foreground">
                            {shortcut.meta}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <p className="px-1 text-[11px] text-muted-foreground">
                  Astuce : utilisez{" "}
                  <code className="rounded bg-muted px-1 py-0.5 text-[10.5px] text-foreground">
                    in:music
                  </code>
                  ,{" "}
                  <code className="rounded bg-muted px-1 py-0.5 text-[10.5px] text-foreground">
                    in:chat
                  </code>
                  ,{" "}
                  <code className="rounded bg-muted px-1 py-0.5 text-[10.5px] text-foreground">
                    in:project
                  </code>{" "}
                  ou{" "}
                  <code className="rounded bg-muted px-1 py-0.5 text-[10.5px] text-foreground">
                    in:settings
                  </code>{" "}
                  pour filtrer instantanément.
                </p>
              </div>
            )}
            {loading && (
              <div className="py-4 text-center text-xs text-muted-foreground">
                Recherche en cours…
              </div>
            )}

            {showChats && grouped.chats.length > 0 && (
              <CommandGroup heading={`Discussions (${grouped.chats.length})`}>
                {grouped.chats.map((hit) => (
                  <CommandItem
                    className="flex items-center gap-2.5 py-2"
                    key={`${hit.source}-${hit.id}`}
                    onSelect={() => handleSelectHit(hit)}
                    value={`chat-${hit.id}-${hit.title}`}
                  >
                    <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <MessageSquareIcon className="size-3.5" />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium text-foreground">
                        <HighlightText
                          query={effectiveTextQuery}
                          text={hit.title}
                        />
                      </span>
                      {hit.subtitle ? (
                        <span className="truncate text-[11px] text-muted-foreground">
                          <HighlightText
                            query={effectiveTextQuery}
                            text={hit.subtitle}
                          />
                        </span>
                      ) : null}
                    </div>
                    {hit.meta ? (
                      <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                        {hit.meta}
                      </span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {showMessages && grouped.messages.length > 0 && (
              <CommandGroup heading={`Messages (${grouped.messages.length})`}>
                {grouped.messages.map((hit) => (
                  <CommandItem
                    className="flex items-start gap-2.5 py-2"
                    key={`${hit.source}-${hit.id}`}
                    onSelect={() => handleSelectHit(hit)}
                    value={`msg-${hit.id}-${hit.title}`}
                  >
                    <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <ClockIcon className="size-3.5" />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="line-clamp-2 text-xs font-medium text-foreground">
                        <HighlightText
                          query={effectiveTextQuery}
                          text={hit.subtitle || hit.title}
                        />
                      </span>
                      <span className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        Dans :{" "}
                        <strong className="font-medium text-foreground/85">
                          {hit.title}
                        </strong>
                      </span>
                    </div>
                    {hit.meta ? (
                      <span className="mt-0.5 ml-auto shrink-0 text-[10px] text-muted-foreground">
                        {hit.meta}
                      </span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {showMusic && grouped.music.length > 0 && (
              <CommandGroup heading={`mAI Music (${grouped.music.length})`}>
                {grouped.music.map((hit) => (
                  <CommandItem
                    className="flex items-center gap-2.5 py-2"
                    key={`${hit.source}-${hit.id}`}
                    onSelect={() => handleSelectHit(hit)}
                    value={`music-${hit.id}-${hit.title}`}
                  >
                    <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <MusicIcon className="size-3.5" />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium text-foreground">
                        <HighlightText
                          query={effectiveTextQuery}
                          text={hit.title}
                        />
                      </span>
                      {hit.subtitle ? (
                        <span className="truncate text-[11px] text-muted-foreground">
                          <HighlightText
                            query={effectiveTextQuery}
                            text={hit.subtitle}
                          />
                        </span>
                      ) : null}
                    </div>
                    {hit.meta ? (
                      <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                        {hit.meta}
                      </span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {showProjects && grouped.projects.length > 0 && (
              <CommandGroup heading={`Projets (${grouped.projects.length})`}>
                {grouped.projects.map((hit) => (
                  <CommandItem
                    className="flex items-center gap-2.5 py-2"
                    key={`${hit.source}-${hit.id}`}
                    onSelect={() => handleSelectHit(hit)}
                    value={`proj-${hit.id}-${hit.title}`}
                  >
                    <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-info/10 text-info">
                      <FolderKanbanIcon className="size-3.5" />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium text-foreground">
                        <HighlightText
                          query={effectiveTextQuery}
                          text={hit.title}
                        />
                      </span>
                      {hit.subtitle ? (
                        <span className="truncate text-[11px] text-muted-foreground">
                          <HighlightText
                            query={effectiveTextQuery}
                            text={hit.subtitle}
                          />
                        </span>
                      ) : null}
                    </div>
                    {hit.meta ? (
                      <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                        {hit.meta}
                      </span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {showFiles && grouped.files.length > 0 && (
              <CommandGroup
                heading={`Fichiers & Médias (${grouped.files.length})`}
              >
                {grouped.files.map((hit) => (
                  <CommandItem
                    className="flex items-center gap-2.5 py-2"
                    key={`${hit.source}-${hit.id}`}
                    onSelect={() => handleSelectHit(hit)}
                    value={`file-${hit.source}-${hit.id}-${hit.title}`}
                  >
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted/60">
                      <FileIcon className="size-3.5 text-muted-foreground" />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-xs font-medium text-foreground">
                        <HighlightText
                          query={effectiveTextQuery}
                          text={hit.title}
                        />
                      </span>
                      {hit.subtitle ? (
                        <span className="truncate text-[10px] text-muted-foreground">
                          <HighlightText
                            query={effectiveTextQuery}
                            text={hit.subtitle}
                          />
                        </span>
                      ) : null}
                    </div>
                    <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                      {SEARCH_SOURCE_LABELS[hit.source]}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {showTools && grouped.tools.length > 0 && (
              <CommandGroup
                heading={`Outils, paramètres & applications (${grouped.tools.length})`}
              >
                {grouped.tools.map((hit) => (
                  <CommandItem
                    className="flex items-center gap-2.5 py-2"
                    key={`${hit.source}-${hit.id}`}
                    onSelect={() => handleSelectHit(hit)}
                    value={`tool-${hit.source}-${hit.id}-${hit.title}`}
                  >
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted/60">
                      <SparklesIcon className="size-3.5 text-muted-foreground" />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-xs font-medium text-foreground">
                        <HighlightText
                          query={effectiveTextQuery}
                          text={hit.title}
                        />
                      </span>
                      {hit.subtitle ? (
                        <span className="truncate text-[10px] text-muted-foreground">
                          <HighlightText
                            query={effectiveTextQuery}
                            text={hit.subtitle}
                          />
                        </span>
                      ) : null}
                    </div>
                    <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                      {SEARCH_SOURCE_LABELS[hit.source]}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {isSaturated && (
              <p className="px-3 py-2 text-center text-[11px] text-muted-foreground">
                Davantage de résultats disponibles dans{" "}
                <Link
                  className="font-medium text-primary hover:underline"
                  href={`/recherche${effectiveTextQuery ? `?q=${encodeURIComponent(effectiveTextQuery)}` : ""}`}
                  onClick={() => setOpen(false)}
                >
                  Rechercher dans mon compte
                </Link>
                .
              </p>
            )}
          </CommandList>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-3 py-2 text-[10px] text-muted-foreground">
            <span className="flex items-center gap-1">
              <SearchIcon className="size-3" /> Rechercher dans mon compte (⌘K)
            </span>
            <div className="flex items-center gap-3">
              <Link
                className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
                href={`/search${effectiveTextQuery ? `?q=${encodeURIComponent(effectiveTextQuery)}` : ""}`}
                onClick={() => setOpen(false)}
              >
                <GlobeIcon className="size-3" />
                mAI Search
              </Link>
              <span>Tab filtre • ↵ ouvrir • esc fermer</span>
            </div>
          </div>
        </Command>
        <DialogClose asChild>
          <Button
            aria-label="Fermer la recherche"
            className="absolute top-2 right-2"
            size="icon-sm"
            variant="ghost"
          >
            <XIcon />
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
