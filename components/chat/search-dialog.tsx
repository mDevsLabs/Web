"use client";

import {
  ClockIcon,
  FileIcon,
  FolderKanbanIcon,
  GlobeIcon,
  MessageSquareIcon,
  SearchIcon,
  SparklesIcon,
  XIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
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
  SEARCH_SOURCE_LABELS,
  type SearchHit,
  type SearchIndexResponse,
} from "@/lib/search/types";
import { cn } from "@/lib/utils";

type SearchFilter =
  "all" | "chats" | "messages" | "projects" | "files" | "tools";

/**
 * Résultats demandés par source à l'index `/api/recherche`.
 */
const SEARCH_LIMIT = 10;

export function SearchDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SearchFilter>("all");
  const { data, error, loading, retry, retrying } =
    useQuickSearch<SearchIndexResponse>(query, open, SEARCH_LIMIT);

  const grouped = useMemo(() => {
    const hits = data?.hits ?? [];
    const chats: SearchHit[] = [];
    const messages: SearchHit[] = [];
    const projects: SearchHit[] = [];
    const files: SearchHit[] = [];
    const tools: SearchHit[] = [];

    for (const hit of hits) {
      if (hit.source === "chat") {
        chats.push(hit);
      } else if (hit.source === "message") {
        messages.push(hit);
      } else if (hit.source === "project") {
        projects.push(hit);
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

    return { chats, files, messages, projects, tools };
  }, [data]);

  useEffect(() => {
    const handleOpen = () => setOpen(true);
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("open-search-dialog", handleOpen as any);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("open-search-dialog", handleOpen as any);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleSelectHit = (hit: SearchHit) => {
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

  const showChats = filter === "all" || filter === "chats";
  const showMessages = filter === "all" || filter === "messages";
  const showProjects = filter === "all" || filter === "projects";
  const showFiles = filter === "all" || filter === "files";
  const showTools = filter === "all" || filter === "tools";

  const coreCount = countQuickSearchResults(
    {
      chats: grouped.chats,
      files: grouped.files,
      messages: grouped.messages,
      projects: grouped.projects,
    },
    filter === "tools" ? "all" : filter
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
    ) + grouped.tools.length;
  const visibleResults =
    filter === "all"
      ? totalResults
      : filter === "tools"
        ? grouped.tools.length
        : coreCount;

  const hasAny = totalResults > 0;
  const isSaturated = Boolean(data?.nextOffset);

  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
        showCloseButton={false}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Rechercher dans mon compte</DialogTitle>
          <DialogDescription>
            Rechercher discussions, messages, projets, fichiers, skills, modèles
            d&apos;agents et outils de votre compte.
          </DialogDescription>
        </DialogHeader>
        <Command className="min-h-0" shouldFilter={false}>
          <div className="flex flex-col border-b border-border/50">
            <CommandInput
              aria-label="Rechercher dans mon compte"
              className="pr-14"
              onValueChange={setQuery}
              placeholder="Rechercher dans mon compte (discussions, fichiers, skills, modèles d'agents...)"
              value={query}
            />
            {/* Filtres de catégorie */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-muted/20 text-xs overflow-x-auto no-scrollbar">
              <button
                aria-pressed={filter === "all"}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer shrink-0",
                  filter === "all"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
                onClick={() => setFilter("all")}
                type="button"
              >
                Tous {hasAny && `(${totalResults})`}
              </button>
              <button
                aria-pressed={filter === "chats"}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer shrink-0 flex items-center gap-1",
                  filter === "chats"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
                onClick={() => setFilter("chats")}
                type="button"
              >
                <MessageSquareIcon className="size-3" />
                Discussions{" "}
                {grouped.chats.length > 0 && `(${grouped.chats.length})`}
              </button>
              <button
                aria-pressed={filter === "messages"}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer shrink-0 flex items-center gap-1",
                  filter === "messages"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
                onClick={() => setFilter("messages")}
                type="button"
              >
                <ClockIcon className="size-3" />
                Messages{" "}
                {grouped.messages.length > 0 && `(${grouped.messages.length})`}
              </button>
              <button
                aria-pressed={filter === "projects"}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer shrink-0 flex items-center gap-1",
                  filter === "projects"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
                onClick={() => setFilter("projects")}
                type="button"
              >
                <FolderKanbanIcon className="size-3" />
                Projets{" "}
                {grouped.projects.length > 0 && `(${grouped.projects.length})`}
              </button>
              <button
                aria-pressed={filter === "files"}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer shrink-0 flex items-center gap-1",
                  filter === "files"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
                onClick={() => setFilter("files")}
                type="button"
              >
                <FileIcon className="size-3" />
                Fichiers{" "}
                {grouped.files.length > 0 && `(${grouped.files.length})`}
              </button>
              <button
                aria-pressed={filter === "tools"}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer shrink-0 flex items-center gap-1",
                  filter === "tools"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
                onClick={() => setFilter("tools")}
                type="button"
              >
                <SparklesIcon className="size-3" />
                Outils & apps{" "}
                {grouped.tools.length > 0 && `(${grouped.tools.length})`}
              </button>
            </div>
          </div>

          <CommandList className="min-h-0 max-h-[60dvh] flex-1">
            {!visibleResults &&
              query.trim().length >= 2 &&
              !loading &&
              !error && (
                <CommandEmpty>
                  Aucun résultat{" "}
                  {filter === "all" ? "" : "dans cette catégorie "}pour «{" "}
                  {query} »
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
            {!hasAny && query.trim().length < 2 && (
              <div className="py-8 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
                <SearchIcon className="size-5 text-muted-foreground/50" />
                <span>
                  Tapez 2 caractères minimum pour rechercher dans tout votre
                  compte.
                </span>
              </div>
            )}
            {loading && (
              <div className="py-4 text-center text-xs text-muted-foreground">
                Recherche en cours...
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
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="truncate font-medium text-sm text-foreground">
                        {hit.title}
                      </span>
                      {hit.subtitle ? (
                        <span className="truncate text-[11px] text-muted-foreground">
                          {hit.subtitle}
                        </span>
                      ) : null}
                    </div>
                    {hit.meta ? (
                      <span className="ml-auto text-[10px] text-muted-foreground shrink-0">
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
                    <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground mt-0.5">
                      <ClockIcon className="size-3.5" />
                    </div>
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="text-xs text-foreground font-medium line-clamp-2">
                        {hit.subtitle || hit.title}
                      </span>
                      <span className="text-[11px] text-muted-foreground mt-0.5 truncate">
                        Dans :{" "}
                        <strong className="text-foreground/80 font-medium">
                          {hit.title}
                        </strong>
                      </span>
                    </div>
                    {hit.meta ? (
                      <span className="ml-auto text-[10px] text-muted-foreground shrink-0 mt-0.5">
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
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-medium text-sm text-foreground truncate">
                        {hit.title}
                      </span>
                      {hit.subtitle ? (
                        <span className="text-[11px] text-muted-foreground truncate">
                          {hit.subtitle}
                        </span>
                      ) : null}
                    </div>
                    {hit.meta ? (
                      <span className="ml-auto text-[10px] text-muted-foreground shrink-0">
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
                    <span className="shrink-0 size-7 flex items-center justify-center rounded-lg bg-muted/60">
                      <FileIcon className="size-3.5 text-muted-foreground" />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-xs font-medium text-foreground">
                        {hit.title}
                      </span>
                      {hit.subtitle ? (
                        <span className="truncate text-[10px] text-muted-foreground">
                          {hit.subtitle}
                        </span>
                      ) : null}
                    </div>
                    <span className="ml-auto text-[10px] text-muted-foreground shrink-0">
                      {SEARCH_SOURCE_LABELS[hit.source]}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {showTools && grouped.tools.length > 0 && (
              <CommandGroup
                heading={`Outils, mémoire & applications (${grouped.tools.length})`}
              >
                {grouped.tools.map((hit) => (
                  <CommandItem
                    className="flex items-center gap-2.5 py-2"
                    key={`${hit.source}-${hit.id}`}
                    onSelect={() => handleSelectHit(hit)}
                    value={`tool-${hit.source}-${hit.id}-${hit.title}`}
                  >
                    <span className="shrink-0 size-7 flex items-center justify-center rounded-lg bg-muted/60">
                      <SparklesIcon className="size-3.5 text-muted-foreground" />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-xs font-medium text-foreground">
                        {hit.title}
                      </span>
                      {hit.subtitle ? (
                        <span className="truncate text-[10px] text-muted-foreground">
                          {hit.subtitle}
                        </span>
                      ) : null}
                    </div>
                    <span className="ml-auto text-[10px] text-muted-foreground shrink-0">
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
                  href={`/recherche${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`}
                  onClick={() => setOpen(false)}
                >
                  Rechercher dans mon compte
                </Link>
                .
              </p>
            )}
          </CommandList>
          <div className="border-t border-border/50 px-3 py-2 text-[10px] text-muted-foreground flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1">
              <SearchIcon className="size-3" /> Rechercher dans mon compte (⌘K)
            </span>
            <div className="flex items-center gap-3">
              <Link
                className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
                href={`/search${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`}
                onClick={() => setOpen(false)}
              >
                <GlobeIcon className="size-3" />
                mAI Search
              </Link>
              <span>↵ ouvrir • esc fermer</span>
            </div>
          </div>
        </Command>
        <DialogClose asChild>
          <Button
            aria-label="Fermer la recherche"
            className="absolute right-2 top-2"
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
