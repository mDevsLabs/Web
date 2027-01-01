import {
  ArrowLeftIcon as ArrowLeft,
  CalendarIcon as Calendar,
  ClockIcon as Clock,
  PrinterIcon as Printer,
} from "@mdevs/icons";
import { notFound } from "next/navigation";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArticleToc } from "@/components/site/news/article-toc";
import { ReadingProgress } from "@/components/site/news/reading-progress";
import Link from "@/components/site/router";
import { ArticleAttachmentButton } from "@/components/site/ui/article-attachment";
import { NewsMedia } from "@/components/site/ui/media";
import { getCanonicalUrl } from "@/lib/site/app-url";
import { extractArticleHeadings } from "@/lib/site/article-toc";
import { headingIdFromChildren } from "@/lib/site/markdown-headings";
import { getNewsArticle, getNewsArticles } from "@/lib/site/news";
import { CommentSection, ShareButtons } from "./ArticleClient";

const formatDate = (dateStr: string) => {
  if (!dateStr || dateStr.split("-").length !== 3) return dateStr;
  const [year, month, day] = dateStr.split("-");
  return `${day}/${month}/${year}`;
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const article = getNewsArticle(slug);
  if (!article || article.visibility === "hidden") {
    return { title: "Article introuvable" };
  }
  return {
    description: article.description,
    title: article.title,
  };
}

export async function generateStaticParams() {
  const articles = getNewsArticles();
  return articles.map((article) => ({
    slug: article.slug,
  }));
}

export default async function ArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const resolvedParams = await params;
  const article = getNewsArticle(resolvedParams.slug);

  if (!article || article.visibility === "hidden") {
    notFound();
  }

  const words = article.content.split(/\s+/).filter(Boolean).length;
  const readingMinutes = Math.max(1, Math.round(words / 200));
  const category = article.category || article.label;
  const headings = extractArticleHeadings(article.content);
  // URL absolue calculée côté serveur (sans prop `headers` dynamique, pour
  // préserver le pré-rendu statique / Cache Components).
  const canonicalUrl = getCanonicalUrl(
    undefined,
    `/news/${resolvedParams.slug}`
  );

  return (
    <div className="mx-auto w-full">
      <ReadingProgress />

      <Link
        className="mb-8 inline-flex items-center gap-2 rounded-full border border-white/60 bg-white/40 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur-md transition-all duration-300 hover:bg-white/60 hover:text-slate-900"
        href="/news"
      >
        <ArrowLeft className="h-4 w-4" />
        Retour aux actualités
      </Link>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start xl:grid-cols-[minmax(0,1fr)_300px]">
        <aside className="order-first flex flex-col gap-4 lg:sticky lg:top-[calc(env(safe-area-inset-top,0px)+7.5rem)] lg:order-none lg:col-start-2 lg:row-start-1 lg:max-h-[calc(100dvh-env(safe-area-inset-top,0px)-8.5rem)] lg:self-start">
          <ArticleToc headings={headings} />

          <Link
            className="flex shrink-0 items-center justify-center gap-2 rounded-2xl border border-white/60 bg-white/40 px-4 py-3 text-sm font-semibold text-slate-700 shadow-sm backdrop-blur-md transition-all hover:bg-white/60 hover:text-slate-900"
            href={`/news/${resolvedParams.slug}/print`}
          >
            <Printer className="h-4 w-4" />
            Imprimer / PDF
          </Link>
        </aside>

        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <article className="relative min-w-0 rounded-3xl border border-white/60 bg-white/40 p-5 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] backdrop-blur-md sm:p-8 md:p-12">
            {category && (
              <div className="mb-6">
                <span className="rounded-full border border-white/60 bg-white/40 px-3 py-1 text-xs font-bold uppercase tracking-wider text-slate-800 shadow-sm backdrop-blur-md">
                  {category}
                </span>
              </div>
            )}

            <h1 className="mb-5 text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl">
              {article.title}
            </h1>

            {article.description && (
              <p className="mb-8 text-lg font-light leading-relaxed text-slate-600 md:text-xl">
                {article.description}
              </p>
            )}

            <div className="mb-10 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-black/5 pb-10 text-sm font-medium text-slate-500">
              <span className="flex items-center gap-1.5">
                <Calendar className="h-4 w-4" />
                {formatDate(article.date)}
              </span>
              <span className="flex items-center gap-1.5">
                <Clock className="h-4 w-4" />
                {readingMinutes} min de lecture
              </span>
            </div>

            {article.attachment && (
              <ArticleAttachmentButton attachment={article.attachment} />
            )}

            {article.image && (
              <div
                className={`relative mb-10 h-56 overflow-hidden rounded-2xl border border-zinc-200/80 bg-slate-100 sm:h-72 md:h-80 ${
                  article.image === "/music.png"
                    ? "flex items-center justify-center p-6 sm:p-8"
                    : ""
                }`}
              >
                <NewsMedia
                  alt={article.title}
                  className={
                    article.image === "/music.png"
                      ? "h-full w-full object-contain p-5 sm:p-8"
                      : "h-full w-full object-cover"
                  }
                  fill
                  kind={article.imageType}
                  priority
                  sound
                  src={article.image}
                />
              </div>
            )}

            <div
              className="prose max-w-none font-sans text-[1.05rem] leading-8 text-slate-800"
              id="article-content"
            >
              <Markdown
                components={{
                  a: ({ node: _node, href, children, ...props }) => (
                    <a
                      className="font-medium text-zinc-900 underline decoration-zinc-300 underline-offset-2 transition-colors hover:text-zinc-900"
                      href={href}
                      rel={href?.startsWith("http") ? "noreferrer" : undefined}
                      target={href?.startsWith("http") ? "_blank" : "_self"}
                      {...props}
                    >
                      {children}
                    </a>
                  ),
                  blockquote: ({ node: _node, ...props }) => (
                    <blockquote
                      className="my-8 rounded-r-2xl border-l-4 border-zinc-700 bg-zinc-50/60 px-5 py-4 italic text-slate-700 shadow-sm"
                      {...props}
                    />
                  ),
                  code: ({ node: _node, className, children, ...props }) => {
                    const isInline = !className;
                    return isInline ? (
                      <code
                        className="rounded-md bg-zinc-100/60 px-1.5 py-0.5 font-mono text-[0.9em] font-semibold text-zinc-900"
                        {...props}
                      >
                        {children}
                      </code>
                    ) : (
                      <code
                        className={`${className} font-mono text-sm`}
                        {...props}
                      >
                        {children}
                      </code>
                    );
                  },
                  // Les `id` sont posés ici : sans eux, TOUS les liens `#…` du
                  // sommaire étaient morts (`react-markdown` n'en génère aucun).
                  // `scroll-mt-32` compense la barre de navigation fixe (et son bandeau).
                  h1: ({ node: _node, ...props }) => (
                    <h2
                      className="mb-4 mt-10 scroll-mt-32 border-b border-zinc-200 pb-2 text-2xl font-bold text-zinc-950"
                      id={headingIdFromChildren(props.children)}
                      {...props}
                    />
                  ),
                  h2: ({ node: _node, ...props }) => (
                    <h2
                      className="mb-3 mt-10 scroll-mt-32 border-b border-black/5 pb-1 text-xl font-bold text-slate-900 md:text-2xl"
                      id={headingIdFromChildren(props.children)}
                      {...props}
                    />
                  ),
                  h3: ({ node: _node, ...props }) => (
                    <h3
                      className="mb-2 mt-8 scroll-mt-32 text-lg font-semibold text-slate-900"
                      id={headingIdFromChildren(props.children)}
                      {...props}
                    />
                  ),
                  h4: ({ node: _node, ...props }) => (
                    <h4
                      className="mb-2 mt-6 scroll-mt-32 text-base font-semibold text-slate-900"
                      id={headingIdFromChildren(props.children)}
                      {...props}
                    />
                  ),
                  img: ({ node: _node, src, alt }) =>
                    src ? (
                      <span className="my-8 block overflow-hidden rounded-2xl border border-white/60 bg-slate-100 shadow-md">
                        <NewsMedia
                          alt={alt || "Illustration"}
                          className="h-auto w-full"
                          src={String(src)}
                        />
                      </span>
                    ) : null,
                  li: ({ node: _node, ...props }) => (
                    <li className="mb-1.5 text-slate-700" {...props} />
                  ),
                  ol: ({ node: _node, ...props }) => (
                    <ol
                      className="mb-6 list-decimal space-y-2 pl-5 text-slate-700"
                      {...props}
                    />
                  ),
                  p: ({ node: _node, ...props }) => (
                    <p className="mb-6 leading-8 text-slate-700" {...props} />
                  ),
                  pre: ({ node: _node, ...props }) => (
                    <pre
                      className="my-8 overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950 p-5 font-mono text-sm text-slate-100 shadow-md"
                      {...props}
                    />
                  ),
                  table: ({ node: _node, ...props }) => (
                    <div className="my-8 overflow-x-auto rounded-2xl border border-white/60 bg-white/30 shadow-sm backdrop-blur-md">
                      <table
                        className="w-full border-collapse text-left text-sm text-slate-700"
                        {...props}
                      />
                    </div>
                  ),
                  td: ({ node: _node, ...props }) => (
                    <td
                      className="border-b border-black/5 px-4 py-3 text-slate-700"
                      {...props}
                    />
                  ),
                  th: ({ node: _node, ...props }) => (
                    <th
                      className="border-b border-black/10 bg-slate-900/5 px-4 py-3 font-bold text-slate-900"
                      {...props}
                    />
                  ),
                  ul: ({ node: _node, ...props }) => (
                    <ul
                      className="mb-6 list-disc space-y-2 pl-5 text-slate-700"
                      {...props}
                    />
                  ),
                }}
                remarkPlugins={[remarkGfm]}
              >
                {article.content}
              </Markdown>
            </div>
          </article>

          <ShareButtons
            description={article.description}
            title={article.title}
            url={canonicalUrl}
          />

          <CommentSection articleSlug={resolvedParams.slug} />
        </div>
      </div>
    </div>
  );
}
