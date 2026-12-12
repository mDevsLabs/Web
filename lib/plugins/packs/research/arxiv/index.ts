import { tool } from "ai";
import { z } from "zod";
import {
  parseArxivAtom,
  parseArxivTotalResults,
} from "@/lib/search/arxiv-parse";
import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  contactHeaders,
  fetchPublicText,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";
import manifest from "./index.json";

const ARXIV_API = "https://export.arxiv.org/api/query";
const headers = contactHeaders("mAI-Web");

/** arXiv attend `YYYYMMDDHHMM`; on couvre la journée entière. */
function arxivDay(date: string, endOfDay: boolean): string {
  return `${date.replaceAll("-", "")}${endOfDay ? "2359" : "0000"}`;
}

function parseEntries(xml: string) {
  return parseArxivAtom(xml).map((entry) => ({
    ...entry,
    summary: truncateText(entry.summary, 2500) ?? "",
    title: truncateText(entry.title, 300) ?? entry.title,
  }));
}

export const arxivSearchPapers = tool({
  description:
    "Recherche des articles scientifiques sur arXiv par mots-clés, auteur ou catégorie (ex. cs.AI).",
  execute: async ({ category, from, limit, query, sortBy, start, to }) => {
    const terms = [`all:${query.trim()}`];
    if (category?.trim()) {
      terms.push(`cat:${category.trim()}`);
    }
    if (from || to) {
      const lower = from ? arxivDay(from, false) : "197001010000";
      const upper = to ? arxivDay(to, true) : "999912312359";
      terms.push(`submittedDate:[${lower} TO ${upper}]`);
    }
    const url = new URL(ARXIV_API);
    url.searchParams.set("search_query", terms.join(" AND "));
    url.searchParams.set("start", String(start));
    url.searchParams.set("max_results", String(limit));
    url.searchParams.set("sortBy", sortBy);
    url.searchParams.set("sortOrder", "descending");

    const result = await fetchPublicText(url.href, headers);
    if (!result.ok) return { error: result.error };
    const papers = parseEntries(result.data);
    const announced = parseArxivTotalResults(result.data);
    const total = announced ?? start + papers.length;
    return {
      hasMore: start + papers.length < total,
      nextStart: start + papers.length,
      papers,
      source: sourceRef(url.href, "Recherche arXiv"),
      total,
    };
  },
  inputSchema: z.object({
    category: z.string().trim().max(40).optional(),
    from: z.iso
      .date()
      .optional()
      .describe("Date de dépôt minimale (YYYY-MM-DD)"),
    limit: z.number().int().min(1).max(20).default(8),
    query: z.string().trim().min(1).max(200),
    sortBy: z
      .enum(["relevance", "submittedDate", "lastUpdatedDate"])
      .default("relevance"),
    start: z.number().int().min(0).max(2000).default(0),
    to: z.iso.date().optional().describe("Date de dépôt maximale (YYYY-MM-DD)"),
  }),
});

export const arxivGetPaper = tool({
  description:
    "Récupère la fiche détaillée d'un préprint arXiv par son identifiant.",
  execute: async ({ arxivId }) => {
    const clean = arxivId
      .trim()
      .replace(/^arxiv:/i, "")
      .replace(/^https?:\/\/arxiv\.org\/(?:abs|pdf)\//i, "")
      .replace(/\.pdf$/i, "");
    if (!/^(?:\d{4}\.\d{4,5}|[a-z-]+\/\d{7})(?:v\d+)?$/i.test(clean)) {
      return { error: "Identifiant arXiv invalide (ex. 2401.12345)." };
    }
    const url = new URL(ARXIV_API);
    url.searchParams.set("id_list", clean);
    const result = await fetchPublicText(url.href, headers);
    if (!result.ok) return { error: result.error };
    const paper = parseEntries(result.data)[0];
    if (!paper) {
      return { error: `Préprint arXiv introuvable : « ${clean} ».` };
    }
    return {
      paper,
      source: sourceRef(paper.url, `arXiv:${paper.id}`),
    };
  },
  inputSchema: z.object({
    arxivId: z.string().trim().min(4).max(80),
  }),
});

export const arxivPlugin: PluginDefinition = {
  createTools: () => ({
    arxivGetPaper,
    arxivSearchPapers,
  }),
  manifest: manifest as PluginManifest,
};
