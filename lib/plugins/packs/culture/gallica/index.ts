import { tool } from "ai";
import { z } from "zod";
import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  contactHeaders,
  fetchPublicText,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";
import manifest from "./index.json";

const GALLICA_SRU_URL = "https://gallica.bnf.fr/SRU";
const headers = contactHeaders("mAI-Web");
const ARK_ID_PATTERN = /^[a-z0-9]{6,20}$/i;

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

function extractTags(xml: string, tagName: string): string[] {
  const results: string[] = [];
  const openTag = `<${tagName}`;
  const closeTag = `</${tagName}>`;
  let cursor = 0;

  while (cursor < xml.length && results.length < 25) {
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
    const raw = xml.slice(contentStart + 1, end);
    const cleaned = decodeXmlEntities(raw);
    if (cleaned) {
      results.push(cleaned);
    }
    cursor = end + closeTag.length;
  }
  return results;
}

function extractFirstTag(xml: string, tagName: string): string | null {
  return extractTags(xml, tagName)[0] ?? null;
}

function extractRecords(xml: string): string[] {
  const blocks: string[] = [];
  const openTag = "<srw:record>";
  const closeTag = "</srw:record>";
  let cursor = 0;

  while (cursor < xml.length && blocks.length < 30) {
    const start = xml.indexOf(openTag, cursor);
    if (start === -1) break;
    const end = xml.indexOf(closeTag, start + openTag.length);
    if (end === -1) break;
    blocks.push(xml.slice(start + openTag.length, end));
    cursor = end + closeTag.length;
  }
  return blocks;
}

export type GallicaRecord = {
  ark: string | null;
  contributors: string[];
  creators: string[];
  date: string | null;
  description: string | null;
  languages: string[];
  publishers: string[];
  subjects: string[];
  title: string;
  types: string[];
  url: string | null;
};

export function parseGallicaSruXml(xml: string): {
  records: GallicaRecord[];
  total: number;
} {
  const totalRaw = extractFirstTag(xml, "srw:numberOfRecords");
  const totalParsed = totalRaw ? Number.parseInt(totalRaw, 10) : 0;
  const total =
    Number.isFinite(totalParsed) && totalParsed >= 0 ? totalParsed : 0;

  const records = extractRecords(xml).map((block) => {
    const identifiers = extractTags(block, "dc:identifier");
    const gallicaUrl =
      identifiers.find((id) =>
        id.startsWith("https://gallica.bnf.fr/ark:/12148/")
      ) ??
      identifiers.find((id) =>
        id.startsWith("http://gallica.bnf.fr/ark:/12148/")
      ) ??
      null;
    const normalizedUrl = gallicaUrl
      ? gallicaUrl.replace(/^http:\/\//i, "https://")
      : null;
    const arkMatch = normalizedUrl?.match(/ark:\/12148\/([a-z0-9]+)/i);

    return {
      ark: arkMatch ? `ark:/12148/${arkMatch[1]}` : null,
      contributors: extractTags(block, "dc:contributor").slice(0, 6),
      creators: extractTags(block, "dc:creator").slice(0, 6),
      date: extractFirstTag(block, "dc:date"),
      description: truncateText(extractFirstTag(block, "dc:description"), 600),
      languages: extractTags(block, "dc:language").slice(0, 4),
      publishers: extractTags(block, "dc:publisher").slice(0, 4),
      subjects: extractTags(block, "dc:subject").slice(0, 8),
      title:
        truncateText(extractFirstTag(block, "dc:title"), 280) ?? "Sans titre",
      types: extractTags(block, "dc:type").slice(0, 4),
      url: normalizedUrl,
    };
  });

  return { records, total };
}

function sanitizeCqlLiteral(value: string): string {
  return value
    .replaceAll('"', " ")
    .replaceAll("\\", " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeArkId(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/gallica\.bnf\.fr\//i, "")
    .replace(/^ark:\/12148\//i, "")
    .replace(/\/.*$/, "");
  return ARK_ID_PATTERN.test(cleaned) ? cleaned : null;
}

async function runGallicaSru(params: {
  cql: string;
  limit: number;
  startRecord?: number;
}) {
  const url = new URL(GALLICA_SRU_URL);
  url.searchParams.set("operation", "searchRetrieve");
  url.searchParams.set("version", "1.2");
  url.searchParams.set("recordSchema", "dublincore");
  url.searchParams.set("startRecord", String(params.startRecord ?? 1));
  url.searchParams.set("maximumRecords", String(params.limit));
  url.searchParams.set("query", params.cql);

  const result = await fetchPublicText(url.href, headers, {
    timeoutMs: 12_000,
  });
  if (!result.ok) {
    return { error: result.error, ok: false as const };
  }
  const parsed = parseGallicaSruXml(result.data);
  return { ...parsed, ok: true as const, url: url.href };
}

const documentTypeSchema = z.enum([
  "monographie",
  "fascicule",
  "manuscrit",
  "image",
  "carte",
  "partition",
  "son",
  "objet",
]);

function buildDateClauses(yearFrom?: number, yearTo?: number): string[] {
  const clauses: string[] = [];
  if (yearFrom !== undefined) {
    clauses.push(`dc.date >= "${yearFrom}"`);
  }
  if (yearTo !== undefined) {
    clauses.push(`dc.date <= "${yearTo}"`);
  }
  return clauses;
}

export const searchGallicaDocuments = tool({
  description:
    "Recherche des ouvrages, manuscrits, revues, cartes et documents patrimoniaux dans Gallica (Bibliothèque nationale de France) via l'API SRU.",
  execute: async ({
    creator,
    documentType,
    field,
    language,
    limit,
    query,
    startRecord,
    yearFrom,
    yearTo,
  }) => {
    const cleanQuery = sanitizeCqlLiteral(query);
    if (!cleanQuery) {
      return { error: "Requête de recherche Gallica vide." };
    }
    if (yearFrom !== undefined && yearTo !== undefined && yearFrom > yearTo) {
      return { error: "yearFrom doit être inférieur ou égal à yearTo." };
    }

    const clauses = [`${field} all "${cleanQuery}"`];
    if (creator?.trim()) {
      const cleanCreator = sanitizeCqlLiteral(creator);
      if (cleanCreator) {
        clauses.push(`dc.creator all "${cleanCreator}"`);
      }
    }
    if (documentType) {
      clauses.push(`dc.type all "${documentType}"`);
    }
    if (language?.trim()) {
      const cleanLang = sanitizeCqlLiteral(language);
      if (cleanLang) {
        clauses.push(`dc.language all "${cleanLang}"`);
      }
    }
    clauses.push(...buildDateClauses(yearFrom, yearTo));

    const result = await runGallicaSru({
      cql: clauses.join(" and "),
      limit,
      startRecord,
    });
    if (!result.ok) {
      return { error: result.error };
    }

    return {
      documents: result.records,
      hasMore: startRecord + result.records.length <= result.total,
      nextStartRecord: startRecord + result.records.length,
      source: sourceRef(result.url, "Gallica (BnF) — Recherche SRU"),
      total: result.total,
    };
  },
  inputSchema: z.object({
    creator: z.string().trim().max(120).optional(),
    documentType: documentTypeSchema.optional(),
    field: z
      .enum(["gallica", "dc.title", "dc.creator", "dc.subject"])
      .default("gallica"),
    language: z
      .string()
      .trim()
      .max(10)
      .optional()
      .describe("Code langue ISO 639-2 (ex. fre, lat, eng)"),
    limit: z.number().int().min(1).max(20).default(10),
    query: z.string().trim().min(1).max(160),
    startRecord: z.number().int().min(1).max(500).default(1),
    yearFrom: z.number().int().min(500).max(2030).optional(),
    yearTo: z.number().int().min(500).max(2030).optional(),
  }),
});

export const getGallicaDocument = tool({
  description:
    "Récupère la notice bibliographique Dublin Core complète d'un document Gallica à partir de son identifiant ARK (ex. ark:/12148/bpt6k1040174f ou URL Gallica).",
  execute: async ({ arkId }) => {
    const cleanId = normalizeArkId(arkId);
    if (!cleanId) {
      return {
        error:
          "Identifiant ARK Gallica invalide (ex. ark:/12148/bpt6k1040174f).",
      };
    }

    const result = await runGallicaSru({
      cql: `ark all "${cleanId}"`,
      limit: 1,
    });
    if (!result.ok) {
      return { error: result.error };
    }
    const document = result.records[0];
    if (!document) {
      return {
        error: `Document Gallica introuvable pour l'ARK « ${cleanId} ».`,
      };
    }
    const canonicalUrl =
      document.url ?? `https://gallica.bnf.fr/ark:/12148/${cleanId}`;
    return {
      document: { ...document, url: canonicalUrl },
      source: sourceRef(canonicalUrl, `Gallica (BnF) — ${document.title}`),
    };
  },
  inputSchema: z.object({
    arkId: z.string().trim().min(6).max(200),
  }),
});

export const searchGallicaFullText = tool({
  description:
    "Recherche une expression ou un mot-clé directement dans le texte OCR numérisé des documents historiques et littéraires de Gallica.",
  execute: async ({
    creator,
    documentType,
    exactPhrase,
    limit,
    phrase,
    yearFrom,
    yearTo,
  }) => {
    const cleanPhrase = sanitizeCqlLiteral(phrase);
    if (!cleanPhrase) {
      return { error: "Expression de recherche plein texte vide." };
    }
    if (yearFrom !== undefined && yearTo !== undefined && yearFrom > yearTo) {
      return { error: "yearFrom doit être inférieur ou égal à yearTo." };
    }

    const relation = exactPhrase ? "adj" : "all";
    const clauses = [`text ${relation} "${cleanPhrase}"`];
    if (creator?.trim()) {
      const cleanCreator = sanitizeCqlLiteral(creator);
      if (cleanCreator) {
        clauses.push(`dc.creator all "${cleanCreator}"`);
      }
    }
    if (documentType) {
      clauses.push(`dc.type all "${documentType}"`);
    }
    clauses.push(...buildDateClauses(yearFrom, yearTo));

    const result = await runGallicaSru({
      cql: clauses.join(" and "),
      limit,
    });
    if (!result.ok) {
      return { error: result.error };
    }

    return {
      documents: result.records,
      source: sourceRef(result.url, "Gallica (BnF) — Recherche plein texte"),
      total: result.total,
    };
  },
  inputSchema: z.object({
    creator: z.string().trim().max(120).optional(),
    documentType: documentTypeSchema.optional(),
    exactPhrase: z.boolean().default(true),
    limit: z.number().int().min(1).max(20).default(8),
    phrase: z.string().trim().min(2).max(160),
    yearFrom: z.number().int().min(500).max(2030).optional(),
    yearTo: z.number().int().min(500).max(2030).optional(),
  }),
});

export const gallicaPlugin: PluginDefinition = {
  createTools: () => ({
    getGallicaDocument,
    searchGallicaDocuments,
    searchGallicaFullText,
  }),
  manifest: manifest as PluginManifest,
};
