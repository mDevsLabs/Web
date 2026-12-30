"use client";

import { CalendarIcon as Calendar, PinIcon as Pin } from "@mdevs/icons";
import { useMemo, useState } from "react";
import Link from "@/components/site/router";
import { NewsMedia } from "@/components/site/ui/media";
import { PageSearch } from "@/components/site/ui/search-bar";
import type { NewsArticle } from "@/lib/site/news";

export type NewsListItem = Omit<NewsArticle, "content">;

const ALL_CATEGORIES = "Tout";

const formatDate = (dateStr: string) => {
  if (!dateStr || dateStr.split("-").length !== 3) return dateStr;
  const [year, month, day] = dateStr.split("-");
  return `${day}/${month}/${year}`;
};

function NewsCard({
  article,
  featured = false,
}: {
  article: NewsListItem;
  featured?: boolean;
}) {
  return (
    <Link className="group block h-full" href={`/news/${article.slug}`}>
      <article className="site-card-interactive relative flex h-full flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white p-5 transition-all hover:border-zinc-400">
        <div
          className={`relative mb-4 overflow-hidden rounded-xl border border-zinc-200/80 bg-zinc-100 ${
            featured ? "h-48 md:h-56" : "h-40"
          }`}
        >
          <NewsMedia
            alt={article.title}
            className={
              article.image === "/music.png"
                ? "h-full w-full object-contain p-4 transition-transform duration-300 group-hover:scale-[1.03]"
                : "h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            }
            fill
            kind={article.imageType}
            src={article.image || "/site/logo.png"}
          />
        </div>

        <div className="mb-2.5 flex flex-wrap items-center gap-2 text-[11px]">
          {article.pinned && (
            <span className="inline-flex items-center gap-1 rounded-full bg-zinc-950 px-2.5 py-0.5 font-semibold text-white">
              <Pin aria-hidden="true" className="h-3 w-3" /> Épinglé
            </span>
          )}
          {featured && !article.pinned && (
            <span className="inline-flex items-center rounded-full bg-zinc-950 px-2.5 py-0.5 font-semibold text-white">
              À la une
            </span>
          )}
          {(article.category || article.label) && (
            <span className="rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 font-medium text-zinc-800">
              {article.category || article.label}
            </span>
          )}
        </div>

        <h2
          className={`${
            featured ? "text-lg md:text-xl" : "text-lg"
          } mb-2 font-bold leading-snug text-zinc-950 group-hover:underline`}
        >
          {article.title}
        </h2>

        <p className="mb-4 flex-1 line-clamp-3 text-sm leading-relaxed text-zinc-600">
          {article.description}
        </p>

        <div className="flex items-center gap-1.5 border-t border-zinc-100 pt-3 text-xs font-medium text-zinc-600">
          <Calendar aria-hidden="true" className="h-3.5 w-3.5" />
          <span>{formatDate(article.date)}</span>
        </div>
      </article>
    </Link>
  );
}

export function NewsClient({ articles }: { articles: NewsListItem[] }) {
  const [activeCategory, setActiveCategory] = useState(ALL_CATEGORIES);

  const categories = useMemo(() => {
    const unique = new Set<string>();
    for (const article of articles) {
      if (article.category) unique.add(article.category);
    }
    return [...unique].sort((a, b) => a.localeCompare(b, "fr"));
  }, [articles]);

  const sortedArticles = useMemo(
    () =>
      [...articles].sort(
        (a, b) =>
          Number(b.pinned) - Number(a.pinned) || b.date.localeCompare(a.date)
      ),
    [articles]
  );

  const featured = useMemo(() => {
    const marked = sortedArticles.filter(
      (article) => article.visibility === "featured" || article.pinned
    );
    const pool = marked.length > 0 ? marked : sortedArticles;
    return pool.slice(0, 3);
  }, [sortedArticles]);

  const featuredSlugs = useMemo(
    () => new Set(featured.map((article) => article.slug)),
    [featured]
  );
  const rest = useMemo(
    () => sortedArticles.filter((article) => !featuredSlugs.has(article.slug)),
    [sortedArticles, featuredSlugs]
  );

  const showFeatured = activeCategory === ALL_CATEGORIES;
  const gridArticles = showFeatured
    ? rest
    : sortedArticles.filter((article) => article.category === activeCategory);

  return (
    <div className="mx-auto w-full space-y-8">
      <header className="space-y-4">
        <h1 className="text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl md:text-5xl">
          Actualités
        </h1>

        <p className="max-w-2xl text-base text-zinc-600 md:text-lg">
          Toutes les annonces, lancements et notes de l&apos;équipe mDevsLabs.
        </p>

        {/* Recherche et filtres avant les articles */}
        <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4">
          <PageSearch placeholder="Rechercher une actualité…" type="news" />

          <div
            aria-label="Filtrer par catégorie"
            className="flex flex-wrap gap-2 border-t border-zinc-100 pt-3"
          >
            {[ALL_CATEGORIES, ...categories].map((category) => (
              <button
                aria-pressed={activeCategory === category}
                className={`min-h-[38px] rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  activeCategory === category
                    ? "border-zinc-950 bg-zinc-950 text-white"
                    : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50"
                }`}
                key={category}
                onClick={() => setActiveCategory(category)}
                type="button"
              >
                {category}
              </button>
            ))}
          </div>
        </div>
      </header>

      {showFeatured && featured.length > 0 && (
        <section aria-labelledby="news-featured-heading" className="space-y-4">
          <h2
            className="text-xl font-bold tracking-tight text-zinc-950 md:text-2xl"
            id="news-featured-heading"
          >
            À la une
          </h2>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {featured.map((article) => (
              <NewsCard article={article} featured key={article.slug} />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="news-all-heading" className="space-y-4">
        <h2
          className="text-xl font-bold tracking-tight text-zinc-950 md:text-2xl"
          id="news-all-heading"
        >
          {showFeatured ? "Toutes les publications" : activeCategory}
        </h2>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {gridArticles.length === 0 ? (
            <p className="col-span-full text-sm text-zinc-600">
              Aucune actualité dans cette catégorie.
            </p>
          ) : (
            gridArticles.map((article) => (
              <NewsCard article={article} key={article.slug} />
            ))
          )}
        </div>
      </section>
    </div>
  );
}
