import "server-only";

/**
 * Synchronisation best-effort des images importées dans mAI vers la Bibliothèque
 * cloud de l'utilisateur (`cloud_files` + `cloud_storage_usage`).
 *
 * Pourquoi best-effort : l'import principal (`/api/files/upload`, Vercel Blob)
 * doit rester opérationnel même si le quota Bibliothèque est plein ou si le
 * stockage distant est momentanément indisponible.
 */

import { logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { uploadUserCloudFile } from "@/lib/db/queries/storage";

// Plafond aligné sur le stockage Bibliothèque.
const LIBRARY_MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

export type LibraryImageSyncResult =
  | {
      fileId: string | null;
      saved: true;
      url: string | null;
    }
  | {
      reason:
        | "file_too_large"
        | "not_image"
        | "quota_exceeded"
        | "unauthenticated"
        | "unavailable";
      saved: false;
    };

export async function syncUploadedImageToLibrary(params: {
  buffer: ArrayBuffer;
  contentType: string;
  filename: string;
  size: number;
}): Promise<LibraryImageSyncResult> {
  if (!params.contentType.toLowerCase().startsWith("image/")) {
    return { reason: "not_image", saved: false };
  }
  if (params.size <= 0 || params.size > LIBRARY_MAX_FILE_SIZE_BYTES) {
    return { reason: "file_too_large", saved: false };
  }

  try {
    const token = await getMaiSessionToken();
    if (!token) {
      return { reason: "unauthenticated", saved: false };
    }
    const auth = await requireUser(token);
    if (!auth) {
      return { reason: "unauthenticated", saved: false };
    }

    // SEC-37 : résolution autoritative du forfait en base (jamais le seul JWT).
    const tierResult = await resolveEffectiveUserTier(auth.user);
    if (!tierResult.ok) {
      return { reason: "unavailable", saved: false };
    }
    const upload = await uploadUserCloudFile({
      bytes: new Uint8Array(params.buffer),
      declaredType: params.contentType,
      filename: params.filename || "image",
      maxFileBytes: LIBRARY_MAX_FILE_SIZE_BYTES,
      userId: auth.userId,
      userTier: tierResult.tier,
    });

    if (!upload.ok) {
      if (upload.payload.status === 413 || upload.payload.status === 409) {
        return { reason: "quota_exceeded", saved: false };
      }
      logError(
        `Échec sync image Bibliothèque status=${upload.payload.status}`,
        new Error(upload.payload.message)
      );
      return { reason: "unavailable", saved: false };
    }

    return {
      fileId: upload.data.file.id ?? null,
      saved: true,
      url: upload.data.file.url ?? null,
    };
  } catch (error) {
    logError("Erreur sync image vers la Bibliothèque", error);
    return { reason: "unavailable", saved: false };
  }
}
