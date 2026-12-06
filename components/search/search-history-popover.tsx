"use client";

import {
  ClockIcon,
  Edit2Icon,
  MoreHorizontalIcon,
  PinIcon,
  PinOffIcon,
  RotateCcwIcon,
  SearchIcon,
  Share2Icon,
  SparklesIcon,
  XIcon,
} from "@mdevs/icons";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { RecentSearch } from "@/hooks/use-recent-searches";
import {
  filterAndSortSearchHistory,
  groupSearchHistory,
  type SearchHistoryFilter,
  type SearchHistorySort,
} from "@/lib/search/history-view";
import { cn } from "@/lib/utils";

const FILTERS: { id: SearchHistoryFilter; label: string }[] = [
  { id: "all", label: "Tout" },
  { id: "pinned", label: "Épinglées" },
  { id: "summary", label: "Avec synthèse" },
];

const SORTS: { id: SearchHistorySort; label: string }[] = [
  { id: "recent", label: "Récentes" },
  { id: "oldest", label: "Anciennes" },
  { id: "title", label: "A → Z" },
];

const dateFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  month: "short",
});

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateFormatter.format(date);
}

function labelOf(entry: RecentSearch): string {
  return entry.title?.trim() || entry.query;
}

/**
 * Historique mAI Search en popover.
 *
 * L'ancienne barre latérale prenait 288 px à toutes les pages de recherche.
 * Le bouton vit désormais en haut à gauche, et le contenu reste hors du flux.
 * La suppression est différée de cinq secondes : le toast « Annuler » peut la
 * neutraliser avant l'appel réseau.
 */
export function SearchHistoryPopover({
  className,
  hasMore,
  isLoading,
  onClear,
  onForgetLater,
  onLoadMore,
  onOpen,
  onPin,
  onRename,
  onRerun,
  onUndoForget,
  pendingIds,
  recent,
}: {
  className?: string;
  hasMore: boolean;
  isLoading: boolean;
  onClear: () => void;
  onForgetLater: (id: string) => void;
  onLoadMore: () => void;
  onOpen: (id: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onRename: (id: string, title: string) => void;
  onRerun: (query: string) => void;
  onUndoForget: (id: string) => void;
  pendingIds: Set<string>;
  recent: RecentSearch[];
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<SearchHistoryFilter>("all");
  const [sort, setSort] = useState<SearchHistorySort>("recent");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const visible = useMemo(
    () => recent.filter((entry) => !pendingIds.has(entry.id)),
    [pendingIds, recent]
  );
  const filtered = useMemo(
    () =>
      filterAndSortSearchHistory(visible, {
        filter,
        search,
        sort,
      }),
    [filter, search, sort, visible]
  );
  const sections = useMemo(() => groupSearchHistory(filtered), [filtered]);

  const removeLater = (entry: RecentSearch) => {
    if (pendingIds.has(entry.id)) {
      return;
    }
    onForgetLater(entry.id);
    toast("Recherche retirée de l'historique", {
      action: {
        label: "Annuler",
        onClick: () => onUndoForget(entry.id),
      },
      duration: 5000,
    });
  };

  const clearAll = () => {
    onClear();
  };

  const closeAnd = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <>
      <Popover onOpenChange={setOpen} open={open}>
        <PopoverTrigger asChild>
          <button
            aria-label="Ouvrir l'historique des recherches"
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-border/70 bg-card px-3 py-2 text-xs font-medium text-foreground shadow-sm transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
              className
            )}
            type="button"
          >
            <ClockIcon className="size-3.5 text-muted-foreground" />
            <span className="whitespace-nowrap">Historique</span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[min(24rem,calc(100vw-1.5rem))] p-0"
          collisionPadding={8}
          sideOffset={8}
        >
          <div className="flex max-h-[70vh] flex-col">
            <div className="flex items-start justify-between gap-3 border-b border-border/50 px-3 py-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Historique
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {visible.length} recherche{visible.length > 1 ? "s" : ""}
                </p>
              </div>
              <button
                className="shrink-0 text-[11px] font-medium text-muted-foreground hover:text-destructive disabled:opacity-40"
                disabled={visible.length === 0}
                onClick={() => {
                  // Le dialogue a un z-index inférieur au popover : on ferme
                  // d'abord pour qu'il soit réellement visible.
                  setOpen(false);
                  setConfirmClear(true);
                }}
                type="button"
              >
                Tout effacer
              </button>
            </div>

            <div className="flex flex-col gap-2 border-b border-border/50 px-2.5 py-2.5">
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  aria-label="Filtrer l'historique"
                  className="field-input w-full py-1.5 pr-8 pl-8 text-xs"
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Filtrer l'historique…"
                  type="search"
                  value={search}
                />
                {search ? (
                  <button
                    aria-label="Effacer le filtre"
                    className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                    onClick={() => setSearch("")}
                    type="button"
                  >
                    <XIcon className="size-3.5" />
                  </button>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 gap-1 overflow-x-auto no-scrollbar">
                  {FILTERS.map((item) => (
                    <button
                      className="chip shrink-0 px-2 py-1 text-[11px]"
                      data-active={filter === item.id ? "true" : undefined}
                      key={item.id}
                      onClick={() => setFilter(item.id)}
                      type="button"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <select
                  aria-label="Trier l'historique"
                  className="field-input h-7 w-auto shrink-0 px-2 py-0 text-[11px] leading-none"
                  onChange={(event) =>
                    setSort(event.target.value as SearchHistorySort)
                  }
                  value={sort}
                >
                  {SORTS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
              {isLoading && visible.length === 0 ? (
                <p className="px-2 py-8 text-center text-xs text-muted-foreground">
                  Chargement de l'historique…
                </p>
              ) : null}
              {!isLoading && visible.length === 0 ? (
                <p className="px-2 py-8 text-center text-xs text-muted-foreground">
                  Aucune recherche pour l'instant.
                </p>
              ) : null}
              {visible.length > 0 && filtered.length === 0 ? (
                <p className="px-2 py-8 text-center text-xs text-muted-foreground">
                  Aucune recherche ne correspond à ce filtre.
                </p>
              ) : null}

              {sections.map((section) => (
                <section className="mb-2" key={section.key}>
                  <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {section.label}
                  </p>
                  <ul className="flex flex-col gap-0.5">
                    {section.items.map((entry) => {
                      const libelle = labelOf(entry);
                      const enEdition = editingId === entry.id;
                      return (
                        <li
                          className="group flex items-start gap-0.5"
                          key={entry.id}
                        >
                          {enEdition ? (
                            <form
                              className="min-w-0 flex-1 px-1 py-1"
                              onSubmit={(event) => {
                                event.preventDefault();
                                onRename(entry.id, draft);
                                setEditingId(null);
                              }}
                            >
                              <input
                                aria-label="Nouveau titre"
                                className="field-input w-full px-2 py-1.5 text-xs"
                                onChange={(event) =>
                                  setDraft(event.target.value)
                                }
                                onKeyDown={(event) => {
                                  if (event.key === "Escape") {
                                    setEditingId(null);
                                  }
                                }}
                                value={draft}
                              />
                            </form>
                          ) : (
                            <button
                              className="min-w-0 flex-1 rounded-lg px-2 py-2 text-left hover:bg-muted/60"
                              onClick={() => closeAnd(() => onOpen(entry.id))}
                              type="button"
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                {entry.pinned ? (
                                  <PinIcon className="size-3.5 shrink-0 text-warning" />
                                ) : (
                                  <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
                                )}
                                <span className="truncate text-[13px] font-medium text-foreground/90">
                                  {libelle}
                                </span>
                                {entry.hasSummary ? (
                                  <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-[9px] font-semibold text-primary">
                                    <SparklesIcon className="size-2.5" />
                                    Synthèse
                                  </span>
                                ) : null}
                              </span>
                              <span className="mt-1 flex items-center gap-1.5 pl-5 text-[10px] text-muted-foreground">
                                <span>{formatDate(entry.createdAt)}</span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {entry.resultsCount}{" "}
                                  {entry.resultsCount > 1
                                    ? "résultats"
                                    : "résultat"}
                                </span>
                              </span>
                            </button>
                          )}

                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                aria-label={`Options pour ${libelle}`}
                                className="rounded-md p-1 text-muted-foreground opacity-0 hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                                type="button"
                              >
                                <MoreHorizontalIcon className="size-3.5" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onClick={() =>
                                  closeAnd(() => onRerun(entry.query))
                                }
                              >
                                <RotateCcwIcon className="size-3.5" />
                                Relancer
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => {
                                  setDraft(libelle);
                                  setEditingId(entry.id);
                                }}
                              >
                                <Edit2Icon className="size-3.5" />
                                Renommer
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => onPin(entry.id, !entry.pinned)}
                              >
                                {entry.pinned ? (
                                  <PinOffIcon className="size-3.5" />
                                ) : (
                                  <PinIcon className="size-3.5" />
                                )}
                                {entry.pinned ? "Désépingler" : "Épingler"}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() =>
                                  void shareSearchQuery(entry.query)
                                }
                              >
                                <Share2Icon className="size-3.5" />
                                Partager
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => removeLater(entry)}
                              >
                                <XIcon className="size-3.5" />
                                Retirer
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>

            {hasMore ? (
              <button
                className="border-t border-border/50 px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/50 hover:text-foreground disabled:opacity-40"
                disabled={isLoading}
                onClick={onLoadMore}
                type="button"
              >
                {isLoading ? "Chargement…" : "Voir la suite"}
              </button>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>

      <AlertDialog onOpenChange={setConfirmClear} open={confirmClear}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Effacer tout l'historique ?</AlertDialogTitle>
            <AlertDialogDescription>
              Cette action supprime définitivement les {recent.length} recherche
              {recent.length > 1 ? "s" : ""} enregistrée
              {recent.length > 1 ? "s" : ""} pour ce compte.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                clearAll();
                setConfirmClear(false);
                setOpen(false);
              }}
            >
              Tout effacer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export async function shareSearchQuery(query: string) {
  const shareUrl = `${window.location.origin}/search?q=${encodeURIComponent(query)}`;
  if (navigator.share) {
    try {
      await navigator.share({
        text: `Recherche sur mAI Search : ${query}`,
        title: `mAI Search — ${query}`,
        url: shareUrl,
      });
      return;
    } catch {
      // L'annulation du partage natif retombe sur le presse-papiers.
    }
  }
  try {
    await navigator.clipboard.writeText(shareUrl);
    toast.success("Lien de la recherche copié dans le presse-papiers !");
  } catch {
    toast.error("Impossible de partager le lien.");
  }
}
