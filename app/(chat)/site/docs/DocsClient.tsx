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
  "API",
  "Applications",
  "Modèles d'IA",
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
      <div className="relative w-full">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-10" />
        <Input
          aria-label="Rechercher dans la documentation"
          className="w-full !pl-10 !pr-9 !py-3 !rounded-2xl border-white/60 bg-white/40 backdrop-blur-md text-sm text-slate-900 placeholder:text-slate-400 shadow-sm"
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Rechercher un document, guide, API..."
          type="text"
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

      <div className="flex items-center justify-between px-2 text-xs font-semibold text-slate-500 border-b border-black/5 pb-2">
        <span>{filteredDocs.length} document(s) trouvé(s)</span>
        {searchQuery && <Badge tone="accent">Recherche active</Badge>}
      </div>

      <div className="flex flex-col gap-5 max-h-[70vh] overflow-y-auto pr-1 custom-scrollbar">
        {Object.keys(categoriesMap).length === 0 ? (
          <div className="text-center py-8 text-slate-500 text-xs">
            <FileQuestion className="w-8 h-8 mx-auto mb-2 text-slate-400 opacity-60" />
            Aucune catégorie ne correspond à votre recherche.
          </div>
        ) : (
          Object.entries(categoriesMap).map(([category, docs]) => {
            if (docs.length === 0) return null;
            return (
              <div className="flex flex-col gap-2" key={category}>
                <div className="flex items-center justify-between px-2 text-xs font-bold text-slate-800 uppercase tracking-wider">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-zinc-900" />
                    {category}
                  </div>
                  <Badge>{docs.length}</Badge>
                </div>

                <div className="flex flex-col gap-1 pl-1">
                  {docs.map((doc) => {
                    const isSelected = activeDoc?.slug === doc.slug;
                    return (
                      <Button
                        className={`w-full !justify-between !px-3 !py-3 !rounded-2xl !text-xs group ${
                          isSelected
                            ? "!bg-zinc-900 !text-white font-semibold shadow-md shadow-zinc-700/20"
                            : "!text-slate-700 hover:!bg-white/60 hover:!text-slate-900 font-medium"
                        }`}
                        key={doc.slug}
                        onClick={() => selectDoc(doc.slug)}
                        variant={isSelected ? "solid" : "ghost"}
                      >
                        <span className="truncate pr-2 text-left">
                          {doc.title}
                        </span>
                        <ChevronRight
                          className={`w-4 h-4 shrink-0 transition-transform ${
                            isSelected
                              ? "text-white translate-x-0.5"
                              : "text-slate-400 group-hover:translate-x-0.5"
                          }`}
                        />
                      </Button>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </>
  );

  return (
    <div className="flex flex-col gap-10 md:gap-16 w-full">
      {/* Hero Section */}
      <div className="text-left space-y-2 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
        <div>
          <h1 className="text-4xl sm:text-5xl md:text-7xl font-black italic tracking-tighter leading-[0.9] md:leading-[0.85] uppercase text-slate-900">
            Documentation <br className="hidden sm:block" />
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-zinc-700 via-zinc-700 to-zinc-700">
              {titleSpan || "mAI"}
            </span>
          </h1>
          <p className="text-slate-500 text-base md:text-lg font-light mt-2 md:mt-4 max-w-2xl">
            Forfaits, installation des applications, modèles, support, mAI Code
            et spécifications d&apos;API mDevsLabs.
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

      {/* Main Grid Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex lg:col-span-5 flex-col gap-4 bg-white/40 backdrop-blur-md border border-white/60 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] rounded-3xl p-5 transition-all lg:sticky lg:top-28 lg:max-h-[calc(100vh-8rem)]">
          {sidebarContent}
        </aside>

        {/* Volet Principal de Lecture */}
        <main className="lg:col-span-7 bg-white/40 backdrop-blur-md border border-white/60 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] rounded-3xl p-6 md:p-10 min-h-[600px] flex flex-col justify-between">
          {activeDoc ? (
            <div className="flex flex-col gap-6">
              <div className="border-b border-black/10 pb-6 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="accent">{activeDoc.category}</Badge>
                    <span className="inline-flex items-center gap-1 text-slate-500 text-xs font-medium">
                      <Clock className="w-4 h-4 text-slate-400" />
                      {calculateReadingTime(activeDoc.content)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-500 text-xs font-medium">
                      <FileText className="w-4 h-4 text-slate-400" />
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
                          <Check className="w-4 h-4 text-zinc-900" />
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

                <h2 className="text-3xl md:text-4xl font-black text-slate-900 tracking-tight">
                  {activeDoc.title}
                </h2>
                <p className="text-slate-600 text-base font-light italic">
                  {activeDoc.description}
                </p>
              </div>

              <div className="prose max-w-none text-slate-800 leading-relaxed font-sans">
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
                            className="text-zinc-900 hover:text-zinc-900 underline font-medium transition-colors"
                            href={targetHref}
                            {...props}
                          >
                            {children}
                          </Link>
                        );
                      }
                      return (
                        <a
                          className="text-zinc-900 hover:text-zinc-900 underline font-medium transition-colors"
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
                        className="border-l-4 border-zinc-700 bg-zinc-50/50 italic p-4 rounded-r-2xl my-6 text-slate-700 shadow-sm"
                        {...props}
                      />
                    ),
                    code: ({ node: _node, className, children, ...props }) => {
                      const isInline = !className;
                      return isInline ? (
                        <code
                          className="bg-zinc-100/60 text-zinc-900 px-1.5 py-0.5 rounded text-xs font-mono font-semibold"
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
                      <h1
                        className="text-2xl md:text-3xl font-black text-slate-900 mt-8 mb-4 border-b border-black/5 pb-2"
                        {...props}
                      />
                    ),
                    h2: ({ node: _node, ...props }) => (
                      <h2
                        className="text-xl md:text-2xl font-bold text-slate-900 mt-6 mb-3 border-b border-black/5 pb-1"
                        {...props}
                      />
                    ),
                    h3: ({ node: _node, ...props }) => (
                      <h3
                        className="text-lg font-semibold text-slate-900 mt-5 mb-2"
                        {...props}
                      />
                    ),
                    h4: ({ node: _node, ...props }) => (
                      <h4
                        className="text-base font-semibold text-slate-900 mt-4 mb-2"
                        {...props}
                      />
                    ),
                    li: ({ node: _node, ...props }) => (
                      <li className="mb-1 text-slate-700" {...props} />
                    ),
                    ol: ({ node: _node, ...props }) => (
                      <ol
                        className="list-decimal list-inside space-y-2 mb-6 text-slate-700 pl-2"
                        {...props}
                      />
                    ),
                    p: ({ node: _node, ...props }) => (
                      <p
                        className="mb-4 text-slate-700 leading-relaxed"
                        {...props}
                      />
                    ),
                    pre: ({ node: _node, ...props }) => (
                      <pre
                        className="bg-slate-950 text-slate-100 p-4 rounded-2xl overflow-x-auto my-6 font-mono text-xs border border-slate-800 shadow-md"
                        {...props}
                      />
                    ),
                    table: ({ node: _node, ...props }) => (
                      <div className="overflow-x-auto my-6 rounded-2xl border border-white/60 shadow-sm bg-white/30 backdrop-blur-md">
                        <table
                          className="w-full text-sm text-left text-slate-700 border-collapse"
                          {...props}
                        />
                      </div>
                    ),
                    td: ({ node: _node, ...props }) => (
                      <td
                        className="px-4 py-3 border-b border-black/5 text-slate-700"
                        {...props}
                      />
                    ),
                    th: ({ node: _node, ...props }) => (
                      <th
                        className="px-4 py-3 font-bold text-slate-900 bg-slate-900/5 border-b border-black/10"
                        {...props}
                      />
                    ),
                    ul: ({ node: _node, ...props }) => (
                      <ul
                        className="list-disc list-inside space-y-2 mb-6 text-slate-700 pl-2"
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
        </main>
      </div>
    </div>
  );
}
