import { tool } from "ai";
import { z } from "zod";
import {
  type GithubSearchFilters,
  githubFiltersSchema,
} from "@/lib/search/dedicated-sources";
import { searchGithubDedicated } from "@/lib/search/github";

// Recherche GitHub du Chat.
//
// Elle réutilise la catégorie publique de mAI Search : même mode anonyme,
// même cache, mêmes erreurs. L'outil est en LECTURE SEULE et ne voit aucun
// dépôt privé — les opérations de compte restent dans le plugin GitHub, qui
// utilise un jeton personnel et l'approbation de l'Agent.

export const searchGithub = tool({
  description:
    "Rechercher des dépôts, issues ou pull requests PUBLICS sur GitHub, sans jeton. Retourne titre, URL, extrait et métadonnées (étoiles, langage, état). À utiliser pour trouver un projet open source, une bibliothèque, une discussion ou un bug connu. Ne donne accès à aucun dépôt privé : pour le compte connecté, utiliser le plugin GitHub.",
  execute: async (input) => {
    const query = input.query.trim();
    if (query.length < 2) {
      return { error: "Requête GitHub trop courte (2 caractères minimum)." };
    }
    const limit = Math.min(Math.max(input.limit ?? 8, 1), 20);
    let filters: GithubSearchFilters;
    try {
      filters =
        input.kind === "repository"
          ? githubFiltersSchema.parse({
              kind: "repository",
              ...(input.language ? { language: input.language } : {}),
              ...(input.minStars === undefined
                ? {}
                : { minStars: input.minStars }),
              sort: input.sort ?? "relevance",
            })
          : githubFiltersSchema.parse({
              kind: input.kind,
              ...(input.state ? { state: input.state } : {}),
              sort: input.sort ?? "relevance",
            });
    } catch {
      return { error: "Filtres GitHub invalides." };
    }

    const result = await searchGithubDedicated(query, filters, limit);
    if (result.error) {
      return { error: result.error, query };
    }
    return {
      count: result.hits.length,
      query,
      results: result.hits,
      source: "github",
      truncated: result.truncated,
    };
  },
  inputSchema: z.object({
    kind: z
      .enum(["repository", "issue", "pullRequest"])
      .default("repository")
      .describe("Type de résultat GitHub recherché"),
    language: z
      .string()
      .trim()
      .max(40)
      .optional()
      .describe("Langage principal (dépôts uniquement), ex. 'TypeScript'"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(20)
      .optional()
      .describe("Nombre de résultats (1-20, défaut 8)"),
    minStars: z
      .number()
      .int()
      .min(0)
      .max(10_000_000)
      .optional()
      .describe("Nombre minimal d'étoiles (dépôts uniquement)"),
    query: z
      .string()
      .min(2)
      .max(200)
      .describe("Mots-clés GitHub : nom de projet, sujet, message d'erreur"),
    sort: z
      .enum(["relevance", "updated"])
      .optional()
      .describe("Tri : pertinence ou dernière mise à jour"),
    state: z
      .enum(["open", "closed"])
      .optional()
      .describe("État d'une issue ou pull request"),
  }),
});
