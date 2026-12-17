"use client";

import { useEffect, useState } from "react";
import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import {
  SearchIcon as Search,
  FileTextIcon as FileText,
  LifeBuoyIcon as LifeBuoy,
  PlusCircleIcon as PlusCircle,
  BarChart3Icon as BarChart3,
  Loader2Icon as Loader2,
  SparklesIcon as Sparkles,
  KeyIcon as Key,
  DollarSignIcon as DollarSign,
  DownloadIcon as Download,
} from "@mdevs/icons";
import { Badge } from "@mdevs/ui/primitives/badge";
import { Dialog } from "@mdevs/ui/primitives/dialog";
import { useSitePortalContainer } from "@/components/ui/portal-container";
import { useSiteSearch } from "@/components/ui/search-bar";
import { SEARCH_TYPE_LABELS } from "@/lib/search-types";
import type { ChangelogsByProject } from "@/lib/changelog";
import type { NewsArticle } from "@/lib/news";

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
        setOpen((prev) => !prev);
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
      open={open}
      onOpenChange={setOpen}
      title=""
      closeLabel="Fermer la recherche"
      container={portalContainer}
      className="!p-0 !gap-0 !max-w-xl w-full !rounded-3xl overflow-hidden bg-white/75 backdrop-blur-xl"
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
            value={query}
            onValueChange={setQuery}
            placeholder="Rechercher sur tout le site..."
            className="w-full h-14 bg-transparent outline-none text-slate-900 placeholder:text-slate-500"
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
                heading={`Résultats (${results.length})`}
                className="text-xs font-semibold text-slate-500 px-2 py-2"
              >
                {results.map((result) => (
                  <Command.Item
                    key={`${result.type}-${result.href}-${result.title}`}
                    value={`${result.type}-${result.href}-${result.title}`}
                    onSelect={() => runCommand(() => router.push(result.href))}
                    className="flex items-start gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors mb-0.5"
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
                heading="Plateforme mAI"
                className="text-xs font-semibold text-slate-500 px-2 py-2"
              >
                <Command.Item
                  value="nav-models"
                  onSelect={() => runCommand(() => router.push("/models"))}
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                >
                  <Sparkles className="w-4 h-4 text-zinc-700" />
                  <span>Modèles d&apos;IA &amp; Comparatif</span>
                </Command.Item>
                <Command.Item
                  value="nav-docs"
                  onSelect={() => runCommand(() => router.push("/docs"))}
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                >
                  <FileText className="w-4 h-4 text-zinc-700" />
                  <span>Centre de Documentation</span>
                </Command.Item>
                <Command.Item
                  value="nav-keys"
                  onSelect={() => runCommand(() => router.push("/account/keys"))}
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                >
                  <Key className="w-4 h-4 text-amber-500" />
                  <span>Console Développeur &amp; Clés API</span>
                </Command.Item>
                <Command.Item
                  value="nav-pricing"
                  onSelect={() => runCommand(() => router.push("/pricing"))}
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                >
                  <DollarSign className="w-4 h-4 text-zinc-700" />
                  <span>Grille Tarifaire &amp; Forfaits</span>
                </Command.Item>
                <Command.Item
                  value="nav-downloads"
                  onSelect={() => runCommand(() => router.push("/downloads"))}
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                >
                  <Download className="w-4 h-4 text-zinc-700" />
                  <span>Téléchargements &amp; Applications</span>
                </Command.Item>
              </Command.Group>

              <Command.Group
                heading="Aide et assistance"
                className="text-xs font-semibold text-slate-500 px-2 pt-4 pb-2"
              >
                <Command.Item
                  value="support-centre"
                  onSelect={() => runCommand(() => router.push("/support"))}
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                >
                  <LifeBuoy className="w-4 h-4 text-zinc-900" />
                  <span>Centre d’assistance</span>
                </Command.Item>
                <Command.Item
                  value="support-ticket-new"
                  onSelect={() => runCommand(() => router.push("/support/new"))}
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                >
                  <PlusCircle className="w-4 h-4 text-zinc-900" />
                  <span>Signaler un bug / Créer un ticket</span>
                </Command.Item>
                <Command.Item
                  value="support-tickets"
                  onSelect={() =>
                    runCommand(() => router.push("/support/tickets"))
                  }
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                >
                  <LifeBuoy className="w-4 h-4 text-zinc-900" />
                  <span>Mes tickets &amp; Historique</span>
                </Command.Item>
                <Command.Item
                  value="support-stats"
                  onSelect={() =>
                    runCommand(() => router.push("/support/stats"))
                  }
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors"
                >
                  <BarChart3 className="w-4 h-4 text-amber-600" />
                  <span>Statistiques et analyse de l’assistance</span>
                </Command.Item>
              </Command.Group>

              <Command.Group
                heading="Changelog mAI"
                className="text-xs font-semibold text-slate-500 px-2 pt-4 pb-2"
              >
                {changelogs?.mAI?.map((change) => (
                  <Command.Item
                    key={`mai-${change.version}`}
                    value={`changelog-mai-${change.version}`}
                    onSelect={() =>
                      runCommand(() => router.push("/changelog/mai"))
                    }
                    className="flex flex-col px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors mb-1"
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
                heading="Changelog mSearch"
                className="text-xs font-semibold text-slate-500 px-2 pt-4 pb-2"
              >
                {changelogs?.mSearch?.map((change) => (
                  <Command.Item
                    key={`msearch-${change.version}`}
                    value={`changelog-msearch-${change.version}`}
                    onSelect={() =>
                      runCommand(() => router.push("/changelog/msearch"))
                    }
                    className="flex flex-col px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors mb-1"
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
                heading="Actualités"
                className="text-xs font-semibold text-slate-500 px-2 pt-4 pb-2"
              >
                {news?.map((article) => (
                  <Command.Item
                    key={`news-${article.slug}`}
                    value={`news-${article.slug}`}
                    onSelect={() =>
                      runCommand(() => router.push(`/news/${article.slug}`))
                    }
                    className="flex flex-col px-3 py-2 text-sm text-slate-700 rounded-lg cursor-pointer aria-selected:bg-black/5 aria-selected:text-slate-900 transition-colors mb-1"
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
