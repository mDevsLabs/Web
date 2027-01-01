import { tool } from "ai";
import { z } from "zod";
import {
  contactHeaders,
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";

const DATAGOUV_BASE = "https://www.data.gouv.fr/api/1/datasets";
const headers = contactHeaders("mAI-Web");
const DATASET_ID_PATTERN = /^[a-zA-Z0-9_-]{1,120}$/;

const resourceSchema = z.object({
  filesize: z.number().nullable().optional(),
  format: z.string().nullable().optional(),
  id: z.string().optional(),
  last_modified: z.string().nullable().optional(),
  mime: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
});

const datasetSchema = z.object({
  description: z.string().nullable().optional(),
  frequency: z.string().nullable().optional(),
  id: z.string(),
  last_update: z.string().nullable().optional(),
  license: z.string().nullable().optional(),
  metrics: z
    .object({
      followers: z.number().optional(),
      resources_downloads: z.number().optional(),
      reuses: z.number().optional(),
      views: z.number().optional(),
    })
    .optional(),
  organization: z
    .object({
      acronym: z.string().nullable().optional(),
      name: z.string().optional(),
      slug: z.string().optional(),
    })
    .nullable()
    .optional(),
  page: z.string().nullable().optional(),
  resources: z.array(resourceSchema).optional(),
  slug: z.string().optional(),
  tags: z.array(z.string()).optional(),
  title: z.string(),
});

const searchResponseSchema = z.object({
  data: z.array(datasetSchema),
  page: z.number().optional(),
  page_size: z.number().optional(),
  total: z.number().optional(),
});

function formatFormats(resources: z.infer<typeof resourceSchema>[] = []) {
  return [
    ...new Set(
      resources
        .map((resource) => resource.format?.trim().toLowerCase())
        .filter((format): format is string => Boolean(format))
    ),
  ].slice(0, 12);
}

export const searchDataGouvDatasets = tool({
  description:
    "Recherche des jeux de données publics sur data.gouv.fr (titre, producteur, licence, formats, date de mise à jour et métriques).",
  execute: async ({ organization, page, pageSize, query, tag }) => {
    const url = new URL(`${DATAGOUV_BASE}/`);
    url.searchParams.set("q", query.trim());
    url.searchParams.set("page", String(page));
    url.searchParams.set("page_size", String(pageSize));
    if (organization?.trim()) {
      url.searchParams.set("organization", organization.trim());
    }
    if (tag?.trim()) {
      url.searchParams.set("tag", tag.trim());
    }

    const result = await fetchPublicJson<unknown>(url.href, headers, {
      timeoutMs: 12_000,
    });
    if (!result.ok) {
      return { error: result.error };
    }
    const parsed = searchResponseSchema.safeParse(result.data);
    if (!parsed.success) {
      return { error: "Réponse invalide de l'API data.gouv.fr." };
    }

    const datasets = parsed.data.data.map((dataset) => ({
      description: truncateText(dataset.description, 400),
      formats: formatFormats(dataset.resources),
      frequency: dataset.frequency ?? null,
      id: dataset.id,
      lastUpdate: dataset.last_update ?? null,
      license: dataset.license ?? null,
      metrics: dataset.metrics ?? null,
      organization: dataset.organization?.name ?? null,
      page:
        dataset.page ??
        (dataset.slug
          ? `https://www.data.gouv.fr/fr/datasets/${dataset.slug}/`
          : null),
      resourceCount: dataset.resources?.length ?? 0,
      slug: dataset.slug ?? dataset.id,
      tags: (dataset.tags ?? []).slice(0, 10),
      title: truncateText(dataset.title, 220) ?? dataset.title,
    }));

    const total = parsed.data.total ?? datasets.length;
    const currentPage = parsed.data.page ?? page;
    const effectivePageSize = parsed.data.page_size ?? pageSize;
    return {
      datasets,
      hasMore: currentPage * effectivePageSize < total,
      nextPage: currentPage + 1,
      source: sourceRef(url.href, "data.gouv.fr — Catalogue ouvert"),
      total,
    };
  },
  inputSchema: z.object({
    organization: z.string().trim().max(120).optional(),
    page: z.number().int().min(1).max(50).default(1),
    pageSize: z.number().int().min(1).max(20).default(10),
    query: z.string().trim().min(1).max(160),
    tag: z.string().trim().max(80).optional(),
  }),
});

export const getDataGouvDataset = tool({
  description:
    "Consulte la fiche détaillée d'un jeu de données data.gouv.fr (description, producteur, licence, ressources téléchargeables) par identifiant ou slug.",
  execute: async ({ datasetId, maxResources }) => {
    const clean = datasetId.trim();
    if (!DATASET_ID_PATTERN.test(clean)) {
      return {
        error: "Identifiant ou slug data.gouv.fr invalide.",
      };
    }

    const url = `${DATAGOUV_BASE}/${encodeURIComponent(clean)}/`;
    const result = await fetchPublicJson<unknown>(url, headers, {
      timeoutMs: 12_000,
    });
    if (!result.ok) {
      return { error: result.error };
    }
    const parsed = datasetSchema.safeParse(result.data);
    if (!parsed.success) {
      return { error: "Fiche de jeu de données data.gouv.fr invalide." };
    }

    const dataset = parsed.data;
    const pageUrl =
      dataset.page ??
      `https://www.data.gouv.fr/fr/datasets/${dataset.slug ?? dataset.id}/`;
    return {
      dataset: {
        description: truncateText(dataset.description, 2500),
        frequency: dataset.frequency ?? null,
        id: dataset.id,
        lastUpdate: dataset.last_update ?? null,
        license: dataset.license ?? null,
        metrics: dataset.metrics ?? null,
        organization: dataset.organization?.name ?? null,
        page: pageUrl,
        resourceCount: dataset.resources?.length ?? 0,
        resources: (dataset.resources ?? [])
          .slice(0, maxResources)
          .map((resource) => ({
            filesize: resource.filesize ?? null,
            format: resource.format ?? null,
            id: resource.id ?? null,
            lastModified: resource.last_modified ?? null,
            mime: resource.mime ?? null,
            title: truncateText(resource.title, 180),
            url: resource.url ?? null,
          })),
        slug: dataset.slug ?? dataset.id,
        tags: (dataset.tags ?? []).slice(0, 15),
        title: dataset.title,
      },
      source: sourceRef(pageUrl, `data.gouv.fr — ${dataset.title}`),
    };
  },
  inputSchema: z.object({
    datasetId: z.string().trim().min(2).max(120),
    maxResources: z.number().int().min(1).max(25).default(12),
  }),
});
