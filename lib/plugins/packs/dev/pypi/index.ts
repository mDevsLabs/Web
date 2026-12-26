import { tool } from "ai";
import { z } from "zod";
import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";
import manifest from "./index.json";

const headers = {
  Accept: "application/json",
  "User-Agent": "mAI-Web/1.0 (https://m-ai.fr)",
};

export const getPypiPackage = tool({
  description:
    "Récupère les informations complètes d'un paquet Python sur PyPI (version courante, résumé, licence, dépendances).",
  execute: async ({ packageName }) => {
    const safeName = packageName.trim();
    const url = `https://pypi.org/pypi/${encodeURIComponent(safeName)}/json`;
    const res = await fetchPublicJson<{
      info?: Record<string, unknown>;
      releases?: Record<string, unknown>;
    }>(url, headers);
    if (!res.ok) return { error: res.error };
    const info = res.data.info ?? {};
    const versions = Object.keys(res.data.releases ?? {});
    return {
      attribution: "Données PyPI (Python Package Index).",
      package: {
        author: truncateText(info.author ?? info.maintainer, 120) || null,
        homePage: info.home_page ?? info.project_url ?? null,
        license: truncateText(info.license, 120) || null,
        name: info.name ?? safeName,
        projectUrls: info.project_urls ?? null,
        recentVersions: versions.slice(-8).reverse(),
        requiresDist: Array.isArray(info.requires_dist)
          ? info.requires_dist.slice(0, 20)
          : [],
        requiresPython: info.requires_python ?? null,
        summary: truncateText(info.summary, 400),
        version: info.version ?? null,
      },
      source: sourceRef(
        `https://pypi.org/project/${encodeURIComponent(safeName)}/`,
        "PyPI"
      ),
    };
  },
  inputSchema: z.object({
    packageName: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[A-Za-z0-9._-]+$/, "Nom de paquet PyPI invalide."),
  }),
});

export const getCratesPackage = tool({
  description:
    "Récupère la fiche d'un crate Rust sur Crates.io (dernière version, téléchargements, dépôt, documentation).",
  execute: async ({ crateName }) => {
    const safeName = crateName.trim();
    const url = `https://crates.io/api/v1/crates/${encodeURIComponent(safeName)}`;
    const res = await fetchPublicJson<{
      crate?: Record<string, unknown>;
      versions?: Record<string, unknown>[];
    }>(url, headers);
    if (!res.ok) return { error: res.error };
    const crate = res.data.crate ?? {};
    return {
      attribution: "Données publiques Crates.io.",
      crate: {
        description: truncateText(crate.description, 400),
        documentation: crate.documentation ?? null,
        downloads: crate.downloads ?? null,
        homepage: crate.homepage ?? null,
        maxStableVersion: crate.max_stable_version ?? crate.max_version ?? null,
        name: crate.name ?? safeName,
        recentDownloads: crate.recent_downloads ?? null,
        recentVersions: (res.data.versions ?? []).slice(0, 8).map((v) => ({
          createdAt: v.created_at ?? null,
          license: v.license ?? null,
          num: v.num ?? null,
          yanked: Boolean(v.yanked),
        })),
        repository: crate.repository ?? null,
      },
      source: sourceRef(
        `https://crates.io/crates/${encodeURIComponent(safeName)}`,
        "Crates.io"
      ),
    };
  },
  inputSchema: z.object({
    crateName: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[A-Za-z0-9_-]+$/, "Nom de crate invalide."),
  }),
});

export const pypiPlugin: PluginDefinition = {
  createTools: () => ({
    getCratesPackage,
    getPypiPackage,
  }),
  manifest: manifest as PluginManifest,
};
