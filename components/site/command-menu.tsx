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
import { SEARCH_TYPE_LABELS } from "@/lib/site/search-types";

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
      className="!p-0 !gap-0 !max-w-xl w-full !rounded-3xl overflow-hidden bg-white/75 backdrop-blur-xl"
      closeLabel="Fermer la recherche"
      container={portalContainer}
      onOpenChange={setOpen}
      open={open}
      title=""
    >
      <Command
        className="flex flex-col w-full h-full"
        label="Menu de commandes"
        shouldFilter={false}
      >
        <div className="flex items-center px-4 border-b border-black/5 bg-white/40 pr-12">
          <Search className="w-5 h-5 text-slate-400 mr-2 shrink-0" />
          <Command.Input
            autoFocus
            className="w-full h-14 bg-transparent outline-none text-slate-900 placeholder:text-slate-500"
            onValueChange={setQuery}
            placeholder="Rechercher sur tout le site..."
            value={query}
          />
        </div>
        <Command.List className="max-h-[400px] overflow-y-auto p-2 scroll-py-2">
          {searching ? (
            results.length === 0 ? (
              loading ? (
                <div className="py-6 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Recherche…
                </div>
              ) : (
                <Command.Empty className="py-6 text-center text-sm text-slate-500">
                  Aucun résultat trouvé.
                </Command.Empty>
              )
            ) : (
              <Command.Group
                className="text-xs font-semibold text-slate-500 px-2 py-2"
                heading={`Résultats (${results.length})`}
              >
                {results.map((result) => (
                  <Command.Item
                    className="flex items-start gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors mb-0.5"
                    key={`${result.type}-${result.href}-${result.title}`}
                    onSelect={() => runCommand(() => router.push(result.href))}
                    value={`${result.type}-${result.href}-${result.title}`}
                  >
                    <FileText className="w-4 h-4 text-zinc-700 shrink-0 mt-0.5" />
                    <span className="flex flex-col min-w-0 flex-1">
                      <span className="font-medium truncate">
                        {result.title}
                      </span>
                      {result.description && (
                        <span className="text-xs text-slate-500 line-clamp-1 mt-0.5">
                          {result.description}
                        </span>
                      )}
                    </span>
                    <Badge className="ml-2 !text-[10px] uppercase tracking-wider shrink-0 mt-0.5">
                      {SEARCH_TYPE_LABELS[result.type]}
                    </Badge>
                  </Command.Item>
                ))}
              </Command.Group>
            )
          ) : (
            <>
              <Command.Group
                className="text-xs font-semibold text-slate-500 px-2 py-2"
                heading="Plateforme mAI"
              >
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                  onSelect={() => runCommand(() => router.push("/models"))}
                  value="nav-models"
                >
                  <Sparkles className="w-4 h-4 text-zinc-700" />
                  <span>Modèles d&apos;IA &amp; Comparatif</span>
                </Command.Item>
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                  onSelect={() => runCommand(() => router.push("/docs"))}
                  value="nav-docs"
                >
                  <FileText className="w-4 h-4 text-zinc-700" />
                  <span>Centre de Documentation</span>
                </Command.Item>
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                  onSelect={() => runCommand(() => router.push("/pricing"))}
                  value="nav-pricing"
                >
                  <DollarSign className="w-4 h-4 text-zinc-700" />
                  <span>Grille Tarifaire &amp; Forfaits</span>
                </Command.Item>
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                  onSelect={() => runCommand(() => router.push("/downloads"))}
                  value="nav-downloads"
                >
                  <Download className="w-4 h-4 text-zinc-700" />
                  <span>Téléchargements &amp; Applications</span>
                </Command.Item>
              </Command.Group>

              <Command.Group
                className="text-xs font-semibold text-slate-500 px-2 pt-4 pb-2"
                heading="Aide et assistance"
              >
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                  onSelect={() => runCommand(() => router.push("/support"))}
                  value="support-centre"
                >
                  <LifeBuoy className="w-4 h-4 text-zinc-900" />
                  <span>Centre d’assistance</span>
                </Command.Item>
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                  onSelect={() => runCommand(() => router.push("/support/new"))}
                  value="support-ticket-new"
                >
                  <PlusCircle className="w-4 h-4 text-zinc-900" />
                  <span>Signaler un bug / Créer un ticket</span>
                </Command.Item>
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                  onSelect={() =>
                    runCommand(() => router.push("/support/tickets"))
                  }
                  value="support-tickets"
                >
                  <LifeBuoy className="w-4 h-4 text-zinc-900" />
                  <span>Mes tickets &amp; Historique</span>
                </Command.Item>
                <Command.Item
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                  onSelect={() =>
                    runCommand(() => router.push("/support/stats"))
                  }
                  value="support-stats"
                >
                  <BarChart3 className="w-4 h-4 text-amber-600" />
                  <span>Statistiques et analyse de l’assistance</span>
                </Command.Item>
              </Command.Group>

              <Command.Group
                className="text-xs font-semibold text-slate-500 px-2 pt-4 pb-2"
                heading="Changelog mAI"
              >
                {changelogs?.mAI?.map((change) => (
                  <Command.Item
                    className="flex flex-col px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors mb-1"
                    key={`mai-${change.version}`}
                    onSelect={() =>
                      runCommand(() => router.push("/changelog/mai"))
                    }
                    value={`changelog-mai-${change.version}`}
                  >
                    <div className="flex items-center gap-2 font-medium">
                      <FileText className="w-4 h-4 text-zinc-700" />
                      <span>
                        {change.version} - {change.title}
                      </span>
                    </div>
                    <div className="pl-6 text-xs text-slate-500 line-clamp-1 mt-1">
                      {change.description.replace(/\n/g, " ")}
                    </div>
                  </Command.Item>
                ))}
              </Command.Group>

              <Command.Group
                className="text-xs font-semibold text-slate-500 px-2 pt-4 pb-2"
                heading="Changelog mSearch"
              >
                {changelogs?.mSearch?.map((change) => (
                  <Command.Item
                    className="flex flex-col px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors mb-1"
                    key={`msearch-${change.version}`}
                    onSelect={() =>
                      runCommand(() => router.push("/changelog/msearch"))
                    }
                    value={`changelog-msearch-${change.version}`}
                  >
                    <div className="flex items-center gap-2 font-medium">
                      <FileText className="w-4 h-4 text-zinc-700" />
                      <span>
                        {change.version} - {change.title}
                      </span>
                    </div>
                    <div className="pl-6 text-xs text-slate-500 line-clamp-1 mt-1">
                      {change.description.replace(/\n/g, " ")}
                    </div>
                  </Command.Item>
                ))}
              </Command.Group>

              <Command.Group
                className="text-xs font-semibold text-slate-500 px-2 pt-4 pb-2"
                heading="Actualités"
              >
                {news?.map((article) => (
                  <Command.Item
                    className="flex flex-col px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors mb-1"
                    key={`news-${article.slug}`}
                    onSelect={() =>
                      runCommand(() => router.push(`/news/${article.slug}`))
                    }
                    value={`news-${article.slug}`}
                  >
                    <div className="flex items-center gap-2 font-medium">
                      <FileText className="w-4 h-4 text-orange-500" />
                      <span>{article.title}</span>
                    </div>
                    <div className="pl-6 text-xs text-slate-500 line-clamp-1 mt-1">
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
