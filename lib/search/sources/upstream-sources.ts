import "server-only";

import { inArray } from "drizzle-orm";
import { normalizeModelDisplayName } from "@/lib/ai/models";
import { fetchUserModels } from "@/lib/ai/models.server";
import * as queries from "@/lib/db/queries";
import { getUserCloudFiles } from "@/lib/db/queries/storage";
import { pluginInstallation } from "@/lib/db/schema";
import { PLUGIN_MANIFEST_LIST } from "@/lib/plugins/core/catalog";
import type { SearchHit } from "@/lib/search/types";
import { getSearchIndex } from "@/lib/site/search-index";
import { buildPrivateFileDownloadUrl } from "@/lib/storage/private-urls";
import { vibeSql } from "@/lib/vibe/server/db";
import { EMPTY, type SourceResolver } from "./helpers";
import {
  CLI_STATIC_ENTRIES,
  CODER_STATIC_ENTRIES,
  QUIZZLY_STATIC_ENTRIES,
  SETTINGS_STATIC_ENTRIES,
  STATIC_AUDIO_MODELS,
  STATIC_IMAGE_MODELS,
  type UpstreamModel,
} from "./static-catalogs";

const modelSource: SourceResolver = {
  key: "model",
  search: async (_ctx, terms) => {
    const lower = terms.map((term) => term.raw.toLowerCase());
    const matches = (model: UpstreamModel) => {
      const haystack =
        `${model.name ?? ""} ${model.id} ${model.description ?? ""} ${model.provider ?? ""}`.toLowerCase();
      return lower.every((token) => haystack.includes(token));
    };
    const toHit = (
      model: UpstreamModel & { name: string },
      href: string,
      kind: string
    ): SearchHit => ({
      href,
      id: `${kind}-${model.id}`,
      meta: model.provider ?? model.owned_by,
      source: "model" as const,
      subtitle: model.description || model.id,
      title: model.name,
    });

    const [textModels] = await Promise.all([fetchUserModels().catch(() => [])]);

    const hits: SearchHit[] = [
      ...textModels
        .filter(matches)
        .map((model) =>
          toHit(
            { ...model, name: model.name || model.id },
            "/settings",
            "texte"
          )
        ),
      ...STATIC_IMAGE_MODELS.filter(matches).map((model) =>
        toHit(
          {
            ...model,
            name: normalizeModelDisplayName(model.id, model.name || model.id),
          },
          "/images",
          "image"
        )
      ),
      ...STATIC_AUDIO_MODELS.filter(matches).map((model) =>
        toHit(
          {
            ...model,
            name: normalizeModelDisplayName(model.id, model.name || model.id),
          },
          "/audio",
          "audio"
        )
      ),
    ];

    return { capped: false, hits, total: hits.length };
  },
};

// ── Plugins ────────────────────────────────────────────────────────────────

const pluginSource: SourceResolver = {
  key: "plugin",
  search: async (ctx, terms) => {
    const hasDbUrl = Boolean(
      process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
    );
    const database =
      hasDbUrl && typeof queries.getHttpDb === "function"
        ? queries.getHttpDb()
        : queries.getDb();
    const installed = await database
      .select({ pluginId: pluginInstallation.pluginId })
      .from(pluginInstallation)
      .where(inArray(pluginInstallation.userId, ctx.userIds));
    const owned = new Set(installed.map((row) => row.pluginId));
    if (owned.size === 0) {
      return EMPTY;
    }

    // Le texte d'un plugin vit dans le CATALOGUE versionné, pas en base : le
    // filtre se fait donc en mémoire, et l'appartenance vient de l'installation.
    const lower = terms.map((term) => term.raw.toLowerCase());
    const hits = PLUGIN_MANIFEST_LIST.filter(
      (plugin) =>
        owned.has(plugin.id) &&
        lower.every((token) =>
          `${plugin.name} ${plugin.description} ${plugin.tags.join(" ")}`
            .toLowerCase()
            .includes(token)
        )
    ).map((plugin) => ({
      href: `/tools/plugins/${plugin.id}`,
      id: plugin.id,
      meta: plugin.category,
      source: "plugin" as const,
      subtitle: plugin.description,
      title: plugin.name,
    }));

    return { capped: false, hits, total: hits.length };
  },
};

// ── Fichiers Cloud (amont) ─────────────────────────────────────────────────

type CloudFile = {
  id: string;
  mime_type: string;
  original_name: string;
  url: string;
};

/**
 * Fichiers Cloud : aucune ligne en base, le compte est chez l'amont.
 *
 * La liste est intégralement téléchargée puis filtrée ici : c'est le prix d'une
 * source non indexable, et la raison pour laquelle elle n'a pas de curseur —
 * son total est la longueur de la liste.
 */
async function listCloudFiles(userId: string): Promise<CloudFile[]> {
  try {
    const files = await getUserCloudFiles(userId, 200);
    return files as unknown as CloudFile[];
  } catch {
    return [];
  }
}

const cloudFileSource: SourceResolver = {
  key: "file",
  search: async (ctx, terms) => {
    const files = await listCloudFiles(ctx.user.id || "");
    const lower = terms.map((term) => term.raw.toLowerCase());
    const hits = files
      .filter((file) => {
        const haystack =
          `${file.original_name} ${file.mime_type}`.toLowerCase();
        return lower.every((token) => haystack.includes(token));
      })
      .map((file) => ({
        external: true,
        // L'objet est privé : le résultat pointe vers le proxy authentifié.
        href: buildPrivateFileDownloadUrl(String(file.id)),
        id: file.id,
        meta: file.mime_type,
        source: "file" as const,
        title: file.original_name,
      }));

    return { capped: false, hits, total: hits.length };
  },
};

/**
 * Site officiel et documentation technique.
 */
const siteSource: SourceResolver = {
  key: "site",
  search: async (ctx, terms) => {
    const siteEntries = getSearchIndex();
    const lower = terms.map((t) => t.raw.toLowerCase());
    const matches = siteEntries.filter((entry) => {
      const haystack =
        `${entry.title} ${entry.description} ${entry.meta || ""} ${entry.content || ""}`.toLowerCase();
      return lower.every((token) => haystack.includes(token));
    });

    const page = matches.slice(ctx.offset, ctx.offset + ctx.limit);
    const hits: SearchHit[] = page.map((entry) => ({
      external: false,
      href: `/site${entry.href === "/" ? "" : entry.href}`,
      id: `site-${entry.href}`,
      meta: entry.meta || entry.type,
      snippet: entry.description,
      source: "site" as const,
      title: entry.title,
    }));

    return {
      capped: matches.length > ctx.offset + ctx.limit,
      hits,
      total: matches.length,
    };
  },
};

const coderSource: SourceResolver = {
  key: "coder",
  search: async (ctx, terms) => {
    const lower = terms.map((t) => t.raw.toLowerCase());
    const matches = CODER_STATIC_ENTRIES.filter((entry) => {
      const haystack =
        `${entry.title} ${entry.description} ${entry.meta}`.toLowerCase();
      return lower.every((token) => haystack.includes(token));
    });

    const page = matches.slice(ctx.offset, ctx.offset + ctx.limit);
    const hits: SearchHit[] = page.map((entry) => ({
      external: false,
      href: entry.href,
      id: entry.id,
      meta: entry.meta,
      snippet: entry.description,
      source: "coder" as const,
      title: entry.title,
    }));

    return {
      capped: matches.length > ctx.offset + ctx.limit,
      hits,
      total: matches.length,
    };
  },
};

const cliSource: SourceResolver = {
  key: "cli",
  search: async (ctx, terms) => {
    const lower = terms.map((t) => t.raw.toLowerCase());
    const matches = CLI_STATIC_ENTRIES.filter((entry) => {
      const haystack =
        `${entry.title} ${entry.description} ${entry.meta}`.toLowerCase();
      return lower.every((token) => haystack.includes(token));
    });

    const page = matches.slice(ctx.offset, ctx.offset + ctx.limit);
    const hits: SearchHit[] = page.map((entry) => ({
      external: false,
      href: entry.href,
      id: entry.id,
      meta: entry.meta,
      snippet: entry.description,
      source: "cli" as const,
      title: entry.title,
    }));

    return {
      capped: matches.length > ctx.offset + ctx.limit,
      hits,
      total: matches.length,
    };
  },
};

/**
 * Vibe : publications et réseau social.
 */
const vibeSource: SourceResolver = {
  key: "vibe",
  search: async (ctx, terms) => {
    const sql = vibeSql();
    if (!sql) {
      return { capped: false, hits: [], total: 0 };
    }

    try {
      const searchTerm = terms[0]?.like || "%";
      // `posts` ne porte que `author_id` : le pseudo vient de `users`. L'ancienne
      // requête lisait une colonne `author_username` inexistante (42703, avalé
      // par le catch) et la source Vibe renvoyait toujours zéro résultat. Seules
      // les publications publiques et publiées sont cherchables : la recherche
      // d'un compte ne doit jamais exposer le contenu privé d'un autre.
      const rows = await sql`
        SELECT p.id, p.content, u.username AS author_username, p.created_at,
               count(*) OVER () AS total_count
        FROM posts p
        LEFT JOIN users u ON u.id = p.author_id
        WHERE p.content ILIKE ${searchTerm}
          AND p.visibility::text = 'public'
          AND p.status = 'published'
        ORDER BY p.created_at DESC
        LIMIT ${ctx.limit}
        OFFSET ${ctx.offset}
      `;

      const total = rows[0]?.total_count ? Number(rows[0].total_count) : 0;
      const hits: SearchHit[] = rows.map((r: any) => ({
        external: false,
        href: `/vibe/p/${r.id}`,
        id: String(r.id),
        meta: `@${r.author_username || "utilisateur"}`,
        source: "vibe" as const,
        subtitle: typeof r.content === "string" ? r.content.slice(0, 160) : "",
        title: `Post de @${r.author_username || "utilisateur"}`,
      }));

      return {
        capped: total > ctx.offset + ctx.limit,
        hits,
        total,
      };
    } catch {
      return { capped: false, hits: [], total: 0 };
    }
  },
};

/**
 * Entrées statiques du catalogue Quizzly (sections, matières, outils).
 */

const quizzlySource: SourceResolver = {
  key: "quizzly",
  search: async (ctx, terms) => {
    const lower = terms.map((t) => t.raw.toLowerCase());
    const matches = QUIZZLY_STATIC_ENTRIES.filter((entry) => {
      const haystack =
        `${entry.title} ${entry.description} ${entry.meta}`.toLowerCase();
      return lower.every((token) => haystack.includes(token));
    });

    const page = matches.slice(ctx.offset, ctx.offset + ctx.limit);
    const hits: SearchHit[] = page.map((entry) => ({
      external: false,
      href: entry.href,
      id: entry.id,
      meta: entry.meta,
      source: "quizzly" as const,
      subtitle: entry.description,
      title: entry.title,
    }));

    return {
      capped: matches.length > ctx.offset + ctx.limit,
      hits,
      total: matches.length,
    };
  },
};

const settingsSource: SourceResolver = {
  key: "settings",
  search: async (ctx, terms) => {
    const fold = (value: string) =>
      value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
    const lower = terms.map((t) => fold(t.raw));
    const matches = SETTINGS_STATIC_ENTRIES.filter((entry) => {
      const haystack = fold(
        `${entry.title} ${entry.description} ${entry.keywords} ${entry.meta}`
      );
      return lower.every((token) => haystack.includes(token));
    });

    const page = matches.slice(ctx.offset, ctx.offset + ctx.limit);
    return {
      capped: matches.length > ctx.offset + ctx.limit,
      hits: page.map((entry) => ({
        external: false,
        href: entry.href,
        id: entry.id,
        meta: entry.meta,
        source: "settings" as const,
        subtitle: entry.description,
        title: entry.title,
      })),
      total: matches.length,
    };
  },
};

/**
 * Sources lues chez l'amont ou dans le catalogue : le total est la longueur du
 * tableau, donc il n'y a rien à paginer et `capped` reste `false`.
 */
export const UPSTREAM_SOURCES: SourceResolver[] = [
  settingsSource,
  modelSource,
  pluginSource,
  cloudFileSource,
  siteSource,
  coderSource,
  cliSource,
  vibeSource,
  quizzlySource,
];
