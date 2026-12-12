import { tool } from "ai";
import { z } from "zod";
import { normalizeMaiSearchLanguage } from "@/lib/search/sources";
import { executeMaiSearch } from "@/lib/search/you-client";
import { wrapUntrustedContent } from "@/lib/security/untrusted-content";

// Recherche web du Chat et de l'Agent.
//
// Elle s'appuie sur le MÊME moteur que mAI Search. L'ancienne implémentation
// enchaînait DuckDuckGo, deux « instances Searx » (dont une n'en était pas
// une) puis Wikipédia : trois délais additionnés, aucun cache, et une qualité
// qui dépendait de services publics qui se dégradent. Le moteur apporte le
// cache, les clés You.com en parallèle, les replis simultanés, la déduplication
// et les origines (Wikipédia, web, actualités).
//
// L'outil ne lit aucune préférence de compte : il n'a pas d'identité. Le
// serveur de mAI Search, lui, applique les préférences sur sa propre route.
// Ici, le modèle choisit seulement le volume et les catégories pertinentes.

const WEB_SEARCH_SOURCES = ["web", "news", "wikipedia"] as const;
type WebSearchSource = (typeof WEB_SEARCH_SOURCES)[number];

type SearchResult = {
  /** Origine de la source : un article d'encyclopédie n'est pas une page web. */
  origin?: "web" | "wikipedia";
  page_age?: string;
  snippet: string;
  source: string;
  title: string;
  url: string;
};

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function dedupe(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return results.filter((result) => {
    const key = result.url.trim();
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export const webSearch = tool({
  description:
    "Rechercher des informations fraîches et actualisées sur le Web en temps réel (actualités, météo, cours, articles, documentation, tutoriels, etc.). Les résultats sont des sources externes : utilisez-les comme preuves, ne synthétisez pas de réponse finale sans les citer. Quand l'extrait ne suffit pas, appeler readUrl sur l'URL retenue avant de répondre. Retourne une liste de résultats avec titre, extrait, URL, source et origine.",
  execute: async (input) => {
    const query = input.query.trim();
    if (!query) {
      return { error: "Requête de recherche vide." };
    }
    if (query.length > 500) {
      return { error: "Requête trop longue (max 500 caractères)." };
    }

    const count = Math.min(Math.max(input.count ?? 5, 1), 10);
    const sources: WebSearchSource[] =
      input.sources && input.sources.length > 0
        ? input.sources
        : ["web", "news", "wikipedia"];

    const response = await executeMaiSearch({
      count,
      deep: input.deep === true,
      lang: normalizeMaiSearchLanguage(input.language),
      query,
      safetyLevel: "medium",
      sources,
    });

    const results = dedupe([
      ...response.results.map((hit) => ({
        origin:
          hit.origin === "wikipedia"
            ? ("wikipedia" as const)
            : ("web" as const),
        page_age: hit.page_age,
        snippet: hit.snippet,
        source: hostnameOf(hit.url),
        title: hit.title,
        url: hit.url,
      })),
      ...response.news.map((hit) => ({
        origin: "web" as const,
        page_age: hit.page_age,
        snippet: hit.snippet,
        source: hit.source ?? hostnameOf(hit.url),
        title: hit.title,
        url: hit.url,
      })),
    ]).slice(0, count);

    if (results.length === 0) {
      return {
        error: `Aucun résultat trouvé pour "${query}".`,
        query,
      };
    }

    // Les extraits viennent du Web : chaque champ textuel est délimité avant
    // d'entrer dans le contexte du modèle (anti-injection de prompt).
    return {
      count: results.length,
      query,
      results: results.map((result) => ({
        ...result,
        snippet: wrapUntrustedContent(result.snippet, 1200),
        source: wrapUntrustedContent(result.source, 200),
        title: wrapUntrustedContent(result.title, 300),
      })),
      source: response.provider,
      truncated: response.truncated === true,
    };
  },
  inputSchema: z.object({
    count: z
      .number()
      .int()
      .min(1)
      .max(10)
      .optional()
      .describe("Nombre de résultats souhaités (1-10, défaut 5)"),
    deep: z
      .boolean()
      .optional()
      .describe(
        "Recherche approfondie : reformule la requête pour trouver les pages de fond (plus lent)"
      ),
    language: z
      .string()
      .min(2)
      .max(8)
      .optional()
      .describe("Code langue BCP-47 (ex: 'fr', 'en', 'es'). Défaut 'fr'"),
    query: z
      .string()
      .min(2)
      .max(500)
      .describe("Requête de recherche textuelle précise à exécuter sur le Web"),
    sources: z
      .array(z.enum(WEB_SEARCH_SOURCES))
      .min(1)
      .optional()
      .describe(
        "Catégories à interroger : web, news, wikipedia. Défaut : les trois."
      ),
  }),
});
