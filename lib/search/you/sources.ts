import "server-only";

import {
  buildFaviconUrl,
  buildFaviconUrlForDomain,
  WIKIPEDIA_FAVICON_URL,
} from "../favicon";
import type { MaiSearchLanguage } from "../sources";
import { cleanSearchSnippet, cleanSearchText } from "../text";
import {
  fetchWikipediaImages,
  searchWikipediaWithSummaries,
} from "../wikipedia";
import { isHttpUrl, readUpstreamJson, readUpstreamText } from "./http";
import {
  getYouApiKeys,
  isYouKeyCoolingDown,
  raceFirst,
  recordYouAttemptFailure,
  recordYouHttpError,
} from "./race";
import type {
  SearchImageHit,
  SearchNewsHit,
  SearchVideoHit,
  SearchWebHit,
} from "./types";
import { dedupeByUrl, dedupeNews, unwrapRedirectParam } from "./utils";
import { fetchYouWeb } from "./you";

/**
 * Région et identifiant de flux du Google News RSS, par langue.
 *
 * Le flux se règle sur un couple région / langue : `hl=fr&gl=FR` et
 * `hl=en&gl=US` ne rendent pas les mêmes titres. Une recherche en anglais
 * sur un flux français perdait la moitié de ses résultats.
 */
const GOOGLE_NEWS_REGION: Record<MaiSearchLanguage, string> = {
  de: "DE",
  en: "US",
  es: "ES",
  fr: "FR",
  it: "IT",
};

const GOOGLE_NEWS_CEID: Record<MaiSearchLanguage, string> = {
  de: "DE:de",
  en: "US:en",
  es: "ES:es",
  fr: "FR:fr",
  it: "IT:it",
};

/**
 * GDELT — actualités mondiales, sans clé.
 *
 * Le flux Google News est le chemin principal, mais il est muet pour certaines
 * requêtes (marques, événements très récents, langues peu couvertes) et il est
 * hébergé par un service qui peut limiter. GDELT indexe la presse mondiale et
 * répond en JSON ouvert : c'est le second regard, pas le remplaçant.
 *
 * `timespan` est borné à une semaine : une « actualité » de trois mois n'en est
 * plus une, et le tri par date n'a de sens que sur une fenêtre courte.
 */
const GDELT_LANGUAGE: Record<MaiSearchLanguage, string> = {
  de: "german",
  en: "english",
  es: "spanish",
  fr: "french",
  it: "italian",
};

export async function fetchGdeltNews(
  query: string,
  limit = 15,
  lang: MaiSearchLanguage = "fr"
): Promise<SearchNewsHit[]> {
  try {
    const url = new URL("https://api.gdeltproject.org/api/v2/doc/doc");
    url.searchParams.set(
      "query",
      `${query} sourcelang:${GDELT_LANGUAGE[lang]}`
    );
    url.searchParams.set("mode", "artlist");
    url.searchParams.set("format", "json");
    url.searchParams.set("maxrecords", String(Math.min(limit, 75)));
    url.searchParams.set("sort", "datedesc");
    url.searchParams.set("timespan", "1week");
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "mAI-Search/1.0" },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) {
      return [];
    }
    const data = await readUpstreamJson<unknown>(res);
    if (data === null) {
      return [];
    }
    const record =
      data && typeof data === "object" ? (data as { articles?: unknown }) : {};
    const articles = Array.isArray(record.articles)
      ? (record.articles as Record<string, unknown>[])
      : [];
    return articles
      .map((article): SearchNewsHit | null => {
        const title = String(article.title ?? "").trim();
        const link = String(article.url ?? "").trim();
        if (!title || !link) {
          return null;
        }
        const domain = String(article.domain ?? "").trim();
        return {
          favicon_url: buildFaviconUrl(link),
          page_age:
            typeof article.seendate === "string" ? article.seendate : undefined,
          snippet: domain ? `Article publié par ${domain}.` : title,
          source: domain || undefined,
          thumbnail_url:
            typeof article.socialimage === "string"
              ? article.socialimage
              : undefined,
          title,
          url: link,
        } satisfies SearchNewsHit;
      })
      .filter((hit): hit is SearchNewsHit => hit !== null)
      .slice(0, limit);
  } catch {
    return [];
  }
}

/**
 * Variantes d'une recherche approfondie.
 *
 * Une seule formulation laisse hors champ ce que l'utilisateur n'a pas pensé
 * à nommer. Deux reformulations suffisent : demander « explication » et
 * « guide » ramène les pages de fond que la requête nue classe derrière des
 * actualités. Au-delà, on paierait trois fois le même résultat.
 */
const DEEP_SUFFIXES: Record<MaiSearchLanguage, readonly string[]> = {
  de: ["erklärt", "vollständiger Leitfaden"],
  en: ["explained in depth", "complete guide"],
  es: ["explicación detallada", "guía completa"],
  fr: ["explication détaillée", "guide complet"],
  it: ["spiegazione dettagliata", "guida completa"],
};

export async function fetchDeepVariants(
  query: string,
  count: number,
  lang: MaiSearchLanguage
): Promise<{
  hits: SearchWebHit[];
  images: SearchImageHit[];
  news: SearchNewsHit[];
}> {
  const parVariante = Math.max(5, Math.ceil(count / 2));
  const resultats = await Promise.allSettled(
    DEEP_SUFFIXES[lang].map((suffix) =>
      fetchYouWeb(`${query} ${suffix}`, parVariante)
    )
  );
  const hits: SearchWebHit[] = [];
  const images: SearchImageHit[] = [];
  const news: SearchNewsHit[] = [];
  for (const resultat of resultats) {
    if (resultat.status === "fulfilled") {
      hits.push(...resultat.value.hits);
      images.push(...resultat.value.images);
      news.push(...resultat.value.news);
    }
  }
  return { hits: dedupeByUrl(hits), images, news: dedupeNews(news) };
}

/**
 * Recherche Images dédiée via You.com
 */
export async function fetchYouImages(
  query: string,
  count = 12
): Promise<SearchImageHit[]> {
  const keys = getYouApiKeys();
  if (keys.length === 0) return [];

  const imageEndpoint = "https://api.you.com/v1/images";
  const activeKeys = keys.filter(
    (key) => !isYouKeyCoolingDown(key, imageEndpoint)
  );
  if (activeKeys.length === 0) return [];

  // Les clés sont essayées EN PARALLÈLE et les perdantes sont immédiatement
  // annulées dès qu'une clé répond. Voir `raceFirst`.
  const resultat = await raceFirst(
    activeKeys.map((key) => async (raceSignal) => {
      if (raceSignal.aborted) {
        return null;
      }
      const timeoutSignal = AbortSignal.timeout(4000);
      const signal = AbortSignal.any([raceSignal, timeoutSignal]);
      try {
        const url = `${imageEndpoint}?q=${encodeURIComponent(query)}&count=${count}`;
        const res = await fetch(url, {
          headers: {
            Accept: "application/json",
            "X-API-Key": key,
          },
          method: "GET",
          signal,
        });

        if (!res.ok) {
          recordYouHttpError({
            endpoint: imageEndpoint,
            key,
            status: res.status,
          });
          return null;
        }
        const data = await readUpstreamJson<any>(res);
        if (data === null) {
          return null;
        }
        const results = data?.images?.results || data?.results || [];
        if (!Array.isArray(results) || results.length === 0) {
          return null;
        }
        return results
          .map((item: any) => ({
            image_url: item.image_url || item.thumbnail || "",
            page_url: item.page_url || "",
            thumbnail:
              item.thumbnail || item.large_thumbnail || item.image_url || "",
            title: item.title || query,
          }))
          .filter((img: SearchImageHit) => img.image_url);
      } catch (error) {
        recordYouAttemptFailure({
          error,
          label: "https://api.you.com/v1/images",
          raceSignal,
          timeoutSignal,
        });
        return null;
      }
    })
  );

  return resultat ?? [];
}

function parseRssNewsItems(
  xml: string,
  limit: number,
  options?: { unwrapUrlParam?: string }
): SearchNewsHit[] {
  const items = xml.split("<item>");
  const newsHits: SearchNewsHit[] = [];

  for (let i = 1; i < items.length && newsHits.length < limit; i++) {
    const block = items[i].split("</item>")[0];
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const linkMatch =
      block.match(/<link>([\s\S]*?)<\/link>/i) ||
      block.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i);
    const descMatch = block.match(/<description>([\s\S]*?)<\/description>/i);
    const pubDateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);

    const title = titleMatch
      ? cleanSearchText(titleMatch[1].replace(/<!\[CDATA\[(.*?)\]\]>/gi, "$1"))
      : "";
    let link = linkMatch
      ? linkMatch[1].replace(/<!\[CDATA\[(.*?)\]\]>/gi, "$1").trim()
      : "";
    if (link && options?.unwrapUrlParam) {
      link = unwrapRedirectParam(link, options.unwrapUrlParam);
    }
    const snippet = descMatch
      ? cleanSearchSnippet(
          descMatch[1].replace(/<!\[CDATA\[(.*?)\]\]>/gi, "$1"),
          400
        )
      : title;
    const source = sourceMatch ? cleanSearchText(sourceMatch[1]) : undefined;
    const page_age = pubDateMatch ? pubDateMatch[1].trim() : undefined;

    if (title && isHttpUrl(link)) {
      newsHits.push({
        favicon_url: buildFaviconUrl(link),
        page_age,
        snippet: snippet || title,
        source,
        title,
        url: link,
      });
    }
  }

  return newsHits;
}

async function fetchDuckDuckGoHtmlWeb(
  query: string,
  limit = 15,
  lang: MaiSearchLanguage = "fr"
): Promise<SearchWebHit[]> {
  try {
    const res = await fetch(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
      {
        headers: {
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": `${lang}-${GOOGLE_NEWS_REGION[lang]},${lang};q=0.9,en;q=0.8`,
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        },
        signal: AbortSignal.timeout(3000),
      }
    );
    if (!res.ok) {
      return [];
    }
    const html = await readUpstreamText(res);
    if (html === null) {
      return [];
    }
    const blocks = html.split(/class="[^"]*result\b[^"]*"/i).slice(1);
    const hits: SearchWebHit[] = [];

    for (const block of blocks) {
      if (hits.length >= limit) {
        break;
      }
      const linkMatch = block.match(
        /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i
      );
      if (!linkMatch) {
        continue;
      }
      let url = unwrapRedirectParam(linkMatch[1], "uddg");
      if (url.startsWith("//")) {
        url = `https:${url}`;
      }
      if (!isHttpUrl(url) || url.includes("duckduckgo.com/y.js")) {
        continue;
      }
      const title = cleanSearchText(linkMatch[2]);
      if (!title) {
        continue;
      }
      const snippetMatch = block.match(
        /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i
      );
      const snippet = snippetMatch
        ? cleanSearchSnippet(snippetMatch[1], 400)
        : title;

      hits.push({
        favicon_url: buildFaviconUrl(url),
        snippet: snippet || title,
        title,
        url,
      });
    }

    return hits;
  } catch {
    return [];
  }
}

async function fetchBingNewsWeb(
  query: string,
  limit = 8
): Promise<SearchWebHit[]> {
  try {
    const res = await fetch(
      `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`,
      {
        headers: {
          Accept: "application/rss+xml, text/xml, */*",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        },
        signal: AbortSignal.timeout(3000),
      }
    );
    if (!res.ok) {
      return [];
    }
    const xml = await readUpstreamText(res);
    if (xml === null) {
      return [];
    }
    return parseRssNewsItems(xml, limit, { unwrapUrlParam: "url" }).map(
      (item) => ({
        favicon_url: item.favicon_url,
        page_age: item.page_age,
        snippet: item.snippet,
        title: item.title,
        url: item.url,
      })
    );
  } catch {
    return [];
  }
}

/**
 * Repli multi-sources Web (DuckDuckGo HTML, Bing News RSS, Google News RSS,
 * puis Wikipédia en dernier recours uniquement).
 *
 * Les sources généralistes partent en parallèle pour éviter qu'une réponse
 * encyclopédique suffise à masquer tout le reste du Web quand You.com est
 * indisponible. Wikipédia reste le dernier filet quand aucune source Web
 * généraliste n'a répondu.
 */
export async function fallbackSearch(
  query: string,
  lang: MaiSearchLanguage = "fr",
  limit = 15
): Promise<SearchWebHit[]> {
  const safeLimit = Math.max(5, Math.min(limit, 30));
  const [ddgRes, bingRes, googleRes] = await Promise.allSettled([
    fetchDuckDuckGoHtmlWeb(query, safeLimit, lang),
    fetchBingNewsWeb(query, 8),
    fetchGoogleNews(query, 8, lang),
  ]);

  const ddgHits = ddgRes.status === "fulfilled" ? ddgRes.value : [];
  const bingHits = bingRes.status === "fulfilled" ? bingRes.value : [];
  const googleHits: SearchWebHit[] =
    googleRes.status === "fulfilled"
      ? googleRes.value.map((item) => ({
          favicon_url: item.favicon_url,
          page_age: item.page_age,
          snippet: item.snippet,
          title: item.title,
          url: item.url,
        }))
      : [];

  const generalWeb = dedupeByUrl([...ddgHits, ...bingHits, ...googleHits]);
  if (generalWeb.length > 0) {
    return generalWeb.slice(0, safeLimit);
  }

  // Dernier recours si aucune source généraliste n'a abouti : Wikipédia.
  return fetchWikipediaWeb(query, 6, lang);
}

export async function fetchGoogleNews(
  query: string,
  limit = 15,
  lang: MaiSearchLanguage = "fr"
): Promise<SearchNewsHit[]> {
  try {
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${lang}&gl=${GOOGLE_NEWS_REGION[lang]}&ceid=${GOOGLE_NEWS_CEID[lang]}`;
    const res = await fetch(rssUrl, {
      headers: {
        Accept: "application/rss+xml, text/xml, */*",
        "User-Agent": "Mozilla/5.0",
      },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return [];
    const xml = await readUpstreamText(res);
    if (xml === null) {
      return [];
    }
    return parseRssNewsItems(xml, limit);
  } catch {
    return [];
  }
}

export function extractVideos(hits: SearchWebHit[]): SearchVideoHit[] {
  const videos: SearchVideoHit[] = [];
  const seen = new Set<string>();

  for (const h of hits) {
    const isVideoSite =
      h.url.includes("youtube.com") ||
      h.url.includes("youtu.be") ||
      h.url.includes("dailymotion.com") ||
      h.url.includes("vimeo.com") ||
      h.url.includes("tiktok.com");

    if (isVideoSite && !seen.has(h.url)) {
      seen.add(h.url);
      let platform = "Vidéo Web";
      if (h.url.includes("youtube.com") || h.url.includes("youtu.be")) {
        platform = "YouTube";
      } else if (h.url.includes("dailymotion.com")) {
        platform = "Dailymotion";
      } else if (h.url.includes("vimeo.com")) {
        platform = "Vimeo";
      } else if (h.url.includes("tiktok.com")) {
        platform = "TikTok";
      }

      let thumbnail = h.thumbnail_url;
      if (
        !thumbnail &&
        (h.url.includes("youtube.com/watch?v=") || h.url.includes("youtu.be/"))
      ) {
        const idMatch = h.url.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        if (idMatch) {
          thumbnail = `https://img.youtube.com/vi/${idMatch[1]}/hqdefault.jpg`;
        }
      }

      videos.push({
        duration: undefined,
        favicon_url: buildFaviconUrl(h.url),
        page_url: h.url,
        platform,
        thumbnail,
        title: h.title,
      });
    }
  }

  return videos;
}

export function mergeVideos(
  primary: SearchVideoHit[],
  extra: SearchVideoHit[]
): SearchVideoHit[] {
  const seen = new Set<string>();
  const merged: SearchVideoHit[] = [];
  for (const video of [...primary, ...extra]) {
    const key = video.page_url?.trim();
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(video);
  }
  return merged;
}

export async function fetchYouTubeVideos(
  query: string,
  limit = 9
): Promise<SearchVideoHit[]> {
  try {
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      {
        headers: {
          "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        },
        signal: AbortSignal.timeout(3500),
      }
    );
    if (!res.ok) return [];
    const html = await readUpstreamText(res);
    if (html === null) {
      return [];
    }
    const videos: SearchVideoHit[] = [];
    const seen = new Set<string>();

    const regex =
      /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})".*?"title":\{"runs":\[\{"text":"(.*?)"/g;
    let match: RegExpExecArray | null = null;
    while ((match = regex.exec(html)) !== null && videos.length < limit) {
      const id = match[1];
      const rawTitle = match[2];
      if (id && rawTitle && !seen.has(id)) {
        seen.add(id);
        const title = rawTitle.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) =>
          String.fromCharCode(Number.parseInt(hex, 16))
        );
        videos.push({
          duration: undefined,
          favicon_url: buildFaviconUrlForDomain("youtube.com"),
          page_url: `https://www.youtube.com/watch?v=${id}`,
          platform: "YouTube",
          thumbnail: `https://img.youtube.com/vi/${id}/hqdefault.jpg`,
          title,
        });
      }
    }
    return videos;
  } catch {
    return [];
  }
}

export async function fetchWikiImages(
  query: string,
  limit = 12,
  lang: MaiSearchLanguage = "fr"
): Promise<SearchImageHit[]> {
  const images = await fetchWikipediaImages(query, { lang, limit });
  return images.map((image) => ({
    image_url: image.image_url,
    page_url: image.page_url,
    thumbnail: image.thumbnail,
    title: image.title,
  }));
}

/**
 * Articles d'encyclopédie, convertis dans la forme des résultats de recherche.
 *
 * Le résumé de l'article est l'extrait affiché : l'extrait de recherche de
 * MediaWiki est trop court pour être informatif, et le résumé du premier
 * paragraphe est exactement ce qu'un lecteur attend d'un résultat.
 *
 * Les pages de DÉSAMBIGUÏSATION sont repoussées en fin de liste : ce sont
 * des index d'homonymes, pas des articles. Une recherche factuelle les
 * placerait en tête, et la synthèse en tirerait une liste de liens.
 */
export async function fetchWikipediaWeb(
  query: string,
  count: number,
  lang: MaiSearchLanguage
): Promise<SearchWebHit[]> {
  const articles = await searchWikipediaWithSummaries(query, {
    lang,
    limit: count,
    withSummaries: Math.min(3, count),
  });
  const hits = articles.map((article) => ({
    favicon_url: WIKIPEDIA_FAVICON_URL,
    isDisambiguation: article.isDisambiguation === true,
    origin: "wikipedia" as const,
    page_age: article.updatedAt,
    snippet: article.summary || article.extract,
    thumbnail_url: article.thumbnail,
    title: article.title,
    url: article.url,
  }));
  return [
    ...hits.filter((hit) => !hit.isDisambiguation),
    ...hits.filter((hit) => hit.isDisambiguation),
  ];
}
