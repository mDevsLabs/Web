import { tool } from "ai";
import { z } from "zod";
import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";
import manifest from "./index.json";

// Semantic Scholar Graph API, sans clé. Le quota anonyme est partagé et
// modeste : chaque outil ne fait qu'un appel, et le cache partagé de
// `public-api` absorbe les répétitions pendant cinq minutes.

const BASE = "https://api.semanticscholar.org/graph/v1";
const FIELDS =
  "paperId,title,abstract,authors,year,venue,publicationDate,citationCount,referenceCount,url,externalIds,openAccessPdf";
const headers = { "User-Agent": "mAI-Web/1.0" };

type S2Paper = Record<string, unknown>;

function paperView(paper: S2Paper) {
  const authors = Array.isArray(paper.authors)
    ? paper.authors
        .slice(0, 12)
        .map((author) =>
          author && typeof author === "object"
            ? truncateText((author as { name?: unknown }).name, 150)
            : null
        )
        .filter((name): name is string => name !== null)
    : [];
  const externalIds =
    paper.externalIds && typeof paper.externalIds === "object"
      ? (paper.externalIds as Record<string, unknown>)
      : {};
  const openAccess =
    paper.openAccessPdf && typeof paper.openAccessPdf === "object"
      ? (paper.openAccessPdf as { url?: unknown })
      : {};
  return {
    abstract: truncateText(paper.abstract, 3000),
    authors,
    citationCount:
      typeof paper.citationCount === "number" ? paper.citationCount : null,
    doi: truncateText(externalIds.DOI, 200),
    openAccessUrl: truncateText(openAccess.url, 500),
    paperId: truncateText(paper.paperId, 80),
    publicationDate: truncateText(paper.publicationDate, 20),
    referenceCount:
      typeof paper.referenceCount === "number" ? paper.referenceCount : null,
    title: truncateText(paper.title, 500),
    url: truncateText(paper.url, 500),
    venue: truncateText(paper.venue, 200),
    year: typeof paper.year === "number" ? paper.year : null,
  };
}

const paperIdentifierSchema = z
  .string()
  .trim()
  .min(4)
  .max(300)
  .regex(
    /^(?:DOI:10\.\d{4,9}\/\S+|ARXIV:\d{4}\.\d{4,5}|CorpusId:\d+|[0-9a-f]{40})$/i,
    "Identifiant attendu : DOI:…, ARXIV:…, CorpusId:… ou identifiant Semantic Scholar."
  );

export const searchSemanticScholarPapers = tool({
  description:
    "Recherche des articles scientifiques dans Semantic Scholar. Retourne titre, auteurs, année, revue, nombre de citations, DOI et lien. Utile pour une revue de littérature ; ne pas confondre popularité de citations et qualité.",
  execute: async ({ limit, offset, query, year }) => {
    const url = new URL(`${BASE}/paper/search`);
    url.searchParams.set("query", query.trim());
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("offset", String(offset));
    url.searchParams.set("fields", FIELDS);
    if (year?.trim()) url.searchParams.set("year", year.trim());

    const result = await fetchPublicJson<{
      data?: S2Paper[];
      total?: number;
    }>(url.href, headers);
    if (!result.ok) return { error: result.error };
    const papers = (result.data.data ?? []).slice(0, limit).map(paperView);
    const total =
      typeof result.data.total === "number" ? result.data.total : null;
    return {
      hasMore:
        total === null
          ? papers.length >= limit
          : offset + papers.length < total,
      nextOffset: offset + papers.length,
      papers,
      source: sourceRef(url.href, "Semantic Scholar — recherche"),
      total,
    };
  },
  inputSchema: z.object({
    limit: z.number().int().min(1).max(20).default(10),
    offset: z.number().int().min(0).max(1000).default(0),
    query: z.string().trim().min(2).max(200),
    year: z
      .string()
      .trim()
      .max(40)
      .optional()
      .describe("Année ou plage, ex. '2020' ou '2018-2024'"),
  }),
});

export const getSemanticScholarPaper = tool({
  description:
    "Lit la fiche d'un article Semantic Scholar (DOI, arXiv, CorpusId ou identifiant S2) : auteurs, résumé, citations, accès ouvert. Le résumé peut manquer selon les droits de l'éditeur.",
  execute: async ({ paperId }) => {
    const encoded = encodeURIComponent(paperId.trim());
    const url = new URL(`${BASE}/paper/${encoded}`);
    url.searchParams.set("fields", `${FIELDS},tldr,publicationTypes,journal`);
    const result = await fetchPublicJson<S2Paper>(url.href, headers);
    if (!result.ok) return { error: result.error };
    return {
      paper: paperView(result.data),
      source: sourceRef(url.href, "Semantic Scholar — article"),
    };
  },
  inputSchema: z.object({ paperId: paperIdentifierSchema }),
});

export const getSemanticScholarCitations = tool({
  description:
    "Liste les articles qui citent un article Semantic Scholar, avec titre, auteurs, année et lien.",
  execute: async ({ limit, offset, paperId }) => {
    const encoded = encodeURIComponent(paperId.trim());
    const url = new URL(`${BASE}/paper/${encoded}/citations`);
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("offset", String(offset));
    url.searchParams.set(
      "fields",
      "paperId,title,authors,year,venue,url,externalIds,citationCount"
    );
    const result = await fetchPublicJson<{
      data?: Array<{ citingPaper?: S2Paper }>;
      next?: number;
    }>(url.href, headers);
    if (!result.ok) return { error: result.error };
    const citations = (result.data.data ?? [])
      .slice(0, limit)
      .map((row) => (row.citingPaper ? paperView(row.citingPaper) : null))
      .filter((paper): paper is ReturnType<typeof paperView> => paper !== null);
    return {
      citations,
      hasMore: typeof result.data.next === "number",
      nextOffset:
        typeof result.data.next === "number"
          ? result.data.next
          : offset + citations.length,
      source: sourceRef(url.href, "Semantic Scholar — citations"),
    };
  },
  inputSchema: z.object({
    limit: z.number().int().min(1).max(20).default(10),
    offset: z.number().int().min(0).max(1000).default(0),
    paperId: paperIdentifierSchema,
  }),
});

export const semanticScholarPlugin: PluginDefinition = {
  createTools: () => ({
    getSemanticScholarCitations,
    getSemanticScholarPaper,
    searchSemanticScholarPapers,
  }),
  manifest: manifest as PluginManifest,
};
