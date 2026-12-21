import { tool } from "ai";
import { z } from "zod";
import { getIntegrationProvider } from "@/lib/integrations/providers";
import { wrapUntrustedContent } from "@/lib/security/untrusted-content";
import type {
  PluginDefinition,
  PluginManifest,
  PluginToolDeps,
} from "../../../core/types";
import {
  bearerFor,
  callAuthorized,
  clampLimit,
  encodeSegment,
} from "../../../shared/authorized-api";
import { sourceRef, truncateText } from "../../../shared/public-api";
import manifest from "./index.json";

/**
 * Connecteur Canva Connect API (OAuth 2.0 + PKCE S256).
 *
 * Périmètre volontairement borné aux fonctions compatibles **Canva Free** :
 * profil, designs, dossiers, création de designs simples et exports standards
 * (`pdf`, `png`, `jpg`). Les Brand Templates, l'Autofill API, l'export SVG et
 * les fonds transparents (réservés à Canva Pro / Enterprise) sont exclus.
 */

const descriptor = getIntegrationProvider("canva")!;
const CANVA_BASE = "https://api.canva.com/rest/v1";

function shapeDesign(row: Record<string, unknown>) {
  const urls = row.urls as { edit_url?: string; view_url?: string } | undefined;
  const thumbnail = row.thumbnail as { url?: string } | undefined;
  const title = truncateText(row.title ?? "Sans titre", 140) || "Sans titre";
  return {
    createdAt: typeof row.created_at === "number" ? row.created_at : null,
    editUrl: typeof urls?.edit_url === "string" ? urls.edit_url : null,
    id: typeof row.id === "string" ? row.id : null,
    pageCount: typeof row.page_count === "number" ? row.page_count : null,
    thumbnailUrl: typeof thumbnail?.url === "string" ? thumbnail.url : null,
    title,
    updatedAt: typeof row.updated_at === "number" ? row.updated_at : null,
    viewUrl: typeof urls?.view_url === "string" ? urls.view_url : null,
  };
}

function canvaGetProfile(deps: PluginToolDeps) {
  return tool({
    description:
      "Affiche le profil du compte Canva connecté (nom affiché et identifiant).",
    execute: async () => {
      const token = await bearerFor(deps, "canva");
      if (!token.ok) return { error: token.error };
      const [me, profile] = await Promise.all([
        callAuthorized<Record<string, unknown>>({
          accessToken: token.data,
          base: CANVA_BASE,
          descriptor,
          path: "/users/me",
          signal: deps.signal,
        }),
        callAuthorized<Record<string, unknown>>({
          accessToken: token.data,
          base: CANVA_BASE,
          descriptor,
          path: "/users/me/profile",
          signal: deps.signal,
        }),
      ]);
      if (!me.ok && !profile.ok) {
        return { error: me.ok ? profile.error : me.error };
      }
      const teamUser =
        me.ok && me.data.team_user && typeof me.data.team_user === "object"
          ? (me.data.team_user as Record<string, unknown>)
          : null;
      const profileData =
        profile.ok &&
        profile.data.profile &&
        typeof profile.data.profile === "object"
          ? (profile.data.profile as Record<string, unknown>)
          : null;
      return {
        account: {
          displayName: truncateText(profileData?.display_name, 120) || null,
          teamId:
            typeof teamUser?.team_id === "string" ? teamUser.team_id : null,
          userId:
            typeof teamUser?.user_id === "string" ? teamUser.user_id : null,
        },
        source: sourceRef("https://www.canva.com/", "Profil Canva"),
      };
    },
    inputSchema: z.object({}),
  });
}

function canvaListDesigns(deps: PluginToolDeps) {
  return tool({
    description: "Recherche et liste les designs accessibles sur Canva.",
    execute: async ({ continuation, maxResults, ownership, query }) => {
      const token = await bearerFor(deps, "canva");
      if (!token.ok) return { error: token.error };
      const limit = clampLimit(maxResults, 12, 30);
      const res = await callAuthorized<{
        continuation?: string;
        items?: Record<string, unknown>[];
      }>({
        accessToken: token.data,
        base: CANVA_BASE,
        descriptor,
        path: "/designs",
        query: {
          continuation: continuation?.trim() || undefined,
          ownership,
          query: query?.trim() || undefined,
        },
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const designs = (res.data.items ?? []).slice(0, limit).map(shapeDesign);
      return {
        connectorCards: designs.slice(0, 4).map((d) => ({
          kind: "canva_design" as const,
          meta:
            d.updatedAt === null
              ? undefined
              : new Date(d.updatedAt * 1000).toISOString().slice(0, 10),
          provider: "Canva",
          title: d.title,
          tone: "default" as const,
          url: d.editUrl ?? d.viewUrl ?? "https://www.canva.com/",
        })),
        continuation: res.data.continuation ?? null,
        designs: designs.map((d) => ({
          ...d,
          title: wrapUntrustedContent(d.title, 200),
        })),
        source: sourceRef("https://www.canva.com/projects", "Designs Canva"),
        total: designs.length,
      };
    },
    inputSchema: z.object({
      continuation: z.string().max(400).optional(),
      maxResults: z.number().int().min(1).max(30).optional(),
      ownership: z.enum(["any", "owned", "shared"]).default("any"),
      query: z.string().max(200).optional(),
    }),
  });
}

function canvaGetDesign(deps: PluginToolDeps) {
  return tool({
    description:
      "Lit les métadonnées d'un design Canva précis (titre, pages, liens).",
    execute: async ({ designId }) => {
      const token = await bearerFor(deps, "canva");
      if (!token.ok) return { error: token.error };
      const res = await callAuthorized<{ design?: Record<string, unknown> }>({
        accessToken: token.data,
        base: CANVA_BASE,
        descriptor,
        path: `/designs/${encodeSegment(designId)}`,
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const shaped = res.data.design ? shapeDesign(res.data.design) : null;
      return {
        design: shaped
          ? {
              ...shaped,
              title: wrapUntrustedContent(shaped.title, 200),
            }
          : null,
        source: sourceRef(
          shaped?.editUrl ?? shaped?.viewUrl ?? "https://www.canva.com/",
          shaped?.title ?? "Design Canva"
        ),
      };
    },
    inputSchema: z.object({
      designId: z.string().min(3).max(80),
    }),
  });
}

function canvaListFolderItems(deps: PluginToolDeps) {
  return tool({
    description:
      "Liste les éléments d'un dossier Canva (« root » pour la racine).",
    execute: async ({ continuation, folderId, maxResults }) => {
      const token = await bearerFor(deps, "canva");
      if (!token.ok) return { error: token.error };
      const limit = clampLimit(maxResults, 20, 50);
      const res = await callAuthorized<{
        continuation?: string;
        items?: Record<string, unknown>[];
      }>({
        accessToken: token.data,
        base: CANVA_BASE,
        descriptor,
        path: `/folders/${encodeSegment(folderId)}/items`,
        query: { continuation: continuation?.trim() || undefined },
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const items = (res.data.items ?? []).slice(0, limit).map((item) => {
        const type = typeof item.type === "string" ? item.type : "unknown";
        const nested = item[type] as Record<string, unknown> | undefined;
        const rawTitle = truncateText(
          nested?.title ?? nested?.name ?? "Sans titre",
          140
        );
        return {
          id: typeof nested?.id === "string" ? nested.id : null,
          title: wrapUntrustedContent(rawTitle ?? "Sans titre", 200),
          type,
        };
      });
      return {
        continuation: res.data.continuation ?? null,
        folderId,
        items,
        source: sourceRef("https://www.canva.com/folder", "Dossier Canva"),
        total: items.length,
      };
    },
    inputSchema: z.object({
      continuation: z.string().max(400).optional(),
      folderId: z.string().min(1).max(80).default("root"),
      maxResults: z.number().int().min(1).max(50).optional(),
    }),
  });
}

function canvaCreateDesign(deps: PluginToolDeps) {
  return tool({
    description:
      "Crée un nouveau design simple dans Canva (compatible Canva Free).",
    execute: async ({ height, preset, title, width }) => {
      const token = await bearerFor(deps, "canva");
      if (!token.ok) return { error: token.error };
      const designType =
        width && height
          ? { height, type: "custom", width }
          : { name: preset ?? "presentation", type: "preset" };
      const res = await callAuthorized<{ design?: Record<string, unknown> }>({
        accessToken: token.data,
        base: CANVA_BASE,
        body: JSON.stringify({
          design_type: designType,
          title: title.trim().slice(0, 120),
        }),
        descriptor,
        method: "POST",
        path: "/designs",
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const shaped = res.data.design ? shapeDesign(res.data.design) : null;
      return {
        design: shaped,
        source: sourceRef(
          shaped?.editUrl ?? "https://www.canva.com/",
          shaped?.title ?? "Nouveau design Canva"
        ),
      };
    },
    inputSchema: z.object({
      height: z.number().int().min(40).max(8000).optional(),
      preset: z.enum(["doc", "presentation", "whiteboard"]).optional(),
      title: z.string().min(1).max(120),
      width: z.number().int().min(40).max(8000).optional(),
    }),
  });
}

function canvaExportDesign(deps: PluginToolDeps) {
  return tool({
    description:
      "Lance un export asynchrone d'un design Canva aux formats gratuits (pdf, png ou jpg).",
    execute: async ({ designId, format, pages }) => {
      const token = await bearerFor(deps, "canva");
      if (!token.ok) return { error: token.error };
      const formatPayload: Record<string, unknown> = { type: format };
      if (pages && pages.length > 0) {
        formatPayload.pages = pages.slice(0, 50);
      }
      const res = await callAuthorized<{ job?: Record<string, unknown> }>({
        accessToken: token.data,
        base: CANVA_BASE,
        body: JSON.stringify({
          design_id: designId,
          format: formatPayload,
        }),
        descriptor,
        method: "POST",
        path: "/exports",
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const job = res.data.job;
      return {
        exportJob: {
          id: typeof job?.id === "string" ? job.id : null,
          status: typeof job?.status === "string" ? job.status : null,
          urls: Array.isArray(job?.urls) ? job.urls.slice(0, 10) : [],
        },
        source: sourceRef("https://www.canva.com/", "Export Canva"),
      };
    },
    inputSchema: z.object({
      designId: z.string().min(3).max(80),
      format: z.enum(["pdf", "png", "jpg"]).default("pdf"),
      pages: z.array(z.number().int().min(1).max(200)).max(50).optional(),
    }),
  });
}

function canvaGetExport(deps: PluginToolDeps) {
  return tool({
    description: "Consulte le statut et les URL temporaires d'un export Canva.",
    execute: async ({ exportId }) => {
      const token = await bearerFor(deps, "canva");
      if (!token.ok) return { error: token.error };
      const res = await callAuthorized<{ job?: Record<string, unknown> }>({
        accessToken: token.data,
        base: CANVA_BASE,
        descriptor,
        path: `/exports/${encodeSegment(exportId)}`,
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const job = res.data.job;
      return {
        exportJob: {
          id: typeof job?.id === "string" ? job.id : null,
          status: typeof job?.status === "string" ? job.status : null,
          urls: Array.isArray(job?.urls) ? job.urls.slice(0, 20) : [],
        },
        source: sourceRef("https://www.canva.com/", "Statut export Canva"),
      };
    },
    inputSchema: z.object({
      exportId: z.string().min(3).max(120),
    }),
  });
}

export const canvaPlugin: PluginDefinition = {
  createTools: (deps) => ({
    canvaCreateDesign: canvaCreateDesign(deps),
    canvaExportDesign: canvaExportDesign(deps),
    canvaGetDesign: canvaGetDesign(deps),
    canvaGetExport: canvaGetExport(deps),
    canvaGetProfile: canvaGetProfile(deps),
    canvaListDesigns: canvaListDesigns(deps),
    canvaListFolderItems: canvaListFolderItems(deps),
  }),
  manifest: manifest as PluginManifest,
};
