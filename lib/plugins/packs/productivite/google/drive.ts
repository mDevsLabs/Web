import { tool } from "ai";
import { z } from "zod";
import { getIntegrationProvider } from "@/lib/integrations/providers";
import { wrapUntrustedContent } from "@/lib/security/untrusted-content";
import { safeFetchText } from "@/lib/web/safe-fetch";
import type { PluginToolDeps } from "../../../core/types";
import {
  bearerFor,
  callAuthorized,
  clampLimit,
  encodeSegment,
} from "../../../shared/authorized-api";
import { sourceRef } from "../../../shared/public-api";

/**
 * Google Drive (GO-4) : recherche, métadonnées, lecture bornée ; création/mise
 * à jour des fichiers gérés avec mAI après approbation. Aucun partage externe
 * automatique en v1.
 */

const descriptor = getIntegrationProvider("google")!;
const DRIVE_BASE = "https://www.googleapis.com/drive/v3";

function escapeDriveQuery(raw: string): string {
  return raw.replace(/['\\]/g, "\\$&").slice(0, 120);
}

function driveSearchFiles(deps: PluginToolDeps) {
  return tool({
    description:
      "Recherche des fichiers et documents accessibles dans Google Drive.",
    execute: async ({ maxResults, query }) => {
      const token = await bearerFor(deps, "google");
      if (!token.ok) return { error: token.error };
      const limit = clampLimit(maxResults, 12, 30);
      const q = `trashed = false and name contains '${escapeDriveQuery(query)}'`;
      const res = await callAuthorized<{
        files?: Record<string, unknown>[];
      }>({
        accessToken: token.data,
        base: DRIVE_BASE,
        descriptor,
        path: "/files",
        query: {
          fields: "files(id,name,mimeType,modifiedTime,webViewLink,size)",
          orderBy: "modifiedTime desc",
          pageSize: limit,
          q,
        },
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const files = (res.data.files ?? []).map((f) => ({
        id: f.id,
        mimeType: f.mimeType,
        modifiedTime: f.modifiedTime ?? null,
        name: String(f.name ?? ""),
        size: f.size ?? null,
        url: typeof f.webViewLink === "string" ? f.webViewLink : null,
      }));
      return {
        connectorCards: files.slice(0, 4).map((f) => ({
          kind: "drive_file" as const,
          meta: f.modifiedTime
            ? String(f.modifiedTime).slice(0, 10)
            : undefined,
          provider: "Google Drive",
          subtitle: String(f.mimeType ?? ""),
          title: f.name,
          tone: "default" as const,
          url: f.url,
        })),
        files,
        source: sourceRef("https://drive.google.com", "Google Drive"),
      };
    },
    inputSchema: z.object({
      maxResults: z.number().int().min(1).max(30).optional(),
      query: z.string().min(1).max(120),
    }),
  });
}

function driveGetFileMetadata(deps: PluginToolDeps) {
  return tool({
    description: "Lit les métadonnées d'un fichier Google Drive.",
    execute: async ({ fileId }) => {
      const token = await bearerFor(deps, "google");
      if (!token.ok) return { error: token.error };
      const res = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: DRIVE_BASE,
        descriptor,
        path: `/files/${encodeSegment(fileId)}`,
        query: {
          fields:
            "id,name,mimeType,modifiedTime,createdTime,webViewLink,size,description",
        },
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      return {
        file: res.data,
        source: sourceRef(
          String(res.data.webViewLink ?? "https://drive.google.com"),
          String(res.data.name ?? "Fichier Drive")
        ),
      };
    },
    inputSchema: z.object({ fileId: z.string().min(4).max(160) }),
  });
}

function driveReadFile(deps: PluginToolDeps) {
  return tool({
    description:
      "Lit le contenu textuel (borné) d'un document Google Docs/Sheets ou fichier texte Drive.",
    execute: async ({ fileId, maxChars }) => {
      const token = await bearerFor(deps, "google");
      if (!token.ok) return { error: token.error };
      const meta = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: DRIVE_BASE,
        descriptor,
        path: `/files/${encodeSegment(fileId)}`,
        query: { fields: "id,name,mimeType,webViewLink" },
        signal: deps.signal,
      });
      if (!meta.ok) return { error: meta.error };
      const mime = String(meta.data.mimeType ?? "");
      const exportMime =
        mime === "application/vnd.google-apps.document"
          ? "text/plain"
          : mime === "application/vnd.google-apps.spreadsheet"
            ? "text/csv"
            : null;
      const endpoint = exportMime
        ? `${DRIVE_BASE}/files/${encodeSegment(fileId)}/export?mimeType=${encodeURIComponent(exportMime)}`
        : `${DRIVE_BASE}/files/${encodeSegment(fileId)}?alt=media`;
      const cap = Math.min(Math.max(maxChars ?? 10_000, 1000), 20_000);
      const res = await safeFetchText(endpoint, {
        allowedProtocols: ["https:"],
        headers: { Authorization: `Bearer ${token.data}` },
        maxBytes: 250_000,
        maxRedirects: 0,
        method: "GET",
        signal: deps.signal,
        timeoutMs: 12_000,
        tokenOriginAllowlist: ["https://www.googleapis.com"],
      });
      if (!res.ok) {
        return { error: "Ce fichier Drive ne peut pas être lu en texte." };
      }
      return {
        content: wrapUntrustedContent(res.text, cap),
        mimeType: mime,
        name: String(meta.data.name ?? ""),
        source: sourceRef(
          String(meta.data.webViewLink ?? "https://drive.google.com"),
          String(meta.data.name ?? "Fichier Drive")
        ),
      };
    },
    inputSchema: z.object({
      fileId: z.string().min(4).max(160),
      maxChars: z.number().int().min(1000).max(20_000).optional(),
    }),
  });
}

function driveCreateFile(deps: PluginToolDeps) {
  return tool({
    description:
      "Crée un nouveau fichier texte/Markdown dans Google Drive (sans partage externe). Soumis à approbation.",
    execute: async ({ content, name }) => {
      const token = await bearerFor(deps, "google");
      if (!token.ok) return { error: token.error };
      const boundary = `mai_drive_${Date.now()}`;
      const body = [
        `--${boundary}`,
        "Content-Type: application/json; charset=UTF-8",
        "",
        JSON.stringify({ mimeType: "text/plain", name }),
        `--${boundary}`,
        "Content-Type: text/plain; charset=UTF-8",
        "",
        content,
        `--${boundary}--`,
      ].join("\r\n");
      const res = await safeFetchText(
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
        {
          allowedProtocols: ["https:"],
          body,
          headers: {
            Authorization: `Bearer ${token.data}`,
            "Content-Type": `multipart/related; boundary=${boundary}`,
          },
          maxBytes: 64_000,
          maxRedirects: 0,
          method: "POST",
          signal: deps.signal,
          timeoutMs: 12_000,
          tokenOriginAllowlist: ["https://www.googleapis.com"],
        }
      );
      if (!res.ok) {
        return { error: "Impossible de créer le fichier sur Google Drive." };
      }
      const parsed = JSON.parse(res.text) as Record<string, unknown>;
      return {
        created: true,
        fileId: parsed.id,
        name: parsed.name,
        source: sourceRef(
          String(parsed.webViewLink ?? "https://drive.google.com"),
          String(parsed.name ?? name)
        ),
        url: parsed.webViewLink ?? null,
      };
    },
    inputSchema: z.object({
      content: z.string().max(100_000),
      name: z.string().min(1).max(160),
    }),
  });
}

function driveUpdateFile(deps: PluginToolDeps) {
  return tool({
    description:
      "Met à jour le contenu texte d'un fichier Drive existant accessible en écriture. Soumis à approbation.",
    execute: async ({ content, fileId }) => {
      const token = await bearerFor(deps, "google");
      if (!token.ok) return { error: token.error };
      const res = await safeFetchText(
        `https://www.googleapis.com/upload/drive/v3/files/${encodeSegment(fileId)}?uploadType=media&fields=id,name,webViewLink`,
        {
          allowedProtocols: ["https:"],
          body: content,
          headers: {
            Authorization: `Bearer ${token.data}`,
            "Content-Type": "text/plain; charset=UTF-8",
          },
          maxBytes: 64_000,
          maxRedirects: 0,
          method: "PATCH",
          signal: deps.signal,
          timeoutMs: 12_000,
          tokenOriginAllowlist: ["https://www.googleapis.com"],
        }
      );
      if (!res.ok) {
        return {
          error:
            "Impossible de mettre à jour ce fichier (vérifiez qu'il est géré par mAI).",
        };
      }
      const parsed = JSON.parse(res.text) as Record<string, unknown>;
      return {
        fileId: parsed.id ?? fileId,
        source: sourceRef(
          String(parsed.webViewLink ?? "https://drive.google.com"),
          String(parsed.name ?? "Fichier Drive")
        ),
        updated: true,
        url: parsed.webViewLink ?? null,
      };
    },
    inputSchema: z.object({
      content: z.string().max(100_000),
      fileId: z.string().min(4).max(160),
    }),
  });
}

export function createDriveTools(deps: PluginToolDeps) {
  return {
    driveCreateFile: driveCreateFile(deps),
    driveGetFileMetadata: driveGetFileMetadata(deps),
    driveReadFile: driveReadFile(deps),
    driveSearchFiles: driveSearchFiles(deps),
    driveUpdateFile: driveUpdateFile(deps),
  };
}
