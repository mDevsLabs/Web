"use client";

import {
  ArrowRightIcon as ArrowRight,
  CalendarIcon as Calendar,
} from "@mdevs/icons";
import Link from "@/components/site/router";
import { NewsMedia } from "@/components/site/ui/media";
import { SiteReveal } from "@/components/site/ui/reveal";
import type { NewsArticle } from "@/lib/site/news";

function formatDateFr(dateStr: string): string {
  if (!dateStr || dateStr.split("-").length !== 3) return dateStr;
  const [year, month, day] = dateStr.split("-");
  return `${day}/${month}/${year}`;
}

export function NewsAndUpdates({ news }: { news: NewsArticle[] }) {
  const latestNews = news.slice(0, 3);

  return (
    <section aria-labelledby="recent-news-heading" className="w-full space-y-6">
      <SiteReveal>
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="space-y-1.5">
            <h2
              className="text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl"
              id="recent-news-heading"
            >
              Dernières actualités
            </h2>
            <p className="max-w-2xl text-sm text-zinc-600 sm:text-base">
              Les trois publications les plus récentes de l&apos;équipe
              mDevsLabs.
            </p>
          </div>

          <Link
            className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-full border border-zinc-300 bg-white px-5 py-2 text-sm font-semibold text-zinc-900 transition-colors hover:bg-zinc-50"
            href="/news"
          >
            Tout voir
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
      </SiteReveal>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-5">
        {latestNews.length > 0 ? (
          latestNews.map((article, index) => (
            <SiteReveal delayMs={Math.min(index * 70, 210)} key={article.slug}>
              <Link
                className="site-card-interactive group flex h-full flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 hover:border-zinc-400"
                href={`/news/${article.slug}`}
              >
                <div>
                  <div className="relative mb-4 h-40 overflow-hidden rounded-xl border border-zinc-100 bg-zinc-100">
                    <NewsMedia
                      alt={article.title}
                      className="h-full w-full object-cover"
                      fill
                      kind={article.imageType}
                      src={article.image || "/site/logo.png"}
                    />
                  </div>

                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600">
                    <span className="rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 font-medium text-zinc-800">
                      {article.category || article.label || "Article"}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar aria-hidden="true" className="h-3.5 w-3.5" />
                      {formatDateFr(article.date)}
                    </span>
                  </div>

                  <h3 className="mb-2 line-clamp-2 text-lg font-bold leading-snug text-zinc-950">
                    {article.title}
                  </h3>

                  <p className="mb-4 line-clamp-3 text-sm leading-relaxed text-zinc-600">
                    {article.description}
                  </p>
                </div>

                <div className="flex items-center justify-between border-t border-zinc-100 pt-3 text-xs font-semibold text-zinc-950">
                  <span>Lire l&apos;article</span>
                  <ArrowRight
                    aria-hidden="true"
                    className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                  />
                </div>
              </Link>
            </SiteReveal>
          ))
        ) : (
          <div className="col-span-full rounded-2xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-600">
            Aucun article publié pour le moment.
          </div>
        )}
      </div>
    </section>
  );
}
