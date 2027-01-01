import { tool } from "ai";
import { z } from "zod";
import {
  contactHeaders,
  fetchPublicJson,
  fetchPublicText,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";

const EUTILS_BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const headers = contactHeaders("mAI-Web");
const PMID_PATTERN = /^\d{1,12}$/;

function appendNcbiIdentity(url: URL): void {
  url.searchParams.set("tool", "mAI-Web");
  const email = process.env.PUBLIC_API_CONTACT_EMAIL?.trim();
  if (email) {
    url.searchParams.set("email", email);
  }
}

function normalizePmid(raw: string): string | null {
  const clean = raw
    .trim()
    .replace(/^pmid:\s*/i, "")
    .replace(/^https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\//i, "")
    .replace(/\/.*$/, "");
  return PMID_PATTERN.test(clean) ? clean : null;
}

function decodeXmlEntities(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();
}

function stripInlineTags(xml: string): string {
  return decodeXmlEntities(xml.replace(/<[^>]{1,120}>/g, " "));
}

function extractTags(xml: string, tagName: string, max = 30): string[] {
  const results: string[] = [];
  const openTag = `<${tagName}`;
  const closeTag = `</${tagName}>`;
  let cursor = 0;

  while (cursor < xml.length && results.length < max) {
    const start = xml.indexOf(openTag, cursor);
    if (start === -1) break;
    const afterName = xml.charAt(start + openTag.length);
    if (afterName !== ">" && afterName !== " " && afterName !== "\n") {
      cursor = start + openTag.length;
      continue;
    }
    const contentStart = xml.indexOf(">", start);
    if (contentStart === -1) break;
    const end = xml.indexOf(closeTag, contentStart + 1);
    if (end === -1) break;
    const cleaned = stripInlineTags(xml.slice(contentStart + 1, end));
    if (cleaned) {
      results.push(cleaned);
    }
    cursor = end + closeTag.length;
  }
  return results;
}

function extractAbstract(xml: string): string | null {
  const sections: string[] = [];
  const openTag = "<AbstractText";
  const closeTag = "</AbstractText>";
  let cursor = 0;

  while (cursor < xml.length && sections.length < 20) {
    const start = xml.indexOf(openTag, cursor);
    if (start === -1) break;
    const contentStart = xml.indexOf(">", start);
    if (contentStart === -1) break;
    const end = xml.indexOf(closeTag, contentStart + 1);
    if (end === -1) break;
    const attrs = xml.slice(start + openTag.length, contentStart);
    const labelMatch = /Label="([^"]{1,80})"/.exec(attrs);
    const text = stripInlineTags(xml.slice(contentStart + 1, end));
    if (text) {
      sections.push(labelMatch ? `${labelMatch[1]}: ${text}` : text);
    }
    cursor = end + closeTag.length;
  }

  return sections.length > 0 ? truncateText(sections.join("\n\n"), 4000) : null;
}

const esearchSchema = z.object({
  esearchresult: z.object({
    count: z.string().optional(),
    idlist: z.array(z.string()).default([]),
  }),
});

const esummaryDocSchema = z.object({
  articleids: z
    .array(
      z.object({
        idtype: z.string().optional(),
        value: z.string().optional(),
      })
    )
    .optional(),
  authors: z.array(z.object({ name: z.string().optional() })).optional(),
  fulljournalname: z.string().optional(),
  pubdate: z.string().optional(),
  pubtype: z.array(z.string()).optional(),
  source: z.string().optional(),
  title: z.string().optional(),
  uid: z.string(),
});

const elinkSchema = z.object({
  linksets: z
    .array(
      z.object({
        linksetdbs: z
          .array(
            z.object({
              linkname: z.string().optional(),
              links: z.array(z.union([z.string(), z.number()])).optional(),
            })
          )
          .optional(),
      })
    )
    .optional(),
});

type PubmedSummary = {
  authors: string[];
  doi: string | null;
  journal: string | null;
  pmcid: string | null;
  pmid: string;
  pubDate: string | null;
  pubTypes: string[];
  title: string;
  url: string;
};

async function fetchSummaries(
  pmids: string[]
): Promise<
  { articles: PubmedSummary[]; ok: true } | { error: string; ok: false }
> {
  if (pmids.length === 0) {
    return { articles: [], ok: true };
  }
  const url = new URL(`${EUTILS_BASE}/esummary.fcgi`);
  url.searchParams.set("db", "pubmed");
  url.searchParams.set("retmode", "json");
  url.searchParams.set("id", pmids.join(","));
  appendNcbiIdentity(url);

  const result = await fetchPublicJson<unknown>(url.href, headers, {
    timeoutMs: 12_000,
  });
  if (!result.ok) {
    return { error: result.error, ok: false };
  }

  const root =
    result.data && typeof result.data === "object"
      ? (result.data as { result?: Record<string, unknown> }).result
      : undefined;
  if (!root || typeof root !== "object") {
    return { error: "Réponse invalide de PubMed (esummary).", ok: false };
  }

  const articles: PubmedSummary[] = [];
  for (const pmid of pmids) {
    const rawDoc = root[pmid];
    const parsed = esummaryDocSchema.safeParse(rawDoc);
    if (!parsed.success) continue;
    const doc = parsed.data;
    const doi =
      doc.articleids?.find((item) => item.idtype === "doi")?.value ?? null;
    const pmcid =
      doc.articleids?.find((item) => item.idtype === "pmc")?.value ?? null;
    articles.push({
      authors: (doc.authors ?? [])
        .map((author) => author.name)
        .filter((name): name is string => Boolean(name))
        .slice(0, 8),
      doi,
      journal: doc.fulljournalname ?? doc.source ?? null,
      pmcid,
      pmid: doc.uid,
      pubDate: doc.pubdate ?? null,
      pubTypes: (doc.pubtype ?? []).slice(0, 5),
      title: stripInlineTags(doc.title ?? "Sans titre"),
      url: `https://pubmed.ncbi.nlm.nih.gov/${doc.uid}/`,
    });
  }

  return { articles, ok: true };
}

export const searchPubmedArticles = tool({
  description:
    "Recherche des articles biomédicaux et de santé dans PubMed (NCBI E-utilities) avec filtres de dates et tri par pertinence ou récence.",
  execute: async ({ limit, query, sort, start, yearFrom, yearTo }) => {
    if (yearFrom !== undefined && yearTo !== undefined && yearFrom > yearTo) {
      return { error: "yearFrom doit être inférieur ou égal à yearTo." };
    }

    let term = query.trim();
    if (yearFrom !== undefined || yearTo !== undefined) {
      const from = yearFrom ?? 1900;
      const to = yearTo ?? 2030;
      term = `(${term}) AND ("${from}"[Date - Publication] : "${to}"[Date - Publication])`;
    }

    const searchUrl = new URL(`${EUTILS_BASE}/esearch.fcgi`);
    searchUrl.searchParams.set("db", "pubmed");
    searchUrl.searchParams.set("retmode", "json");
    searchUrl.searchParams.set("term", term);
    searchUrl.searchParams.set("retmax", String(limit));
    searchUrl.searchParams.set("retstart", String(start));
    searchUrl.searchParams.set(
      "sort",
      sort === "date" ? "pub_date" : "relevance"
    );
    appendNcbiIdentity(searchUrl);

    const searchResult = await fetchPublicJson<unknown>(
      searchUrl.href,
      headers,
      { timeoutMs: 12_000 }
    );
    if (!searchResult.ok) {
      return { error: searchResult.error };
    }
    const parsed = esearchSchema.safeParse(searchResult.data);
    if (!parsed.success) {
      return { error: "Réponse invalide de PubMed (esearch)." };
    }

    const pmids = parsed.data.esearchresult.idlist.filter((id) =>
      PMID_PATTERN.test(id)
    );
    const totalRaw = Number.parseInt(
      parsed.data.esearchresult.count ?? "0",
      10
    );
    const total = Number.isFinite(totalRaw) ? totalRaw : pmids.length;

    const summaryResult = await fetchSummaries(pmids);
    if (!summaryResult.ok) {
      return { error: summaryResult.error };
    }

    return {
      articles: summaryResult.articles,
      hasMore: start + pmids.length < total,
      nextStart: start + pmids.length,
      source: sourceRef(searchUrl.href, "PubMed (NCBI) — Recherche"),
      total,
    };
  },
  inputSchema: z.object({
    limit: z.number().int().min(1).max(20).default(8),
    query: z.string().trim().min(1).max(240),
    sort: z.enum(["relevance", "date"]).default("relevance"),
    start: z.number().int().min(0).max(1000).default(0),
    yearFrom: z.number().int().min(1800).max(2030).optional(),
    yearTo: z.number().int().min(1800).max(2030).optional(),
  }),
});

export const getPubmedArticle = tool({
  description:
    "Récupère la fiche détaillée et le résumé complet (abstract) d'un article PubMed par son identifiant PMID ou URL.",
  execute: async ({ pmid }) => {
    const cleanPmid = normalizePmid(pmid);
    if (!cleanPmid) {
      return {
        error: "Identifiant PMID invalide (chiffres uniquement, ex. 31428826).",
      };
    }

    const url = new URL(`${EUTILS_BASE}/efetch.fcgi`);
    url.searchParams.set("db", "pubmed");
    url.searchParams.set("retmode", "xml");
    url.searchParams.set("id", cleanPmid);
    appendNcbiIdentity(url);

    const result = await fetchPublicText(url.href, headers, {
      timeoutMs: 12_000,
    });
    if (!result.ok) {
      return { error: result.error };
    }
    const xml = result.data;
    if (!xml.includes("<PubmedArticle")) {
      return { error: `Article PubMed introuvable : PMID ${cleanPmid}.` };
    }

    const title = extractTags(xml, "ArticleTitle", 1)[0] ?? "Sans titre";
    const journal = extractTags(xml, "Title", 1)[0] ?? null;
    const year = extractTags(xml, "Year", 1)[0] ?? null;
    const meshTerms = extractTags(xml, "DescriptorName", 15);
    const keywords = extractTags(xml, "Keyword", 12);
    const doiMatch = /<ArticleId IdType="doi">([^<]{1,160})<\/ArticleId>/.exec(
      xml
    );
    const pmcMatch = /<ArticleId IdType="pmc">([^<]{1,40})<\/ArticleId>/.exec(
      xml
    );
    const lastNames = extractTags(xml, "LastName", 12);
    const foreNames = extractTags(xml, "ForeName", 12);
    const authors = lastNames.map((last, idx) =>
      foreNames[idx] ? `${foreNames[idx]} ${last}` : last
    );
    const articleUrl = `https://pubmed.ncbi.nlm.nih.gov/${cleanPmid}/`;

    return {
      article: {
        abstract: extractAbstract(xml),
        authors,
        doi: doiMatch?.[1] ? decodeXmlEntities(doiMatch[1]) : null,
        journal,
        keywords,
        meshTerms,
        pmcid: pmcMatch?.[1] ? decodeXmlEntities(pmcMatch[1]) : null,
        pmid: cleanPmid,
        title,
        url: articleUrl,
        year,
      },
      source: sourceRef(articleUrl, `PubMed:${cleanPmid}`),
    };
  },
  inputSchema: z.object({
    pmid: z.string().trim().min(1).max(160),
  }),
});

export const getPubmedRelatedArticles = tool({
  description:
    "Trouve des articles biomédicaux similaires à un article PubMed donné (via NCBI ELink).",
  execute: async ({ limit, pmid }) => {
    const cleanPmid = normalizePmid(pmid);
    if (!cleanPmid) {
      return {
        error: "Identifiant PMID invalide (chiffres uniquement, ex. 31428826).",
      };
    }

    const url = new URL(`${EUTILS_BASE}/elink.fcgi`);
    url.searchParams.set("dbfrom", "pubmed");
    url.searchParams.set("db", "pubmed");
    url.searchParams.set("linkname", "pubmed_pubmed");
    url.searchParams.set("retmode", "json");
    url.searchParams.set("id", cleanPmid);
    appendNcbiIdentity(url);

    const result = await fetchPublicJson<unknown>(url.href, headers, {
      timeoutMs: 12_000,
    });
    if (!result.ok) {
      return { error: result.error };
    }
    const parsed = elinkSchema.safeParse(result.data);
    if (!parsed.success) {
      return { error: "Réponse invalide de PubMed (elink)." };
    }

    const rawLinks =
      parsed.data.linksets?.[0]?.linksetdbs?.find(
        (db) => db.linkname === "pubmed_pubmed"
      )?.links ?? [];
    const relatedIds = rawLinks
      .map((id) => String(id))
      .filter((id) => id !== cleanPmid && PMID_PATTERN.test(id))
      .slice(0, limit);

    const summaryResult = await fetchSummaries(relatedIds);
    if (!summaryResult.ok) {
      return { error: summaryResult.error };
    }

    return {
      articles: summaryResult.articles,
      pmid: cleanPmid,
      source: sourceRef(
        `https://pubmed.ncbi.nlm.nih.gov/?linkname=pubmed_pubmed&from_uid=${cleanPmid}`,
        `PubMed — Articles liés à ${cleanPmid}`
      ),
      total: relatedIds.length,
    };
  },
  inputSchema: z.object({
    limit: z.number().int().min(1).max(15).default(6),
    pmid: z.string().trim().min(1).max(160),
  }),
});
