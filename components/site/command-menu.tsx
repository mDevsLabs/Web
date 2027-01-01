"use client";

import {
  BarChart3Icon as BarChart3,
  DollarSignIcon as DollarSign,
  DownloadIcon as Download,
  FileTextIcon as FileText,
  LifeBuoyIcon as LifeBuoy,
  Loader2Icon as Loader2,
  PlusCircleIcon as PlusCircle,
  SearchIcon as Search,
  SparklesIcon as Sparkles,
} from "@mdevs/icons";
import { Badge } from "@mdevs/ui/primitives/badge";
import { Dialog } from "@mdevs/ui/primitives/dialog";
import { Command } from "cmdk";
import { useEffect, useState } from "react";
import { useSiteRouter as useRouter } from "@/components/site/router";
import { useSitePortalContainer } from "@/components/site/ui/portal-container";
import { useSiteSearch } from "@/components/site/ui/search-bar";
import type { ChangelogsByProject } from "@/lib/site/changelog";
import type { NewsArticle } from "@/lib/site/news";
import { SEARCH_TYPE_LABELS, SEARCH_TYPE_ORDER } from "@/lib/site/search-types";

export function CommandMenu({
  open,
  setOpen,
  changelogs,
  news,
}: {
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  changelogs?: ChangelogsByProject;
  news?: NewsArticle[];
}) {
  const router = useRouter();
  const portalContainer = useSitePortalContainer();
  const [query, setQuery] = useState("");
  const { results, loading } = useSiteSearch(query, "all", 12);

  const trimmedQuery = query.trim();
  const searching = trimmedQuery.length >= 2;

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((open) => !open);
      }
    };

    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, [setOpen]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const runCommand = (command: () => void) => {
    setOpen(false);
    command();
  };

  return (
    <Dialog
      className="!p-0 !gap-0 !max-w-xl w-full !rounded-3xl overflow-hidden !bg-white border border-zinc-200 shadow-2xl"
      closeLabel="Fermer la recherche"
      container={portalContainer}
      onOpenChange={setOpen}
      open={open}
      title="Recherche"
    >
      <Command
        className="flex h-full w-full flex-col bg-white dark:bg-zinc-950"
        label="Menu de recherche"
        shouldFilter={false}
      >
        <div className="flex items-center border-b border-zinc-200 bg-white px-4 pr-12 dark:border-zinc-800 dark:bg-zinc-950">
          <Search
            aria-hidden="true"
            className="mr-2 h-5 w-5 shrink-0 text-zinc-500 dark:text-zinc-400"
          />
          <Command.Input
            autoFocus
            className="h-14 w-full bg-transparent text-zinc-950 outline-none placeholder:text-zinc-500 focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus-visible:ring-inset dark:text-zinc-100 dark:placeholder:text-zinc-400"
            onValueChange={setQuery}
            placeholder="Rechercher sur tout le site…"
            value={query}
          />
        </div>
        <Command.List className="max-h-[420px] overflow-y-auto bg-white p-2 scroll-py-2 dark:bg-zinc-950">
          {searching ? (
            results.length === 0 ? (
              loading ? (
                <div className="flex items-center justify-center gap-2 py-6 text-sm text-zinc-600 dark:text-zinc-400">
                  <Loader2
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin"
                  />
                  Recherche…
                </div>
              ) : (
                <Command.Empty className="py-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
                  Aucun résultat trouvé.
                </Command.Empty>
              )
            ) : (
              SEARCH_TYPE_ORDER.map((groupType) => {
                const groupItems = results.filter(
                  (result) => result.type === groupType
                );
                if (groupItems.length === 0) return null;
                return (
                  <Command.Group
                    className="px-2 py-2 text-xs font-semibold text-zinc-600 dark:text-zinc-400"
                    heading={SEARCH_TYPE_LABELS[groupType]}
                    key={groupType}
                  >
                    {groupItems.map((result) => (
                      <Command.Item
                        className="mb-0.5 flex cursor-pointer items-start gap-2 rounded-lg px-3 py-2.5 text-sm text-zinc-800 transition-colors aria-selected:bg-zinc-100 aria-selected:text-zinc-950 dark:text-zinc-200 dark:aria-selected:bg-zinc-800 dark:aria-selected:text-zinc-50"
                        key={`${result.type}-${result.href}-${result.title}`}
                        onSelect={() =>
                          runCommand(() => router.push(result.href))
                        }
                        value={`${result.type}-${result.href}-${result.title}`}
                      >
                        <FileText
                          aria-hidden="true"
                          className="mt-0.5 h-4 w-4 shrink-0 text-zinc-600 dark:text-zinc-400"
                        />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate font-medium">
                            {result.title}
                          </span>
                          {result.description && (
                            <span className="mt-0.5 line-clamp-1 text-xs text-zinc-600 dark:text-zinc-400">
                              {result.description}
                            </span>
                          )}
                        </span>
                        <Badge className="ml-2 mt-0.5 shrink-0 !text-[10px] uppercase tracking-wider">
                          {SEARCH_TYPE_LABELS[result.type]}
                        </Badge>
                      </Command.Item>
                    ))}
                  </Command.Group>
                );
              })
            )
          ) : (
            <>
              <Command.Group
                className="text-xs font-semibold text-slate-500 px-2 py-2 dark:text-zinc-400"
                heading="Plateforme mAI"
              >
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors dark:text-zinc-300 dark:aria-selected:bg-white/10 dark:aria-selected:text-zinc-50"
                  onSelect={() => runCommand(() => router.push("/models"))}
                  value="nav-models"
                >
                  <Sparkles className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
                  <span>Modèles d&apos;IA &amp; Comparatif</span>
                </Command.Item>
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors dark:text-zinc-300 dark:aria-selected:bg-white/10 dark:aria-selected:text-zinc-50"
                  onSelect={() => runCommand(() => router.push("/docs"))}
                  value="nav-docs"
                >
                  <FileText className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
                  <span>Centre de Documentation</span>
                </Command.Item>
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors dark:text-zinc-300 dark:aria-selected:bg-white/10 dark:aria-selected:text-zinc-50"
                  onSelect={() => runCommand(() => router.push("/pricing"))}
                  value="nav-pricing"
                >
                  <DollarSign className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
                  <span>Grille Tarifaire &amp; Forfaits</span>
                </Command.Item>
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors dark:text-zinc-300 dark:aria-selected:bg-white/10 dark:aria-selected:text-zinc-50"
                  onSelect={() => runCommand(() => router.push("/downloads"))}
                  value="nav-downloads"
                >
                  <Download className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
                  <span>Téléchargements &amp; Applications</span>
                </Command.Item>
              </Command.Group>

              <Command.Group
                className="text-xs font-semibold text-slate-500 px-2 pt-4 pb-2 dark:text-zinc-400"
                heading="Aide et assistance"
              >
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors dark:text-zinc-300 dark:aria-selected:bg-white/10 dark:aria-selected:text-zinc-50"
                  onSelect={() => runCommand(() => router.push("/support"))}
                  value="support-centre"
                >
                  <LifeBuoy className="w-4 h-4 text-zinc-900 dark:text-zinc-100" />
                  <span>Centre d’assistance</span>
                </Command.Item>
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors dark:text-zinc-300 dark:aria-selected:bg-white/10 dark:aria-selected:text-zinc-50"
                  onSelect={() => runCommand(() => router.push("/support/new"))}
                  value="support-ticket-new"
                >
                  <PlusCircle className="w-4 h-4 text-zinc-900 dark:text-zinc-100" />
                  <span>Signaler un bug / Créer un ticket</span>
                </Command.Item>
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors dark:text-zinc-300 dark:aria-selected:bg-white/10 dark:aria-selected:text-zinc-50"
                  onSelect={() =>
                    runCommand(() => router.push("/support/tickets"))
                  }
                  value="support-tickets"
                >
                  <LifeBuoy className="w-4 h-4 text-zinc-900 dark:text-zinc-100" />
                  <span>Mes tickets &amp; Historique</span>
                </Command.Item>
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-zinc-800 rounded-lg cursor-pointer aria-selected:bg-zinc-100 aria-selected:text-zinc-950 transition-colors dark:text-zinc-200 dark:aria-selected:bg-zinc-800 dark:aria-selected:text-zinc-50"
                  onSelect={() =>
                    runCommand(() => router.push("/support/stats"))
                  }
                  value="support-stats"
                >
                  <BarChart3
                    aria-hidden="true"
                    className="w-4 h-4 text-zinc-700 dark:text-zinc-300"
                  />
                  <span>Statistiques de l’assistance</span>
                </Command.Item>
              </Command.Group>

              <Command.Group
                className="text-xs font-semibold text-slate-500 px-2 pt-4 pb-2 dark:text-zinc-400"
                heading="Changelog mAI"
              >
                {changelogs?.mAI?.map((change) => (
                  <Command.Item
                    className="flex flex-col px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors mb-1 dark:text-zinc-300 dark:aria-selected:bg-white/10 dark:aria-selected:text-zinc-50"
                    key={`mai-${change.version}`}
                    onSelect={() =>
                      runCommand(() => router.push("/changelog/mai"))
                    }
                    value={`changelog-mai-${change.version}`}
                  >
                    <div className="flex items-center gap-2 font-medium">
                      <FileText className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
                      <span>
                        {change.version} - {change.title}
                      </span>
                    </div>
                    <div className="pl-6 text-xs text-slate-500 line-clamp-1 mt-1 dark:text-zinc-400">
                      {change.description.replace(/\n/g, " ")}
                    </div>
                  </Command.Item>
                ))}
              </Command.Group>

              <Command.Group
                className="text-xs font-semibold text-slate-500 px-2 pt-4 pb-2 dark:text-zinc-400"
                heading="Changelog mSearch"
              >
                {changelogs?.mSearch?.map((change) => (
                  <Command.Item
                    className="flex flex-col px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors mb-1 dark:text-zinc-300 dark:aria-selected:bg-white/10 dark:aria-selected:text-zinc-50"
                    key={`msearch-${change.version}`}
                    onSelect={() =>
                      runCommand(() => router.push("/changelog/msearch"))
                    }
                    value={`changelog-msearch-${change.version}`}
                  >
                    <div className="flex items-center gap-2 font-medium">
                      <FileText className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
                      <span>
                        {change.version} - {change.title}
                      </span>
                    </div>
                    <div className="pl-6 text-xs text-slate-500 line-clamp-1 mt-1 dark:text-zinc-400">
                      {change.description.replace(/\n/g, " ")}
                    </div>
                  </Command.Item>
                ))}
              </Command.Group>

              <Command.Group
                className="text-xs font-semibold text-slate-500 px-2 pt-4 pb-2 dark:text-zinc-400"
                heading="Actualités"
              >
                {news?.map((article) => (
                  <Command.Item
                    className="flex flex-col px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors mb-1 dark:text-zinc-300 dark:aria-selected:bg-white/10 dark:aria-selected:text-zinc-50"
                    key={`news-${article.slug}`}
                    onSelect={() =>
                      runCommand(() => router.push(`/news/${article.slug}`))
                    }
                    value={`news-${article.slug}`}
                  >
                    <div className="flex items-center gap-2 font-medium">
                      <FileText
                        aria-hidden="true"
                        className="w-4 h-4 text-zinc-700 dark:text-zinc-300"
                      />
                      <span>{article.title}</span>
                    </div>
                    <div className="pl-6 text-xs text-slate-500 line-clamp-1 mt-1 dark:text-zinc-400">
                      {article.description}
                    </div>
                  </Command.Item>
                ))}
              </Command.Group>
            </>
          )}
        </Command.List>
      </Command>
    </Dialog>
  );
}
