import { tool } from "ai";
import { z } from "zod";
import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";
import manifest from "./index.json";

const headers = { Accept: "application/json", "User-Agent": "mAI-Web/1.0" };
const attribution = "Contenu Wiktionnaire (CC BY-SA 4.0).";

function stripHtml(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const defineWiktionaryTerm = tool({
  description:
    "Recherche les définitions, classes grammaticales et exemples d'un mot dans le Wiktionnaire.",
  execute: async ({ lang, term }) => {
    const cleanLang = lang.toLowerCase();
    const encodedTerm = encodeURIComponent(term.trim());
    const url = `https://${cleanLang}.wiktionary.org/api/rest_v1/page/definition/${encodedTerm}`;
    const res = await fetchPublicJson<
      Record<
        string,
        Array<{
          definitions?: Array<{
            definition?: string;
            examples?: string[];
          }>;
          language?: string;
          partOfSpeech?: string;
        }>
      >
    >(url, headers);
    if (!res.ok) return { error: res.error };

    const entries = Object.entries(res.data)
      .slice(0, 4)
      .map(([langCode, groups]) => ({
        entries: (groups ?? []).slice(0, 4).map((group) => ({
          definitions: (group.definitions ?? []).slice(0, 5).map((d) => ({
            examples: Array.isArray(d.examples)
              ? d.examples
                  .slice(0, 2)
                  .map((ex) => truncateText(stripHtml(ex), 240))
              : [],
            text: truncateText(stripHtml(d.definition), 400),
          })),
          partOfSpeech: group.partOfSpeech ?? null,
        })),
        language: groups?.[0]?.language ?? langCode,
        languageCode: langCode,
      }));

    return {
      attribution,
      entries,
      source: sourceRef(
        `https://${cleanLang}.wiktionary.org/wiki/${encodedTerm}`,
        `Wiktionnaire (${cleanLang})`
      ),
      term: term.trim(),
    };
  },
  inputSchema: z.object({
    lang: z.enum(["fr", "en", "es", "de", "it"]).default("fr"),
    term: z.string().trim().min(1).max(80),
  }),
});

export const wiktionaryPlugin: PluginDefinition = {
  createTools: () => ({
    defineWiktionaryTerm,
  }),
  manifest: manifest as PluginManifest,
};
