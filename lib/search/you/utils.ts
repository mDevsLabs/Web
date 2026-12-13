import "server-only";

import { isHttpUrl } from "./http";
import type { SearchNewsHit, SearchWebHit } from "./types";

/**
 * Déduplique les actualités par URL, en gardant la première occurrence.
 *
 * Trois flux peuvent rendre le même article (You.com, Google News, GDELT) :
 * sans cette passe, l'onglet « Actualités » afficherait trois fois le même
 * titre et l'utilisateur croirait à une redondance du moteur.
 */
export function dedupeNews(hits: SearchNewsHit[]): SearchNewsHit[] {
  const seen = new Set<string>();
  return hits.filter((hit) => {
    const key = hit.url.trim();
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export function unwrapRedirectParam(rawUrl: string, paramName: string): string {
  try {
    const parsed = new URL(rawUrl, "https://example.invalid");
    const target = parsed.searchParams.get(paramName);
    if (target && isHttpUrl(target)) {
      return target;
    }
  } catch {}
  return rawUrl;
}

export function dedupeByUrl(hits: SearchWebHit[]): SearchWebHit[] {
  const vues = new Set<string>();
  return hits.filter((hit) => {
    if (!hit.url) {
      return false;
    }
    let cle = hit.url;
    try {
      const url = new URL(hit.url);
      // Wikipédia encode les espaces en `_` : on normalise pour que
      // « Ada_Lovelace » et « Ada%20Lovelace » ne soient pas deux entrées.
      cle = `${url.hostname}${url.pathname.replace(/_/g, " ").toLowerCase()}`;
    } catch {
      cle = hit.url;
    }
    if (vues.has(cle)) {
      return false;
    }
    vues.add(cle);
    return true;
  });
}
