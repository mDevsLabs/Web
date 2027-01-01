"use client";

import {
  CheckIcon as Check,
  ChevronRightIcon as ChevronRight,
  ClockIcon as Clock,
  CopyIcon as Copy,
  FileQuestionIcon as FileQuestion,
  FileTextIcon as FileText,
  LayersIcon as Layers,
  MenuIcon as Menu,
  SearchIcon as Search,
  Share2Icon as Share2,
  XIcon as X,
} from "@mdevs/icons";
import { Badge } from "@mdevs/ui/primitives/badge";
import { Button } from "@mdevs/ui/primitives/button";
import { Drawer } from "@mdevs/ui/primitives/drawer";
import { EmptyState } from "@mdevs/ui/primitives/empty-state";
import { Input } from "@mdevs/ui/primitives/input";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Link,
  toSiteAbsoluteUrl,
  useSiteRouter,
} from "@/components/site/router";
import { useSitePortalContainer } from "@/components/site/ui/portal-container";
import { useToast } from "@/components/site/ui/toast-provider";
import { type DocMetadata, normalizeText } from "@/lib/site/text-utils";

interface DocsClientProps {
  initialDocs: DocMetadata[];
  titleSpan?: React.ReactNode;
}

const DEFAULT_CATEGORIES = [
  "Applications",
  "Modèles d'IA",
  "Fiches modèles",
  "Guides",
  "Architecture",
] as const;

export function DocsClient({ initialDocs, titleSpan }: DocsClientProps) {
  const router = useSiteRouter();
  const searchParams = useSearchParams();
  const docParam = searchParams.get("doc");
  const { notify } = useToast();
  const portalContainer = useSitePortalContainer();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSlug, setSelectedSlug] = useState<string>(
    docParam || (initialDocs.length > 0 ? initialDocs[0].slug : "")
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  useEffect(() => {
    if (docParam) {
      setSelectedSlug(docParam);
    }
  }, [docParam]);

  const filteredDocs = useMemo(() => {
    if (!searchQuery.trim()) {
      return initialDocs;
    }
    const keywords = normalizeText(searchQuery.trim())
      .split(/\s+/)
      .filter(Boolean);

    if (keywords.length === 0) {
      return initialDocs;
    }

    return initialDocs.filter((doc) => {
      const normalizedTitle = normalizeText(doc.title);
      const normalizedDesc = normalizeText(doc.description);
      const normalizedCat = normalizeText(doc.category);
      const normalizedContent = normalizeText(doc.content);

      return keywords.every(
        (kw) =>
          normalizedTitle.includes(kw) ||
          normalizedDesc.includes(kw) ||
          normalizedCat.includes(kw) ||
          normalizedContent.includes(kw)
      );
    });
  }, [initialDocs, searchQuery]);

  const categoriesMap = useMemo(() => {
    const map: Record<string, DocMetadata[]> = {};
    for (const cat of DEFAULT_CATEGORIES) {
      map[cat] = [];
    }

    for (const doc of filteredDocs) {
      if (!map[doc.category]) {
        map[doc.category] = [];
      }
      map[doc.category].push(doc);
    }

    if (searchQuery.trim()) {
      for (const cat of Object.keys(map)) {
        if (map[cat].length === 0) {
          delete map[cat];
        }
      }
    }

    return map;
  }, [filteredDocs, searchQuery]);

  const activeDoc = useMemo(() => {
    const found = filteredDocs.find((doc) => doc.slug === selectedSlug);
    if (found) return found;
    return filteredDocs.length > 0 ? filteredDocs[0] : null;
  }, [filteredDocs, selectedSlug]);

  const selectDoc = (slug: string) => {
    setSelectedSlug(slug);
    setIsMobileSidebarOpen(false);
    router.replace(`/docs?doc=${encodeURIComponent(slug)}`, { scroll: false });
  };

  const handleCopyContent = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey("content");
      notify({
        title: "Contenu du document copié dans le presse-papier !",
        tone: "success",
      });
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      notify({
        title: "Impossible de copier le contenu.",
        tone: "danger",
      });
    }
  };

  const handleShareDoc = (doc: DocMetadata) => {
    const url = toSiteAbsoluteUrl(`/docs?doc=${encodeURIComponent(doc.slug)}`);
    if (navigator.share) {
      navigator
        .share({
          text: doc.description,
          title: doc.title,
          url,
        })
        .catch(() => undefined);
    } else {
      navigator.clipboard
        .writeText(url)
        .then(() =>
          notify({ title: "Lien du document copié !", tone: "success" })
        )
        .catch(() =>
          notify({ title: "Impossible de copier le lien.", tone: "danger" })
        );
    }
  };

  const calculateReadingTime = (content: string) => {
    const words = content.trim().split(/\s+/).length;
    const minutes = Math.ceil(words / 200);
    return `${Math.max(1, minutes)} min`;
  };

  const sidebarContent = (
    <>
      <div className="relative w-full shrink-0">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none z-10" />
        <Input
          aria-label="Rechercher dans la documentation"
          className="w-full !pl-10 !pr-9 !py-2.5 !rounded-2xl border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 shadow-xs"
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Rechercher un document, guide, modèle..."
          type="search"
          value={searchQuery}
        />
        {searchQuery && (
          <Button
            aria-label="Effacer la recherche"
            className="!absolute right-1.5 top-1/2 -translate-y-1/2 !min-h-7 !p-1.5 rounded-full"
            onClick={() => setSearchQuery("")}
            size="sm"
            variant="ghost"
          >
            <X className="w-4 h-4" />
          </Button>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between px-2 text-xs font-semibold text-zinc-500 dark:text-zinc-400 border-b border-zinc-200 dark:border-zinc-800 pb-2">
        <span>{filteredDocs.length} document(s) trouvé(s)</span>
        {searchQuery && <Badge tone="accent">Recherche active</Badge>}
      </div>

      <nav
        aria-label="Articles de documentation"
        className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-1 custom-scrollbar"
      >
        {Object.keys(categoriesMap).length === 0 ? (
          <div className="text-center py-8 text-zinc-500 dark:text-zinc-400 text-xs">
            <FileQuestion className="w-8 h-8 mx-auto mb-2 text-zinc-400 opacity-60" />
            Aucune catégorie ne correspond à votre recherche.
          </div>
        ) : (
          Object.entries(categoriesMap).map(([category, docs]) => {
            if (docs.length === 0) return null;
            return (
              <div className="flex flex-col gap-2" key={category}>
                <div className="flex items-center justify-between px-2 text-xs font-bold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
                    {category}
                  </div>
                  <Badge>{docs.length}</Badge>
                </div>

                <div className="flex flex-col gap-1">
                  {docs.map((doc) => {
                    const isSelected = activeDoc?.slug === doc.slug;
                    return (
                      <button
                        aria-current={isSelected ? "page" : undefined}
                        className={`group flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs transition-colors ${
                          isSelected
                            ? "bg-zinc-950 text-white font-semibold shadow-xs dark:bg-white dark:text-zinc-950"
                            : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 font-medium dark:text-zinc-300 dark:hover:bg-zinc-800/80 dark:hover:text-white"
                        }`}
                        key={doc.slug}
                        onClick={() => selectDoc(doc.slug)}
                        type="button"
                      >
                        <span className="truncate pr-1">{doc.title}</span>
                        <ChevronRight
                          className={`w-4 h-4 shrink-0 transition-transform ${
                            isSelected
                              ? "text-white/80 dark:text-zinc-950/70 translate-x-0.5"
                              : "text-zinc-400 group-hover:text-zinc-700 dark:text-zinc-500 dark:group-hover:text-zinc-200 group-hover:translate-x-0.5"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </nav>
    </>
  );

  return (
    <div className="flex flex-col gap-8 md:gap-10 w-full">
      {/* Hero Section */}
      <div className="text-left space-y-2 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50 sm:text-4xl md:text-5xl">
            Documentation {titleSpan || "mAI"}
          </h1>
          <p className="text-zinc-600 dark:text-zinc-400 text-base md:text-lg font-light mt-2 md:mt-3 max-w-2xl">
            Forfaits, modes Chat/Agent/Plan/May, création multimédia, mAI Voice,
            Tools, CLI, fiches modèles et support mDevsLabs.
          </p>
        </div>

        <Button
          className="lg:hidden !rounded-2xl font-bold text-sm self-start w-full sm:w-auto"
          onClick={() => setIsMobileSidebarOpen(true)}
          size="lg"
          variant="solid"
        >
          <Menu className="w-4 h-4" />
          Parcourir la documentation
        </Button>

        <Drawer
          className="gap-4 lg:hidden"
          container={portalContainer}
          description="Sélectionnez un guide ou filtrez par mot-clé."
          onOpenChange={setIsMobileSidebarOpen}
          open={isMobileSidebarOpen}
          side="left"
          title="Documentation mAI"
        >
          {sidebarContent}
        </Drawer>
      </div>

      {/* Main Grid Layout : barre latérale fixée en permanence et article élargi */}
      <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-6 lg:gap-8 items-start">
        <aside className="hidden lg:flex flex-col gap-4 self-start rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md shadow-xs p-4 lg:sticky lg:top-[calc(env(safe-area-inset-top,0px)+7.5rem)] lg:h-[calc(100dvh-env(safe-area-inset-top,0px)-8.5rem)]">
          {sidebarContent}
        </aside>

        {/* Volet Principal de Lecture */}
        <article className="min-w-0 rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md shadow-xs p-6 sm:p-8 md:p-10 xl:p-12 min-h-[600px] flex flex-col justify-between">
          {activeDoc ? (
            <div className="flex flex-col gap-6">
              <div className="border-b border-zinc-200 dark:border-zinc-800 pb-6 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="accent">{activeDoc.category}</Badge>
                    <span className="inline-flex items-center gap-1 text-zinc-500 dark:text-zinc-400 text-xs font-medium">
                      <Clock className="w-4 h-4 text-zinc-400" />
                      {calculateReadingTime(activeDoc.content)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-zinc-500 dark:text-zinc-400 text-xs font-medium">
                      <FileText className="w-4 h-4 text-zinc-400" />
                      Ordre : {activeDoc.order}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      onClick={() => handleCopyContent(activeDoc.content)}
                      size="sm"
                      title="Copier le contenu Markdown"
                      variant="outline"
                    >
                      {copiedKey === "content" ? (
                        <>
                          <Check className="w-4 h-4 text-zinc-900 dark:text-zinc-100" />
                          Copié
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          Copier MD
                        </>
                      )}
                    </Button>
                    <Button
                      onClick={() => handleShareDoc(activeDoc)}
                      size="sm"
                      title="Partager ce document"
                      variant="solid"
                    >
                      <Share2 className="w-4 h-4" />
                      Partager
                    </Button>
                  </div>
                </div>

                <h2 className="text-3xl md:text-4xl font-black text-zinc-950 dark:text-zinc-50 tracking-tight">
                  {activeDoc.title}
                </h2>
                <p className="text-zinc-600 dark:text-zinc-400 text-base font-light italic">
                  {activeDoc.description}
                </p>
              </div>

              <div className="prose max-w-none text-zinc-800 dark:text-zinc-200 leading-relaxed font-sans">
                <ReactMarkdown
                  components={{
                    a: ({ node: _node, href, children, ...props }) => {
                      const targetHref = href || "#";
                      if (
                        targetHref.startsWith("/") &&
                        !targetHref.startsWith("//")
                      ) {
                        return (
                          <Link
                            className="text-zinc-950 dark:text-zinc-100 hover:opacity-80 underline decoration-zinc-400 dark:decoration-zinc-600 font-medium transition-opacity"
                            href={targetHref}
                            {...props}
                          >
                            {children}
                          </Link>
                        );
                      }
                      return (
                        <a
                          className="text-zinc-950 dark:text-zinc-100 hover:opacity-80 underline decoration-zinc-400 dark:decoration-zinc-600 font-medium transition-opacity"
                          href={targetHref}
                          rel={
                            targetHref.startsWith("http")
                              ? "noreferrer"
                              : undefined
                          }
                          target={
                            targetHref.startsWith("http") ? "_blank" : "_self"
                          }
                          {...props}
                        >
                          {children}
                        </a>
                      );
                    },
                    blockquote: ({ node: _node, ...props }) => (
                      <blockquote
                        className="border-l-4 border-zinc-700 dark:border-zinc-500 bg-zinc-50 dark:bg-zinc-900/60 italic p-4 rounded-r-2xl my-6 text-zinc-700 dark:text-zinc-300 shadow-xs"
                        {...props}
                      />
                    ),
                    code: ({ node: _node, className, children, ...props }) => {
                      const isInline = !className;
                      return isInline ? (
                        <code
                          className="bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 px-1.5 py-0.5 rounded text-xs font-mono font-semibold"
                          {...props}
                        >
                          {children}
                        </code>
                      ) : (
                        <code
                          className={`${className} font-mono text-xs`}
                          {...props}
                        >
                          {children}
                        </code>
                      );
                    },
                    h1: ({ node: _node, ...props }) => (
                      <h2
                        className="mt-8 mb-4 border-b border-zinc-200 dark:border-zinc-800 pb-2 text-2xl font-bold text-zinc-950 dark:text-zinc-50"
                        {...props}
                      />
                    ),
                    h2: ({ node: _node, ...props }) => (
                      <h2
                        className="text-xl md:text-2xl font-bold text-zinc-950 dark:text-zinc-50 mt-6 mb-3 border-b border-zinc-200/80 dark:border-zinc-800 pb-1.5"
                        {...props}
                      />
                    ),
                    h3: ({ node: _node, ...props }) => (
                      <h3
                        className="text-lg font-semibold text-zinc-950 dark:text-zinc-100 mt-5 mb-2"
                        {...props}
                      />
                    ),
                    h4: ({ node: _node, ...props }) => (
                      <h4
                        className="text-base font-semibold text-zinc-950 dark:text-zinc-100 mt-4 mb-2"
                        {...props}
                      />
                    ),
                    li: ({ node: _node, ...props }) => (
                      <li
                        className="mb-1 text-zinc-700 dark:text-zinc-300"
                        {...props}
                      />
                    ),
                    ol: ({ node: _node, ...props }) => (
                      <ol
                        className="list-decimal list-inside space-y-2 mb-6 text-zinc-700 dark:text-zinc-300 pl-2"
                        {...props}
                      />
                    ),
                    p: ({ node: _node, ...props }) => (
                      <p
                        className="mb-4 text-zinc-700 dark:text-zinc-300 leading-relaxed"
                        {...props}
                      />
                    ),
                    pre: ({ node: _node, ...props }) => (
                      <pre
                        className="bg-zinc-950 text-zinc-100 p-4 rounded-2xl overflow-x-auto my-6 font-mono text-xs border border-zinc-800 shadow-md"
                        {...props}
                      />
                    ),
                    strong: ({ node: _node, ...props }) => (
                      <strong
                        className="font-semibold text-zinc-950 dark:text-zinc-100"
                        {...props}
                      />
                    ),
                    table: ({ node: _node, ...props }) => (
                      <div className="overflow-x-auto my-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-xs bg-white/60 dark:bg-zinc-900/40">
                        <table
                          className="w-full text-sm text-left text-zinc-700 dark:text-zinc-300 border-collapse"
                          {...props}
                        />
                      </div>
                    ),
                    td: ({ node: _node, ...props }) => (
                      <td
                        className="px-4 py-3 border-b border-zinc-200/70 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300"
                        {...props}
                      />
                    ),
                    th: ({ node: _node, ...props }) => (
                      <th
                        className="px-4 py-3 font-bold text-zinc-950 dark:text-zinc-100 bg-zinc-100/80 dark:bg-zinc-900/80 border-b border-zinc-200 dark:border-zinc-800"
                        {...props}
                      />
                    ),
                    ul: ({ node: _node, ...props }) => (
                      <ul
                        className="list-disc list-inside space-y-2 mb-6 text-zinc-700 dark:text-zinc-300 pl-2"
                        {...props}
                      />
                    ),
                  }}
                  remarkPlugins={[remarkGfm]}
                >
                  {activeDoc.content}
                </ReactMarkdown>
              </div>
            </div>
          ) : (
            <EmptyState
              action={
                <Button onClick={() => setSearchQuery("")} variant="solid">
                  Réinitialiser la recherche
                </Button>
              }
              className="my-auto"
              description={`Aucun document ne correspond à la recherche "${searchQuery}". Essayez "forfaits", "installation", "modèles", "support" ou "CLI".`}
              heading="Aucun document trouvé"
            />
          )}
        </article>
      </div>
    </div>
  );
}
