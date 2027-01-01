import "server-only";

import { buildFaviconUrl } from "../favicon";
import { MAI_SEARCH_RESULT_COUNT_MAX } from "../sources";
import { readUpstreamJson } from "./http";
import {
  getYouApiKeys,
  isYouKeyCoolingDown,
  raceFirst,
  recordYouAttemptFailure,
  recordYouHttpError,
  syncYouKeyCooldownsFromRedis,
} from "./race";
import type { SearchImageHit, SearchNewsHit, SearchWebHit } from "./types";
import { dedupeByUrl, dedupeNews } from "./utils";

/** Points d'entrée du moteur, par ordre de préférence. */
const YOU_SEARCH_ENDPOINTS = [
  "https://ydc-index.io/v1/search",
  "https://api.you.com/v1/search",
];

const YOU_REQUEST_TIMEOUT_MS = 6000;
const YOU_RETRY_GET_STATUSES = new Set([400, 405, 422]);

/**
 * Nombre de liens demandés au moteur par UNE requête.
 *
 * Le moteur n'est pas garanti de rendre ce qu'on lui demande : au-delà d'un
 * certain volume, il tronque. La valeur retenue est celle qui fonctionne
 * aujourd'hui de façon fiable — c'est le rythme d'un tour de complément.
 */
const YOU_MAX_PER_REQUEST = 25;

/** Plafond documenté de `/v1/search` pour le paramètre `count` (1..100). */
const YOU_API_COUNT_MAX = 100;

/**
 * Nombre de tours de COMPLÉMENT possibles.
 *
 * Le premier tour demande la cible entière. Si le moteur rend moins que
 * demandé, on relance en répartissant le manque sur les autres clés, en
 * parallèle. La borne existe pour qu'un compte Max ne déclenche pas une
 * avalanche de requêtes : le moteur, lui, a ses propres limites.
 */
const YOU_MAX_FILL_ROUNDS = 4;

type YouWebPayload = {
  hits: SearchWebHit[];
  images: SearchImageHit[];
  news: SearchNewsHit[];
};

function parseYouWebPayload(data: any, query: string): YouWebPayload | null {
  if (!data || typeof data !== "object") {
    return null;
  }

  const hits: SearchWebHit[] = [];
  const images: SearchImageHit[] = [];
  /**
   * Actualités rendues par le MÊME appel que le Web.
   *
   * Elles étaient déjà présentes dans `results.news`, mais fondues dans la
   * liste web : un titre d'actualité s'affichait alors dans l'onglet
   * « Tous » sans jamais alimenter l'onglet « Actualités ». Les garder à
   * part permet de nourrir les deux, sans seconde requête ni délai
   * supplémentaire.
   */
  const youNews: SearchNewsHit[] = [];

  const rawNews = Array.isArray(data.results?.news)
    ? (data.results.news as Record<string, unknown>[])
    : Array.isArray(data.news?.results)
      ? (data.news.results as Record<string, unknown>[])
      : [];
  for (const item of rawNews) {
    const title = String(item.title ?? item.name ?? "").trim();
    const url = String(item.url ?? item.link ?? "").trim();
    if (!title || !url) {
      continue;
    }
    const snippet = String(
      item.description ?? item.snippet ?? item.text ?? ""
    ).trim();
    youNews.push({
      favicon_url: buildFaviconUrl(url),
      page_age:
        typeof item.page_age === "string"
          ? item.page_age
          : typeof item.published_at === "string"
            ? item.published_at
            : undefined,
      snippet: snippet.slice(0, 400),
      source:
        typeof item.source === "string"
          ? item.source
          : (() => {
              try {
                return new URL(url).hostname;
              } catch {}
            })(),
      title,
      url,
    });
  }

  let rawHits: any[] = [];
  if (data.results && typeof data.results === "object") {
    if (Array.isArray(data.results)) {
      rawHits = data.results;
    } else {
      if (Array.isArray(data.results.web)) rawHits.push(...data.results.web);
      if (Array.isArray(data.results.news)) rawHits.push(...data.results.news);
    }
  } else if (Array.isArray(data.hits)) {
    rawHits = data.hits;
  } else if (Array.isArray(data.web?.results)) {
    rawHits = data.web.results;
  }

  for (const hit of rawHits) {
    let snippet = "";
    if (hit.contents?.markdown) {
      snippet = hit.contents.markdown.slice(0, 300);
    } else if (Array.isArray(hit.snippets) && hit.snippets.length > 0) {
      snippet = hit.snippets.join(" ... ");
    } else {
      snippet = hit.description || hit.snippet || hit.text || "";
    }

    const title = hit.title || hit.name || "";
    const url = hit.url || hit.link || "";

    if (title && url) {
      hits.push({
        // L'icône est TOUJOURS reconstruite depuis l'URL du résultat, jamais
        // reprise du moteur : You.com rend des URL du service S2 de Google,
        // déprécié, qui répond 404 et n'est plus autorisé par la CSP. Les
        // reprendre affichait des favicons cassés que le repli local ne
        // pouvait pas rattraper, puisque l'URL semblait valide.
        favicon_url: url ? buildFaviconUrl(url) : undefined,
        page_age: hit.page_age,
        snippet: snippet.trim(),
        thumbnail_url: hit.thumbnail_url || hit.image_url,
        title,
        url,
      });
    }

    // Extraire les images/thumbnails s'il y en a
    if (hit.thumbnail_url || hit.image_url) {
      images.push({
        image_url: hit.image_url || hit.thumbnail_url,
        page_url: url,
        thumbnail: hit.thumbnail_url || hit.image_url,
        title: title || query,
      });
    }
  }

  // Un résultat VIDE n'est pas une réussite : on préfère une autre
  // tentative qui rendrait des liens. Une réponse qui ne porte QUE des
  // actualités reste une réussite pour l'onglet éponyme.
  return hits.length > 0 || youNews.length > 0
    ? { hits, images, news: youNews }
    : null;
}

/**
 * Une requête au moteur, avec UNE clé et UN point d'entrée.
 */
async function fetchYouWebOnce(
  query: string,
  count: number,
  key: string,
  endpoint: string,
  raceSignal?: AbortSignal
): Promise<YouWebPayload | null> {
  if (raceSignal?.aborted || isYouKeyCoolingDown(key, endpoint)) {
    return null;
  }
  const safeCount = Math.max(1, Math.min(count, YOU_API_COUNT_MAX));
  const timeoutSignal = AbortSignal.timeout(YOU_REQUEST_TIMEOUT_MS);
  const requestSignal = raceSignal
    ? AbortSignal.any([raceSignal, timeoutSignal])
    : timeoutSignal;

  try {
    let res = await fetch(endpoint, {
      body: JSON.stringify({ count: safeCount, query }),
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": "mAI-Search/1.0",
        "X-API-Key": key,
      },
      method: "POST",
      signal: requestSignal,
    });

    // Certains comptes ou limites `count` rejettent le POST (400/405/422) :
    // on retente alors en GET avec un volume borné pour éviter un basculement
    // inutile vers le repli.
    if (!res.ok && YOU_RETRY_GET_STATUSES.has(res.status)) {
      if (raceSignal?.aborted) {
        return null;
      }
      const getCount = Math.min(safeCount, YOU_MAX_PER_REQUEST);
      const getUrl = `${endpoint}?query=${encodeURIComponent(query)}&count=${getCount}`;
      res = await fetch(getUrl, {
        headers: {
          Accept: "application/json",
          "User-Agent": "mAI-Search/1.0",
          "X-API-Key": key,
        },
        method: "GET",
        signal: requestSignal,
      });
    }

    if (!res.ok) {
      recordYouHttpError({ endpoint, key, status: res.status });
      return null;
    }
    const data = await readUpstreamJson<any>(res);
    if (data === null) {
      return null;
    }
    return parseYouWebPayload(data, query);
  } catch (error) {
    // Distingue explicitement annulation de course perdue vs timeout réseau réel.
    recordYouAttemptFailure({
      error,
      label: endpoint,
      raceSignal,
      timeoutSignal,
    });
    return null;
  }
}

/**
 * Recherche Web via You.com (ydc-index.io)
 *
 * Le volume demandé peut aller jusqu'à 200 liens par source. Le moteur ne
 * rend pas toujours tout ce qu'on lui demande : la stratégie est donc
 * « un tour large, puis des tours de complément ».
 *
 * - Premier tour : la cible (plafonnée au max API de 100) est demandée, les
 *   clés essayées en parallèle (la première qui réussit gagne).
 * - Tours de complément : seulement si le premier tour a réussi sur un point
 *   d'entrée mais rendu moins que demandé.
 *
 * Le résultat est tronqué quand même : la réponse porte alors
 * `truncated`, et l'interface dit ce qu'elle a obtenu.
 */
export async function fetchYouWeb(
  query: string,
  count = 10
): Promise<YouWebPayload> {
  const keys = getYouApiKeys();
  if (keys.length === 0) return { hits: [], images: [], news: [] };

  const cible = Math.max(1, Math.min(count, MAI_SEARCH_RESULT_COUNT_MAX));
  const premierTour = Math.min(cible, YOU_API_COUNT_MAX);

  /**
   * Un tour = un point d'entrée, essayé avec TOUTES les clés en parallèle.
   *
   * Une seule clé qui échoue ne fait pas échouer le tour. Le point d'entrée
   * suivant n'est tenté que si le courant a entièrement échoué.
   */
  const hits: SearchWebHit[] = [];
  const images: SearchImageHit[] = [];
  const news: SearchNewsHit[] = [];
  let workingEndpoint: string | null = null;

  for (const endpoint of YOU_SEARCH_ENDPOINTS) {
    await syncYouKeyCooldownsFromRedis(keys, endpoint);
    const activeKeys = keys.filter(
      (key) => !isYouKeyCoolingDown(key, endpoint)
    );
    if (activeKeys.length === 0) {
      continue;
    }
    const resultat = await raceFirst(
      activeKeys.map(
        (key) => async (signal) =>
          fetchYouWebOnce(query, premierTour, key, endpoint, signal)
      )
    );
    if (resultat) {
      hits.push(...resultat.hits);
      images.push(...resultat.images);
      news.push(...resultat.news);
      workingEndpoint = endpoint;
      break;
    }
  }

  // Si aucun point d'entrée n'a répondu avec succès, inutile de lancer des
  // tours de complément : le repli multi-sources prend le relais.
  if (!workingEndpoint) {
    return { hits: [], images: [], news: [] };
  }

  // Le moteur a rendu moins que demandé : on complète sur le point d'entrée
  // valide, en arrêtant dès qu'un tour n'apporte plus de nouvelles URLs.
  let uniqueHitsCount = dedupeByUrl(hits).length;
  for (let tour = 1; tour <= YOU_MAX_FILL_ROUNDS; tour++) {
    const manque = cible - uniqueHitsCount;
    if (manque <= 0) {
      break;
    }
    // Rotation des clés : chaque tour commence par une clé différente, pour
    // ne pas marteler la même.
    const decalage = tour % keys.length;
    const clesDuTour = [
      ...keys.slice(decalage),
      ...keys.slice(0, decalage),
    ].slice(0, keys.length);
    const parRequete = Math.max(
      1,
      Math.min(YOU_MAX_PER_REQUEST, Math.ceil(manque / clesDuTour.length))
    );

    const complement = await Promise.allSettled(
      clesDuTour.map((cle) =>
        fetchYouWebOnce(query, parRequete, cle, workingEndpoint)
      )
    );
    for (const resultat of complement) {
      if (resultat.status === "fulfilled" && resultat.value) {
        hits.push(...resultat.value.hits);
        images.push(...resultat.value.images);
        news.push(...resultat.value.news);
      }
    }
    const nextUniqueCount = dedupeByUrl(hits).length;
    if (nextUniqueCount <= uniqueHitsCount) {
      break;
    }
    uniqueHitsCount = nextUniqueCount;
  }

  // Les tours de complément redemandent au moteur une partie de ce qu'il a
  // déjà rendu : sans déduplication, le même lien reviendrait autant de fois
  // qu'il y a eu de tours, et la liste compterait des doublons.
  const uniques = dedupeByUrl(hits);

  return {
    hits: uniques.slice(0, cible),
    images,
    news: dedupeNews(news).slice(0, cible),
  };
}
