import { z } from "zod";
import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import {
  extractDocument,
  fetchDocumentBuffer,
  MAX_EXTRACT_CHARS,
  MIN_EXTRACT_CHARS,
} from "@/lib/agent/tools/internal/extract";
import { type AgentSource, toolFailure, toolSuccess } from "@/lib/agent/types";
import { getUserCloudFileObject } from "@/lib/db/queries/storage";
import { readStorageObject } from "@/lib/storage/private-files";
import {
  isTokenOriginAllowed,
  tokenOriginAllowlist,
} from "@/lib/web/safe-fetch";

const readFileInputSchema = z
  .object({
    extractTables: z
      .boolean()
      .optional()
      .describe(
        "Extrait aussi les tableaux détectés, renvoyés en CSV (pertinent pour PDF et DOCX)."
      ),
    fileId: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Identifiant du fichier dans la bibliothèque mAI de l'utilisateur."
      ),
    maxChars: z
      .number()
      .int()
      .min(MIN_EXTRACT_CHARS)
      .max(MAX_EXTRACT_CHARS)
      .optional()
      .describe("Nombre maximum de caractères renvoyés (défaut 100 000)."),
    url: z
      .string()
      .url()
      .optional()
      .describe("URL publique du document à lire."),
  })
  .refine((value) => Boolean(value.fileId || value.url), {
    message: "Fournissez soit 'fileId' (bibliothèque), soit 'url'.",
  });

// Résout un fichier de la bibliothèque PRIVÉE en mémoire, côté serveur.
// L'ancienne version renvoyait l'URL de stockage puis la téléchargeait : les
// objets n'étant plus publics, on lit directement le buffer depuis la clé
// canonique, après vérification de propriété par la requête SQL.
async function resolveLibraryFile(params: {
  fileId: string;
  userId: string;
}): Promise<
  | { buffer: Buffer; contentType: string; mimeType: string; name: string }
  | { error: string }
> {
  try {
    const file = await getUserCloudFileObject(params.userId, params.fileId);
    if (!file?.r2_key) {
      return { error: "Fichier introuvable dans la bibliothèque." };
    }
    const object = await readStorageObject({
      r2Key: file.r2_key,
      url: file.url,
    });
    if (!object.ok) {
      return {
        error:
          object.error === "not_found"
            ? "Le contenu du fichier est introuvable."
            : "Le stockage de fichiers est momentanément indisponible.",
      };
    }
    return {
      buffer: object.buffer,
      contentType: object.contentType,
      mimeType: file.mime_type || object.contentType,
      name: file.original_name ?? file.filename ?? "document",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "inconnue";
    return { error: `Résolution du fichier impossible : ${message}.` };
  }
}

export const readFileTool = defineTool({
  ...requireAgentToolMetadata("read_file"),
  execute: async (input, context) => {
    const source: { authHeader?: string; name?: string; url?: string } = {};
    let prefetched: { buffer: Buffer; contentType: string } | null = null;
    let extractionUrl = "";

    if (input.fileId) {
      const resolved = await resolveLibraryFile({
        fileId: input.fileId,
        userId: context.userId,
      });
      if ("error" in resolved) {
        return toolFailure("file_unavailable", resolved.error);
      }
      prefetched = {
        buffer: resolved.buffer,
        contentType: resolved.contentType,
      };
      source.name = resolved.name;
      // Le nom porte l'extension : c'est elle qui oriente pdf-parse / mammoth
      // / Papa lors de l'extraction.
      extractionUrl = resolved.name;
    } else if (input.url) {
      source.url = input.url;
      extractionUrl = input.url;
      // Le jeton de session mAI ne doit jamais partir vers l'URL qu'un tiers a
      // pu placer dans la bibliothèque : il n'est joint que si l'origine cible
      // fait partie de la liste blanche explicite (et il est de nouveau
      // retiré à chaque redirection par le client HTTP).
      const allowlist = tokenOriginAllowlist();
      if (isTokenOriginAllowed(input.url, allowlist)) {
        source.authHeader = `Bearer ${context.sessionToken}`;
      }
    }

    if (!extractionUrl) {
      return toolFailure(
        "invalid_input",
        "Aucune source lisible fournie (ni 'fileId', ni 'url')."
      );
    }

    let documentBuffer: Buffer;
    let documentContentType: string;
    if (prefetched) {
      documentBuffer = prefetched.buffer;
      documentContentType = prefetched.contentType;
    } else {
      const fetched = await fetchDocumentBuffer({
        headers: source.authHeader
          ? { Authorization: source.authHeader }
          : undefined,
        signal: context.signal,
        url: extractionUrl,
      });
      if ("error" in fetched) {
        return toolFailure("read_failed", fetched.error);
      }
      documentBuffer = fetched.buffer;
      documentContentType = fetched.contentType;
    }

    const extracted = await extractDocument({
      buffer: documentBuffer,
      contentType: documentContentType,
      extractTables: input.extractTables,
      maxChars: input.maxChars,
      url: extractionUrl,
    });
    if (extracted.error || !extracted.data) {
      return toolFailure(
        "read_failed",
        extracted.error ?? "Lecture du document impossible."
      );
    }

    const document = extracted.data;
    const name = source.name ?? extractionUrl.split("/").pop() ?? "document";

    const sources: AgentSource[] = [
      {
        fileId: input.fileId,
        id: `file-${input.fileId ?? name}`,
        kind: input.fileId ? "library" : "file",
        metadata: {
          contentType: document.contentType,
          pages: document.pages,
          truncated: document.isTruncated,
        },
        title: name,
        url: input.url,
      },
    ];

    return toolSuccess(
      {
        contentType: document.contentType,
        headings: document.headings,
        isTruncated: document.isTruncated,
        length: document.length,
        name,
        pages: document.pages,
        tables: document.tables,
        text: document.text,
      },
      sources
    );
  },
  schema: readFileInputSchema,
  summarize: (data) => {
    const value = (data ?? {}) as {
      isTruncated?: boolean;
      length?: number;
      name?: string;
    };
    const length = value.length ?? 0;
    return `${(value.name ?? "document").slice(0, 60)} · ${length.toLocaleString(
      "fr-FR"
    )} caractères${value.isTruncated ? " (tronqué)" : ""}`;
  },
});
