import { tool } from "ai";
import { z } from "zod";
import { getIntegrationProvider } from "@/lib/integrations/providers";
import type {
  PluginDefinition,
  PluginManifest,
  PluginToolDeps,
} from "../../../core/types";
import {
  bearerFor,
  callAuthorized,
  clampLimit,
} from "../../../shared/authorized-api";
import {
  contactHeaders,
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";
import manifest from "./index.json";

// Connecteur Hugging Face (lecture seule) :
// - Si le compte est relié via OAuth 2.0 (+ PKCE) ou jeton personnel (hf_…),
//   les appels authentifiés accèdent aux dépôts privés/gated et au profil.
// - Les recherches publiques fonctionnent également sans compte connecté.

const descriptor = getIntegrationProvider("huggingface")!;
const BASE = "https://huggingface.co/api";
const publicHeaders = contactHeaders("mAI-Web");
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

function repoUrl(kind: "datasets" | "models" | "spaces", id: string): string {
  const prefix = kind === "models" ? "" : `${kind}/`;
  return `https://huggingface.co/${prefix}${id}`;
}

function repoView(kind: "datasets" | "models" | "spaces", repo: HfRepo) {
  const id = typeof repo.id === "string" ? repo.id : "";
  return {
    author: truncateText(repo.author, 100),
    downloads: typeof repo.downloads === "number" ? repo.downloads : null,
    id,
    lastModified: truncateText(repo.lastModified, 40),
    library: truncateText(repo.library_name, 80),
    likes: typeof repo.likes === "number" ? repo.likes : null,
    pipelineTag: truncateText(repo.pipeline_tag, 80),
    private: Boolean(repo.private),
    tags: Array.isArray(repo.tags)
      ? repo.tags
          .filter((tag): tag is string => typeof tag === "string")
          .slice(0, 12)
      : [],
    url: repoUrl(kind, id),
  };
}

async function optionalBearer(
  deps?: PluginToolDeps
): Promise<string | undefined> {
  if (!deps?.secretResolver) return undefined;
  return await deps.secretResolver({
    key: "huggingface.access_token",
    kind: "auth",
  });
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
  },
  deps?: PluginToolDeps
) {
  const token = await optionalBearer(deps);
  const queryParams = searchQuery(input);
  const url = new URL(`${BASE}/${kind}`);
  url.search = queryParams.toString();

  const result = token
    ? await callAuthorized<unknown>({
        accessToken: token,
        base: BASE,
        descriptor,
        headers: publicHeaders,
        path: `/${kind}`,
        query: Object.fromEntries(queryParams.entries()),
        signal: deps?.signal,
      })
    : await fetchPublicJson<unknown>(url.href, publicHeaders);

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

function makeHuggingFaceWhoAmI(deps: PluginToolDeps) {
  return tool({
    description:
      "Lit le profil et les organisations du compte Hugging Face connecté (OAuth ou jeton personnel).",
    execute: async () => {
      const token = await bearerFor(deps, "huggingface");
      if (!token.ok) return { error: token.error };
      const result = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: BASE,
        descriptor,
        headers: publicHeaders,
        path: "/whoami-v2",
        signal: deps.signal,
      });
      if (!result.ok) return { error: result.error };
      const orgs = Array.isArray(result.data.orgs)
        ? result.data.orgs
            .slice(0, 20)
            .map((org) => {
              const rec =
                org && typeof org === "object"
                  ? (org as Record<string, unknown>)
                  : {};
              return {
                fullname: truncateText(rec.fullname, 120),
                name: truncateText(rec.name, 80),
                role: truncateText(rec.roleInOrg, 40),
              };
            })
            .filter((org) => Boolean(org.name))
        : [];
      return {
        fullname: truncateText(result.data.fullname, 120),
        organizations: orgs,
        plan: truncateText(result.data.isPro ? "PRO" : "Standard", 20),
        source: sourceRef(
          "https://huggingface.co/settings/profile",
          "Profil Hugging Face"
        ),
        username: truncateText(result.data.name, 80),
      };
    },
    inputSchema: z.object({}),
  });
}

function makeHuggingFaceListMyRepos(deps: PluginToolDeps) {
  return tool({
    description:
      "Liste les modèles, datasets ou Spaces du compte Hugging Face connecté (y compris dépôts privés) ou d'une organisation accessible.",
    execute: async ({ author, kind, limit }) => {
      const token = await bearerFor(deps, "huggingface");
      if (!token.ok) return { error: token.error };
      const cap = clampLimit(limit, 15, 30);
      let targetAuthor = author?.trim();
      if (!targetAuthor) {
        const whoami = await callAuthorized<Record<string, unknown>>({
          accessToken: token.data,
          base: BASE,
          descriptor,
          headers: publicHeaders,
          path: "/whoami-v2",
          signal: deps.signal,
        });
        if (!whoami.ok) return { error: whoami.error };
        targetAuthor =
          typeof whoami.data.name === "string" ? whoami.data.name.trim() : "";
      }
      if (!targetAuthor) {
        return { error: "Impossible d'identifier le compte Hugging Face." };
      }

      const result = await callAuthorized<unknown>({
        accessToken: token.data,
        base: BASE,
        descriptor,
        headers: publicHeaders,
        path: `/${kind}`,
        query: {
          author: targetAuthor,
          direction: "-1",
          limit: cap,
          sort: "lastModified",
        },
        signal: deps.signal,
      });
      if (!result.ok) return { error: result.error };
      if (!Array.isArray(result.data)) {
        return { error: "Réponse Hugging Face invalide." };
      }
      const repos = (result.data as HfRepo[])
        .slice(0, cap)
        .map((repo) => repoView(kind, repo));
      return {
        author: targetAuthor,
        kind,
        repos,
        source: sourceRef(
          `https://huggingface.co/${encodeURIComponent(targetAuthor)}`,
          `Hugging Face — ${targetAuthor}`
        ),
        total: repos.length,
      };
    },
    inputSchema: z.object({
      author: z
        .string()
        .trim()
        .max(100)
        .optional()
        .describe(
          "Nom d'utilisateur ou d'organisation (par défaut : votre compte)"
        ),
      kind: z.enum(["models", "datasets", "spaces"]).default("models"),
      limit: z.number().int().min(1).max(30).default(15),
    }),
  });
}

function makeSearchHuggingFaceModels(deps?: PluginToolDeps) {
  return tool({
    description:
      "Recherche des modèles Hugging Face par mot-clé, auteur, tâche ou bibliothèque. Retourne téléchargements, likes, tâche et lien de fiche. Ne suppose pas qu'un modèle est utilisable : lire sa fiche (licence, taille) avant de le recommander.",
    execute: async (input) => searchRepos("models", input, deps),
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
}

function makeSearchHuggingFaceDatasets(deps?: PluginToolDeps) {
  return tool({
    description:
      "Recherche des jeux de données Hugging Face. Vérifier la licence et la taille avant de recommander un entraînement ou une évaluation.",
    execute: async (input) => searchRepos("datasets", input, deps),
    inputSchema: z.object({
      author: z.string().trim().max(100).optional(),
      limit: z.number().int().min(1).max(20).default(10),
      query: z.string().trim().max(120).optional(),
      sort: z
        .enum(["downloads", "likes", "lastModified", "createdAt"])
        .default("downloads"),
    }),
  });
}

function makeGetHuggingFaceModel(deps?: PluginToolDeps) {
  return tool({
    description:
      "Lit la fiche d'un modèle Hugging Face (owner/nom) : tâche, bibliothèque, licence, tags et fichiers disponibles (y compris dépôts privés/gated si connecté). Sortie bornée.",
    execute: async ({ modelId }) => {
      // Hugging Face attend `owner/model` avec le slash LITTÉRAL. Encoder le
      // chemin entier (`owner%2Fmodel`) produit un HTTP 400 : chaque segment est
      // encodé séparément.
      const cleanId = modelId.trim();
      const encodedPath = `/models/${cleanId
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`;
      const token = await optionalBearer(deps);
      const result = token
        ? await callAuthorized<HfRepo>({
            accessToken: token,
            base: BASE,
            descriptor,
            headers: publicHeaders,
            path: encodedPath,
            signal: deps?.signal,
          })
        : await fetchPublicJson<HfRepo>(`${BASE}${encodedPath}`, publicHeaders);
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
        private: Boolean(repo.private),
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
}

export const searchHuggingFaceModels = makeSearchHuggingFaceModels();
export const searchHuggingFaceDatasets = makeSearchHuggingFaceDatasets();
export const getHuggingFaceModel = makeGetHuggingFaceModel();

export const huggingfacePlugin: PluginDefinition = {
  createTools: (deps) => ({
    getHuggingFaceModel: makeGetHuggingFaceModel(deps),
    huggingfaceListMyRepos: makeHuggingFaceListMyRepos(deps),
    huggingfaceWhoAmI: makeHuggingFaceWhoAmI(deps),
    searchHuggingFaceDatasets: makeSearchHuggingFaceDatasets(deps),
    searchHuggingFaceModels: makeSearchHuggingFaceModels(deps),
  }),
  manifest: manifest as PluginManifest,
};
