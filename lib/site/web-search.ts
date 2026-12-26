import { sanitizeExternalHttpUrl } from "@/lib/search/url-safety";
import { isYouKeyCoolingDown, recordYouHttpError } from "@/lib/search/you/race";

export interface YouSearchHit {
  description?: string;
  page_age?: string;
  snippets?: string[];
  title?: string;
  url?: string;
}

export interface YouSearchResponse {
  hits?: YouSearchHit[];
  results?: Array<{
    title: string;
    url: string;
    description: string;
    snippets?: string[];
  }>;
}

export function getYouApiKeys(): string[] {
  const keys: string[] = [];
  const getEnv = (name: string): string | undefined => {
    if (typeof process !== "undefined" && process.env) {
      return process.env[name];
    }
  };

  const candidateKeys = [
    getEnv("YOU_API_KEY"),
    getEnv("YOU_API_KEY_1"),
    getEnv("YOU_API_KEY_2"),
    getEnv("YOU_API_KEY_3"),
    getEnv("YOU_API_KEY_4"),
    getEnv("YOU_API_KEY_5"),
    getEnv("YDC_API_KEY"),
  ];

  for (const k of candidateKeys) {
    if (k && k.trim() && !keys.includes(k.trim())) {
      keys.push(k.trim());
    }
  }

  return keys;
}

/**
 * Fallback Web Universel (Google News RSS, Bing News RSS, Wikipedia & DDG)
 */
async function fallbackWebSearch(
  query: string,
  count = 5
): Promise<Array<{ title: string; url: string; snippet: string }>> {
  const results: Array<{ title: string; url: string; snippet: string }> = [];

  // 1. Essai Google News RSS
  try {
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=fr&gl=FR&ceid=FR:fr`;
    const res = await fetch(rssUrl, {
      headers: {
        Accept: "application/rss+xml, text/xml, */*",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      },
    });

    if (res.ok) {
      const xml = await res.text();
      const items = xml.split("<item>");
      for (let i = 1; i < items.length && results.length < count; i++) {
        const block = items[i].split("</item>")[0];
        const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
        const linkMatch =
          block.match(/<link>([\s\S]*?)<\/link>/i) ||
          block.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i);
        const descMatch = block.match(
          /<description>([\s\S]*?)<\/description>/i
        );

        const title = titleMatch
          ? titleMatch[1]
              .replace(/<!\[CDATA\[(.*?)\]\]>/gi, "$1")
              .replace(/<[^>]+>/g, "")
              .trim()
          : "";
        const link = linkMatch
          ? linkMatch[1].replace(/<!\[CDATA\[(.*?)\]\]>/gi, "$1").trim()
          : "";
        const snippet = descMatch
          ? descMatch[1]
              .replace(/<!\[CDATA\[(.*?)\]\]>/gi, "$1")
              .replace(/<[^>]+>/g, "")
              .trim()
          : title;

        // Un flux RSS peut annoncer un lien non HTTP : il est écarté ici,
        // avant d'atteindre le navigateur.
        const safeUrl = sanitizeExternalHttpUrl(link);
        if (title && safeUrl) {
          results.push({
            snippet: snippet || title,
            title,
            url: safeUrl,
          });
        }
      }

      if (results.length > 0) return results;
    }
  } catch (err) {
    console.warn("[WebSearch] Fallback Google News RSS failed:", err);
  }

  // 2. Essai Bing News RSS
  try {
    const bingRssUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`;
    const res = await fetch(bingRssUrl, {
      headers: {
        Accept: "application/rss+xml, text/xml, */*",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
    });

    if (res.ok) {
      const xml = await res.text();
      const items = xml.split("<item>");
      for (let i = 1; i < items.length && results.length < count; i++) {
        const block = items[i].split("</item>")[0];
        const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
        const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
        const descMatch = block.match(
          /<description>([\s\S]*?)<\/description>/i
        );

        const title = titleMatch
          ? titleMatch[1].replace(/<[^>]+>/g, "").trim()
          : "";
        const link = linkMatch ? linkMatch[1].trim() : "";
        const snippet = descMatch
          ? descMatch[1].replace(/<[^>]+>/g, "").trim()
          : title;

        const safeUrl = sanitizeExternalHttpUrl(link);
        if (title && safeUrl) {
          results.push({
            snippet: snippet || title,
            title,
            url: safeUrl,
          });
        }
      }

      if (results.length > 0) return results;
    }
  } catch (err) {
    console.warn("[WebSearch] Fallback Bing RSS failed:", err);
  }

  // 3. Essai Wikipedia Search API
  try {
    const lang = /[éèàùçâêîôû]/i.test(query) ? "fr" : "en";
    const wikiUrl = `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=${count}&namespace=0&format=json`;
    const res = await fetch(wikiUrl, {
      headers: {
        "User-Agent":
          "mAI-WebSearch-Agent/1.0 (https://m-ai.fr; contact@m-ai.fr)",
      },
    });
    if (res.ok) {
      const data = await res.json();
      const titles = data[1] || [];
      const descriptions = data[2] || [];
      const urls = data[3] || [];
      for (let i = 0; i < titles.length && results.length < count; i++) {
        const safeUrl = sanitizeExternalHttpUrl(urls[i]);
        if (safeUrl) {
          results.push({
            snippet: descriptions[i] || `Article Wikipedia sur ${titles[i]}`,
            title: titles[i],
            url: safeUrl,
          });
        }
      }
      if (results.length > 0) return results;
    }
  } catch (err) {
    console.warn("[WebSearch] Fallback Wikipedia failed:", err);
  }

  return results;
}

/**
 * Fallback DuckDuckGo (HTML), puis repli sur fallbackWebSearch.
 */
async function fallbackDuckDuckGoSearch(
  query: string,
  count = 5
): Promise<Array<{ title: string; url: string; snippet: string }>> {
  const results: Array<{ title: string; url: string; snippet: string }> = [];
  const clean = (s: string) =>
    s
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#x27;|&#39;/g, "'")
      .trim();

  try {
    const res = await fetch(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
      {
        headers: {
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
        },
      }
    );

    if (res.ok) {
      const html = await res.text();
      const blocks = html.split(/class="[^"]*result\b[^"]*"/i).slice(1);

      for (const block of blocks) {
        if (results.length >= count) break;

        const linkMatch = block.match(
          /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i
        );
        if (!linkMatch) continue;

        let url = linkMatch[1];
        const uddgMatch = url.match(/[?&]uddg=([^&]+)/);
        if (uddgMatch) {
          try {
            url = decodeURIComponent(uddgMatch[1]);
          } catch {
            continue;
          }
        }
        if (!url.startsWith("http")) url = `https:${url}`;

        const title = clean(linkMatch[2]);
        const safeUrl = sanitizeExternalHttpUrl(url);
        if (!title || !safeUrl) continue;

        const snippetMatch = block.match(
          /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i
        );
        const snippet = snippetMatch ? clean(snippetMatch[1]) : title;

        results.push({ snippet, title, url: safeUrl });
      }
    }
  } catch (err) {
    console.warn("[WebSearch] Fallback DuckDuckGo failed:", err);
  }

  if (results.length > 0) return results;
  return fallbackWebSearch(query, count);
}

export async function executeWebSearch(
  query: string,
  count = 5
): Promise<{
  success: boolean;
  query: string;
  results: Array<{ title: string; url: string; snippet: string }>;
  provider: string;
  error?: string;
}> {
  const trimmedQuery = (query || "").trim();
  if (!trimmedQuery) {
    return {
      error: "La requête de recherche est vide.",
      provider: "you.com",
      query: "",
      results: [],
      success: false,
    };
  }

  const keys = getYouApiKeys();
  let lastError: any = null;

  // 1. Tentative avec les clés You.com (POST https://ydc-index.io/v1/search conforme à l'API You.com)
  if (keys.length > 0) {
    const endpoints = [
      "https://ydc-index.io/v1/search",
      "https://api.ydc-index.io/v1/search",
      "https://api.ydc-index.io/search",
    ];

    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];

      for (const endpointUrl of endpoints) {
        if (isYouKeyCoolingDown(key, endpointUrl)) {
          continue;
        }
        try {
          const res = await fetch(endpointUrl, {
            body: JSON.stringify({
              count,
              query: trimmedQuery,
            }),
            headers: {
              Accept: "application/json",
              "Content-Type": "application/json",
              "User-Agent": "mAI-WebSearch/1.0",
              "X-API-Key": key,
            },
            method: "POST",
            signal: AbortSignal.timeout(8000),
          });

          if (res.ok) {
            const data: any = await res.json().catch(() => null);
            if (data) {
              let rawHits: any[] = [];
              if (data.results && typeof data.results === "object") {
                if (Array.isArray(data.results)) {
                  rawHits = data.results;
                } else {
                  if (Array.isArray(data.results.web))
                    rawHits.push(...data.results.web);
                  if (Array.isArray(data.results.news))
                    rawHits.push(...data.results.news);
                }
              } else if (Array.isArray(data.hits)) {
                rawHits = data.hits;
              } else if (Array.isArray(data.web?.results)) {
                rawHits = data.web.results;
              }

              const formattedResults = rawHits
                .flatMap((hit: any) => {
                  let snippet = "";
                  if (hit.contents?.markdown) {
                    snippet = hit.contents.markdown.slice(0, 300);
                  } else if (
                    hit.snippets &&
                    Array.isArray(hit.snippets) &&
                    hit.snippets.length > 0
                  ) {
                    snippet = hit.snippets.join(" ... ");
                  } else {
                    snippet = hit.description || hit.snippet || hit.text || "";
                  }

                  // Seules les URL HTTP(S) sortent du serveur : `javascript:`
                  // et `data:` ne doivent jamais devenir un `href`.
                  const safeUrl = sanitizeExternalHttpUrl(hit.url || hit.link);
                  if (!safeUrl) return [];

                  return [
                    {
                      snippet: snippet.trim(),
                      title: hit.title || hit.name || "Sans titre",
                      url: safeUrl,
                    },
                  ];
                })
                .filter((item: any) => item.title && item.url);

              if (formattedResults.length > 0) {
                return {
                  provider: "you.com",
                  query: trimmedQuery,
                  results: formattedResults,
                  success: true,
                };
              }
            }
          }

          if (!res.ok) {
            recordYouHttpError({
              endpoint: endpointUrl,
              key,
              status: res.status,
            });
            // Corps lisible uniquement en cas d'erreur (sinon déjà consommé par json())
            const errBody = await res.text().catch(() => "");
            lastError = new Error(
              `HTTP ${res.status}: ${errBody.slice(0, 300)}`
            );
          }
        } catch (err: any) {
          lastError = err;
        }
      }
    }
  }

  // 2. Fallback automatique
  const fallbackResults = await fallbackDuckDuckGoSearch(trimmedQuery, count);
  if (fallbackResults.length > 0) {
    return {
      provider: "duckduckgo (fallback)",
      query: trimmedQuery,
      results: fallbackResults,
      success: true,
    };
  }

  return {
    error:
      keys.length === 0
        ? "Aucune clé You.com configurée et le fallback n'a pas pu aboutir."
        : `Échec de la recherche après tentative sur toutes les clés You.com (${lastError?.message || "Erreur inconnue"}).`,
    provider: "you.com",
    query: trimmedQuery,
    results: [],
    success: false,
  };
}
