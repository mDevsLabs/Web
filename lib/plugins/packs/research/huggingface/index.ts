import { tool } from "ai";
import { z } from "zod";
import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  contactHeaders,
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";
import manifest from "./index.json";

// API publique de Hugging Face : aucune clé, aucune donnée de compte.
// Les modèles et datasets sont publics par défaut ; les dépôts privés ne sont
// pas exposés par ces points d'entrée sans jeton, donc ce plugin n'en voit pas.

const BASE = "https://huggingface.co/api";
const headers = contactHeaders("mAI-Web");
const repoIdSchema = z
  .string()
  .trim()
  .min(3)
  .max(200)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/,
    "Identifiant attendu : owner/nom."
  );

type HfRepo = Record<string, unknown>;

function repoUrl(kind: "datasets" | "models", id: string): string {
  return `https://huggingface.co/${kind === "datasets" ? "datasets/" : ""}${id}`;
}

function repoView(kind: "datasets" | "models", repo: HfRepo) {
  const id = typeof repo.id === "string" ? repo.id : "";
  return {
    author: truncateText(repo.author, 100),
    downloads: typeof repo.downloads === "number" ? repo.downloads : null,
    id,
    lastModified: truncateText(repo.lastModified, 40),
    library: truncateText(repo.library_name, 80),
    likes: typeof repo.likes === "number" ? repo.likes : null,
    pipelineTag: truncateText(repo.pipeline_tag, 80),
    tags: Array.isArray(repo.tags)
      ? repo.tags
          .filter((tag): tag is string => typeof tag === "string")
          .slice(0, 12)
      : [],
    url: repoUrl(kind, id),
  };
}

function searchQuery(input: {
  author?: string;
  library?: string;
  limit: number;
  query?: string;
  sort: string;
}) {
  const params = new URLSearchParams();
  params.set("limit", String(input.limit));
  params.set("sort", input.sort);
  params.set("direction", "-1");
  if (input.query?.trim()) params.set("search", input.query.trim());
  if (input.author?.trim()) params.set("author", input.author.trim());
  if (input.library?.trim()) params.set("library", input.library.trim());
  return params;
}

async function searchRepos(
  kind: "datasets" | "models",
  input: {
    author?: string;
    library?: string;
    limit: number;
    query?: string;
    sort: string;
  }
) {
  const url = new URL(`${BASE}/${kind}`);
  url.search = searchQuery(input).toString();
  const result = await fetchPublicJson<unknown>(url.href, headers);
  if (!result.ok) return { error: result.error };
  if (!Array.isArray(result.data)) {
    return { error: "Réponse de recherche Hugging Face invalide." };
  }
  return {
    [kind]: (result.data as HfRepo[])
      .slice(0, input.limit)
      .map((repo) => repoView(kind, repo)),
    hasMore: result.data.length >= input.limit,
    source: sourceRef(url.href, `Hugging Face — ${kind}`),
    total: result.data.length,
  };
}

export const searchHuggingFaceModels = tool({
  description:
    "Recherche des modèles publics Hugging Face par mot-clé, auteur, tâche ou bibliothèque. Retourne téléchargements, likes, tâche et lien de fiche. Ne suppose pas qu'un modèle est utilisable : lire sa fiche (licence, taille) avant de le recommander.",
  execute: async (input) => searchRepos("models", input),
  inputSchema: z.object({
    author: z.string().trim().max(100).optional(),
    library: z
      .string()
      .trim()
      .max(60)
      .optional()
      .describe(
        "Bibliothèque, ex. transformers, diffusers, sentence-transformers"
      ),
    limit: z.number().int().min(1).max(20).default(10),
    query: z.string().trim().max(120).optional(),
    sort: z
      .enum(["downloads", "likes", "lastModified", "createdAt"])
      .default("downloads"),
  }),
});

export const searchHuggingFaceDatasets = tool({
  description:
    "Recherche des jeux de données publics Hugging Face. Vérifier la licence et la taille avant de recommander un entraînement ou une évaluation.",
  execute: async (input) => searchRepos("datasets", input),
  inputSchema: z.object({
    author: z.string().trim().max(100).optional(),
    limit: z.number().int().min(1).max(20).default(10),
    query: z.string().trim().max(120).optional(),
    sort: z
      .enum(["downloads", "likes", "lastModified", "createdAt"])
      .default("downloads"),
  }),
});

export const getHuggingFaceModel = tool({
  description:
    "Lit la fiche publique d'un modèle Hugging Face (owner/nom) : tâche, bibliothèque, licence, tags et fichiers disponibles. Sortie bornée.",
  execute: async ({ modelId }) => {
    // Hugging Face attend `owner/model` avec le slash LITTÉRAL. Encoder le
    // chemin entier (`owner%2Fmodel`) produit un HTTP 400 : chaque segment est
    // encodé séparément.
    const cleanId = modelId.trim();
    const url = `${BASE}/models/${cleanId
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;
    const result = await fetchPublicJson<HfRepo>(url, headers);
    if (!result.ok) return { error: result.error };
    const repo = result.data;
    const cardData =
      repo.cardData && typeof repo.cardData === "object"
        ? (repo.cardData as Record<string, unknown>)
        : {};
    const siblings = Array.isArray(repo.siblings) ? repo.siblings : [];
    return {
      author: truncateText(repo.author, 100),
      cardData: {
        datasets: Array.isArray(cardData.datasets)
          ? cardData.datasets.slice(0, 10)
          : [],
        language: Array.isArray(cardData.language)
          ? cardData.language.slice(0, 10)
          : [],
        license: truncateText(cardData.license, 100),
        metrics: Array.isArray(cardData.metrics)
          ? cardData.metrics.slice(0, 10)
          : [],
      },
      downloads: typeof repo.downloads === "number" ? repo.downloads : null,
      files: siblings
        .slice(0, 30)
        .map((file) =>
          file && typeof file === "object"
            ? truncateText((file as { rfilename?: unknown }).rfilename, 200)
            : null
        )
        .filter((name): name is string => name !== null),
      id: truncateText(repo.id, 200),
      lastModified: truncateText(repo.lastModified, 40),
      library: truncateText(repo.library_name, 80),
      likes: typeof repo.likes === "number" ? repo.likes : null,
      pipelineTag: truncateText(repo.pipeline_tag, 80),
      source: sourceRef(
        repoUrl("models", cleanId),
        `Hugging Face — ${cleanId}`
      ),
      tags: Array.isArray(repo.tags)
        ? repo.tags
            .filter((tag): tag is string => typeof tag === "string")
            .slice(0, 20)
        : [],
    };
  },
  inputSchema: z.object({
    modelId: repoIdSchema.describe("Identifiant owner/nom du modèle"),
  }),
});

export const huggingfacePlugin: PluginDefinition = {
  createTools: () => ({
    getHuggingFaceModel,
    searchHuggingFaceDatasets,
    searchHuggingFaceModels,
  }),
  manifest: manifest as PluginManifest,
};
