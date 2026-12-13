import "server-only";

import { searchArxiv } from "../arxiv";
import {
  type DedicatedSearchResult,
  sourcesForAllTab,
} from "../dedicated-sources";
import { buildFaviconUrl } from "../favicon";
import { searchGithubRepositories } from "../github";
import {
  MAI_SEARCH_RESULT_COUNT_MAX,
  MAI_SEARCH_SOURCE_KEYS,
  type MaiSearchLanguage,
  type MaiSearchSafetyLevel,
  type MaiSearchSourceKey,
  normalizeMaiSearchLanguage,
  normalizeMaiSearchSafetyLevel,
  normalizeMaiSearchSources,
} from "../sources";
import { isWikipediaArticleUrl } from "../wikipedia";
import { getFromCache, setInCache, type WantedSearchSources } from "./cache";
import { filterBySafety, looksFactual } from "./filters";
import {
  extractVideos,
  fallbackSearch,
  fetchDeepVariants,
  fetchGdeltNews,
  fetchGoogleNews,
  fetchWikiImages,
  fetchWikipediaWeb,
  fetchYouImages,
  fetchYouTubeVideos,
  mergeVideos,
} from "./sources";
import type {
  SearchImageHit,
  SearchNewsHit,
  SearchResponse,
  SearchVideoHit,
  SearchWebHit,
} from "./types";
import { dedupeByUrl, dedupeNews } from "./utils";
import { fetchYouWeb } from "./you";

/**
 * Exécute une recherche complète optimisée (Web, Images, Actualités, Vidéos en parallèle)
 */
export async function executeMaiSearch(params: {
  count?: number;
  /**
   * Recherche approfondie : deux reformulations de la requête partent en
   * parallèle, et leurs résultats rejoignent la liste commune.
   *
   * C'est un MODE, pas une source : il ne change pas ce que l'utilisateur a
   * activé, seulement l'effort consacré à le trouver. Il coûte deux appels de
   * plus au moteur, d'où le choix explicite.
   */
  deep?: boolean;
  lang?: MaiSearchLanguage;
  query: string;
  safetyLevel?: MaiSearchSafetyLevel;
  sources?: MaiSearchSourceKey[];
  type?: "web" | "images" | "news" | "videos" | "all";
}): Promise<SearchResponse> {
  const trimmed = params.query.trim();
  if (!trimmed) {
    return {
      arxiv: [],
      github: [],
      images: [],
      news: [],
      provider: "you.com",
      query: "",
      results: [],
      success: false,
      videos: [],
    };
  }

  const lang = normalizeMaiSearchLanguage(params.lang);
  const safetyLevel = normalizeMaiSearchSafetyLevel(params.safetyLevel);
  // Les sources demandées par l'appelant, ou le type historique. `type`
  // reste lu pour les appelants anciens (l'API publique, le chat).
  const sources = params.sources
    ? normalizeMaiSearchSources(params.sources)
    : normalizeMaiSearchSources(
        params.type === "images"
          ? ["images"]
          : params.type === "news"
            ? ["news"]
            : params.type === "videos"
              ? ["videos"]
              : params.type === "web"
                ? ["web"]
                : // Sans demande explicite, les sources dédiées ne partent pas :
                  // les appelants historiques (outils, tests) n'ont pas à
                  // consommer le quota GitHub anonyme. L'API, elle, transmet
                  // toujours ses sources résolues.
                  sourcesForAllTab(MAI_SEARCH_SOURCE_KEYS)
      );

  const wantWeb = sources.includes("web");
  const wantImages = sources.includes("images");
  const wantNews = sources.includes("news");
  const wantVideos = sources.includes("videos");
  const wantWikipedia = sources.includes("wikipedia");
  const wantGithub = sources.includes("github");
  const wantArxiv = sources.includes("arxiv");

  const count = Math.max(
    1,
    Math.min(params.count || 20, MAI_SEARCH_RESULT_COUNT_MAX)
  );

  /**
   * La clé de cache porte le VOLUME, en seaux.
   *
   * Sans elle, la première recherche venue fixerait la longueur du cache pour
   * toutes les autres : un compte gratuit demandant 50 résultats aurait
   * laissé dans le cache un tableau de 50, qu'un compte Max aurait reçu en
   * attendant 200. Le seau évite l'explosion du cache (une entrée par tranche
   * de 25, pas par valeur exacte) tout en gardant les volumes séparés.
   */
  const countBucket = Math.ceil(count / 25) * 25;
  const deep = params.deep === true;
  const cacheKey = `${sources.join(",")}:${lang}:${safetyLevel}:${deep ? "deep" : "std"}:${countBucket}:${trimmed.toLowerCase()}`;
  const wanted: WantedSearchSources = {
    arxiv: wantArxiv,
    github: wantGithub,
    images: wantImages,
    news: wantNews,
    videos: wantVideos,
    web: wantWeb,
  };
  const cached = getFromCache(cacheKey, count, wanted);
  if (cached) return cached;

  /**
   * Les replis partent EN MÊME TEMPS que les sources principales.
   *
   * Avant, les repli n'étaient pas des replis mais des ÉTAPES : les images
   * attendaient l'échec du moteur, le web attendait l'échec de You.com, les
   * vidéos attendaient l'échec du web. Sur une source lente ou absente, la
   * recherche prenait la somme des délais au lieu du maximum.
   *
   * Les replis sont donc lancés en parallèle et ne sont retenus QUE s'ils
   * apportent quelque chose que les sources principales n'ont pas donné. Le
   * coût est nul quand les sources principales répondent, et le gain est la
   * somme des délais quand elles échouent.
   */
  const [
    webResult,
    imagesResult,
    newsResult,
    wikiResult,
    fallbackResult,
    wikiImagesResult,
    youtubeResult,
    gdeltResult,
    deepResult,
    githubResult,
    arxivResult,
  ] = await Promise.allSettled([
    wantWeb
      ? fetchYouWeb(trimmed, count)
      : Promise.resolve({ hits: [], images: [], news: [] }),
    // Les sources suivent le volume demandé, et chacune à son propre rythme :
    // le flux d'actualité rend au mieux une quincaine de titres, YouTube une
    // dizaine de vidéos. Le plafond du compte s'applique donc PAR SOURCE —
    // une source muette n'en prive pas les autres.
    wantImages
      ? fetchYouImages(trimmed, Math.min(count, 60))
      : Promise.resolve([]),
    wantNews
      ? fetchGoogleNews(trimmed, Math.min(count, 30), lang)
      : Promise.resolve([]),
    wantWikipedia
      ? fetchWikipediaWeb(trimmed, count, lang)
      : Promise.resolve([] as SearchWebHit[]),
    // Repli web : sources généralistes (DuckDuckGo, Bing/Google News), puis
    // Wikipédia en dernier recours.
    wantWeb
      ? fallbackSearch(trimmed, lang, count)
      : Promise.resolve([] as SearchWebHit[]),
    // Repli images : les vignettes de l'encyclopédie.
    wantImages
      ? fetchWikiImages(trimmed, Math.min(count, 12), lang)
      : Promise.resolve([]),
    // Repli vidéos : la recherche YouTube, quand les liens web n'en
    // contiennent aucun.
    wantVideos
      ? fetchYouTubeVideos(trimmed)
      : Promise.resolve([] as SearchVideoHit[]),
    // Second regard sur l'actualité, en parallèle : il ne coûte pas de
    // délai, seulement une requête.
    wantNews
      ? fetchGdeltNews(trimmed, Math.min(count, 30), lang)
      : Promise.resolve([] as SearchNewsHit[]),
    // Reformulations de la recherche approfondie (mode explicite).
    deep && wantWeb
      ? fetchDeepVariants(trimmed, count, lang)
      : Promise.resolve({
          hits: [] as SearchWebHit[],
          images: [] as SearchImageHit[],
          news: [] as SearchNewsHit[],
        }),
    // Catégories dédiées : elles ont leur propre quota et leur propre cache.
    // Le volume est plafonné plus bas que le web, car GitHub refuse au-delà
    // de dix recherches par minute sans jeton et arXiv demande un appel lent.
    wantGithub
      ? searchGithubRepositories(trimmed, {
          limit: Math.min(count, 30),
        })
      : Promise.resolve({ hits: [], truncated: false }),
    wantArxiv
      ? searchArxiv(trimmed, { limit: Math.min(count, 30) })
      : Promise.resolve({ hits: [], truncated: false }),
  ]);

  const webData =
    webResult.status === "fulfilled"
      ? webResult.value
      : { hits: [], images: [], news: [] };
  const dedicatedImages =
    imagesResult.status === "fulfilled" ? imagesResult.value : [];
  // Fusion des trois regards sur l'actualité : You.com (rendu avec le Web),
  // Google News, puis GDELT. L'ordre est celui de la fraîcheur et de la
  // qualité d'extrait ; la déduplication retire les recouvrements.
  const newsHits = dedupeNews([
    ...webData.news,
    ...(newsResult.status === "fulfilled" ? newsResult.value : []),
    ...(gdeltResult.status === "fulfilled" ? gdeltResult.value : []),
  ]);
  const wikiHits = wikiResult.status === "fulfilled" ? wikiResult.value : [];
  const fallbackHits =
    fallbackResult.status === "fulfilled" ? fallbackResult.value : [];
  const wikiImages =
    wikiImagesResult.status === "fulfilled" ? wikiImagesResult.value : [];
  const youtubeVideos =
    youtubeResult.status === "fulfilled" ? youtubeResult.value : [];
  const githubResultat: DedicatedSearchResult =
    githubResult.status === "fulfilled"
      ? githubResult.value
      : { hits: [], truncated: false };
  const arxivResultat: DedicatedSearchResult =
    arxivResult.status === "fulfilled"
      ? arxivResult.value
      : { hits: [], truncated: false };

  const deepData =
    deepResult.status === "fulfilled"
      ? deepResult.value
      : { hits: [], images: [], news: [] };

  let results = webData.hits;
  if (deep && deepData.hits.length > 0) {
    results = dedupeByUrl([...results, ...deepData.hits]);
  }
  let allImages = [...dedicatedImages, ...webData.images, ...deepData.images];

  // Si aucune image reçue, retenir le repli Wikipédia.
  if (allImages.length === 0 && wantImages) {
    allImages.push(...wikiImages);
  }

  // Dédupliquer les images par image_url
  const seenImages = new Set<string>();
  allImages = allImages.filter((img) => {
    if (!img.image_url || seenImages.has(img.image_url)) return false;
    seenImages.add(img.image_url);
    return true;
  });

  const providers = new Set<SearchResponse["provider"]>();
  if (results.length > 0) {
    providers.add("you.com");
  }
  // Une actualité trouvée par un flux de presse est un résultat You.com du
  // point de vue de l'utilisation : c'est `/v1/search` qui l'a rendue, ou une
  // source de remplacement assumée, pas une panne du moteur.
  if (newsHits.length > 0) {
    providers.add("you.com");
  }
  if (wikiHits.length > 0) {
    providers.add("wikipedia");
  }

  // Si aucun résultat Web (ou pas de clé), retenir le repli.
  if (results.length === 0 && wantWeb && fallbackHits.length > 0) {
    results = fallbackHits;
    // Le repli puise désormais le MÊME module Wikipédia que la source à
    // part entière : ses résultats portent donc l'origine « wikipedia ». On
    // ne déclare « fallback » que s'il a bringué quelque chose d'AUTRE que
    // l'encyclopédie (le flux d'actualité) — sinon l'interface afficherait
    // « Mode dégradé » pour des articles d'encyclopédie parfaitement
    // normaux.
    const horsWiki = fallbackHits.some((hit) => hit.origin !== "wikipedia");
    if (horsWiki) {
      providers.add("fallback");
    } else {
      providers.add("wikipedia");
    }
  }

  // Wikipédia est une source à part entière : ses articles viennent
  // s'ajouter aux résultats web, dédupliqués par URL.
  if (wikiHits.length > 0) {
    results = dedupeByUrl([...results, ...wikiHits]);
  }

  // Filtre de sécurité : appliqué APRÈS l'assemblage, donc il retire aussi
  // bien un résultat web sensible qu'un article d'encyclopédie.
  results = filterBySafety(results, safetyLevel);

  // Une requête factuelle sert mieux avec l'encyclopédie en tête : l'article
  // de référence avant les pages qui en parlent.
  const wikiFirst = looksFactual(trimmed) && wikiHits.length > 0;
  if (wikiFirst) {
    results = [
      ...results.filter((hit) => hit.origin === "wikipedia"),
      ...results.filter((hit) => hit.origin !== "wikipedia"),
    ];
  }

  // Les pages de DÉSAMBIGUÏSATION sont des index d'homonymes, pas des
  // articles : elles passent en fin de liste, quel que soit leur rang.
  // Une recherche factuelle les placerait sinon en tête, et la synthèse en
  // tirerait une liste de liens.
  if (results.some((hit) => hit.isDisambiguation)) {
    results = [
      ...results.filter((hit) => !hit.isDisambiguation),
      ...results.filter((hit) => hit.isDisambiguation),
    ];
  }

  // Les vidéos du web et la recherche YouTube se complètent. N'utiliser
  // YouTube qu'en repli laissait l'onglet vide dès qu'un seul lien vidéo
  // traînait dans les pages web — le clic ouvrait alors une liste inutile.
  const videos = wantVideos
    ? mergeVideos(extractVideos(results), youtubeVideos)
    : extractVideos(results);

  // S'assurer que chaque hit a un favicon garanti, et qu'une page
  // d'encyclopédie reste marquée même quand le moteur principal l'a
  // renvoyée sans origine. Sinon l'onglet Wikipédia ne la voit pas.
  results = results.map((r) => ({
    ...r,
    favicon_url: buildFaviconUrl(r.url),
    origin:
      r.origin === "wikipedia" || isWikipediaArticleUrl(r.url)
        ? "wikipedia"
        : r.origin,
  }));

  /**
   * Le nombre de résultats est borne PAR SOURCE, pas au total.
   *
   * `count` est la quantité de liens d'une source que l'interface affiche :
   * c'est la lecture en diagonale qui compte, pas la longueur de la liste.
   * Borner le total aurait vidé l'onglet « Actualités » dès qu'un onglet Web
   * était plein, alors que l'utilisateur n'en demandait pas moins.
   */
  const webResults = results.slice(0, count);
  const newsLimited = newsHits.slice(0, count);
  const imagesLimited = allImages.slice(0, count);
  const videosLimited = videos.slice(0, count);
  const githubHits = wantGithub ? githubResultat.hits.slice(0, count) : [];
  const arxivHits = wantArxiv ? arxivResultat.hits.slice(0, count) : [];

  /**
   * La demande n'a-t-elle pas été satisfaite ?
   *
   * Vrai quand une source a rendu moins de liens que demandé — le moteur
   * tronque, ou la source est simplement muette. L'interface le dit alors :
   * une recherche qui rend 40 liens sur 200 demandés ne doit pas se faire
   * passer pour exhaustive.
   */
  const truncated =
    (wantWeb && webResults.length < count) ||
    (wantNews && newsLimited.length < count) ||
    (wantImages && imagesLimited.length < count) ||
    (wantVideos && videosLimited.length < count) ||
    (wantGithub && githubResultat.truncated) ||
    (wantArxiv && arxivResultat.truncated);

  const provider: SearchResponse["provider"] =
    providers.size > 1
      ? "mixed"
      : providers.size === 1
        ? ([...providers][0] as SearchResponse["provider"])
        : "you.com";

  const response: SearchResponse = {
    arxiv: arxivHits,
    deep,
    ...(githubResultat.error || arxivResultat.error
      ? {
          errors: {
            ...(arxivResultat.error ? { arxiv: arxivResultat.error } : {}),
            ...(githubResultat.error ? { github: githubResultat.error } : {}),
          },
        }
      : {}),
    github: githubHits,
    images: imagesLimited,
    news: newsLimited,
    provider,
    query: trimmed,
    results: webResults,
    success:
      webResults.length > 0 ||
      imagesLimited.length > 0 ||
      newsLimited.length > 0 ||
      videosLimited.length > 0 ||
      githubHits.length > 0 ||
      arxivHits.length > 0,
    truncated,
    videos: videosLimited,
    wikiFirst,
  };

  if (response.success) {
    setInCache(cacheKey, response, {
      arxivTruncated: arxivResultat.truncated,
      fetchedCount: count,
      githubTruncated: githubResultat.truncated,
    });
  }

  return response;
}
