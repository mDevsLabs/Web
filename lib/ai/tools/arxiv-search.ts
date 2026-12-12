import { tool } from "ai";
import { z } from "zod";
import { searchArxivDedicated } from "@/lib/search/arxiv";
import {
  type ArxivSearchFilters,
  arxivFiltersSchema,
} from "@/lib/search/dedicated-sources";

// Recherche scientifique du Chat.
//
// arXiv est une source PRIMAIRE : les résultats ne sont pas relus par les
// pairs. L'outil le dit dans sa description pour que le modèle ne présente pas
// un préprint comme un consensus scientifique. Le moteur et le plugin arXiv
// partagent le même parseur Atom.

export const searchArxiv = tool({
  description:
    "Rechercher des prépublications scientifiques sur arXiv (informatique, IA, mathématiques, physique, biologie quantitative). Retourne titre, auteurs, catégories, date, résumé, lien abstract et PDF. Attention : un préprint n'est pas relu par les pairs ; le présenter comme une source primaire, pas comme un consensus.",
  execute: async (input) => {
    const query = input.query.trim();
    if (query.length < 2) {
      return { error: "Requête arXiv trop courte (2 caractères minimum)." };
    }
    const limit = Math.min(Math.max(input.limit ?? 8, 1), 20);
    let filters: ArxivSearchFilters;
    try {
      filters = arxivFiltersSchema.parse({
        ...(input.author ? { author: input.author } : {}),
        ...(input.category ? { category: input.category } : {}),
        sort: input.sort ?? "relevance",
        ...(input.submittedFrom || input.submittedTo
          ? {
              submitted: {
                // L'outil accepte une période ouverte ; le schéma partagé
                // exige les deux bornes, on les complète explicitement.
                from: input.submittedFrom ?? "1970-01-01",
                to: input.submittedTo ?? "9999-12-31",
              },
            }
          : {}),
      });
    } catch {
      return { error: "Filtres arXiv invalides (catégorie ou période)." };
    }

    const result = await searchArxivDedicated(query, filters, limit);
    if (result.error) {
      return { error: result.error, query };
    }
    return {
      count: result.hits.length,
      query,
      results: result.hits,
      source: "arxiv",
      truncated: result.truncated,
    };
  },
  inputSchema: z.object({
    author: z
      .string()
      .trim()
      .max(100)
      .optional()
      .describe("Auteur (nom ou partie du nom)"),
    category: z
      .string()
      .trim()
      .max(40)
      .optional()
      .describe("Catégorie arXiv, ex. 'cs.AI', 'math.CO', 'physics.gen-ph'"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(20)
      .optional()
      .describe("Nombre de résultats (1-20, défaut 8)"),
    query: z
      .string()
      .min(2)
      .max(200)
      .describe("Mots-clés scientifiques : sujet, méthode, terme technique"),
    sort: z
      .enum(["relevance", "submittedDate", "lastUpdatedDate"])
      .optional()
      .describe("Tri : pertinence, date de dépôt ou dernière mise à jour"),
    submittedFrom: z.iso
      .date()
      .optional()
      .describe("Date de dépôt minimale (YYYY-MM-DD)"),
    submittedTo: z.iso
      .date()
      .optional()
      .describe("Date de dépôt maximale (YYYY-MM-DD)"),
  }),
});
