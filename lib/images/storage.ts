import "server-only";

/**
 * Conservation des images générées sur le stockage du dépôt (Z1/S3).
 *
 * POURQUOI CE MODULE
 *
 * Les modèles FLUX renvoient `result.sample`, une URL signée servie par leur
 * CDN. Black Forest Labs documente qu'elle expire (10 minutes) et demande de la
 * télécharger puis de la re-servir depuis notre infrastructure. La stocker
 * telle quelle en base produisait exactement ce que l'on voyait : une image
 * affichée une fois puis définitivement cassée, et refusée par la CSP
 * `img-src` de toute façon puisque l'hôte n'y figure pas.
 *
 * Les octets sont donc déposés dans le pool de stockage du dépôt (déjà utilisé
 * pour les avatars et les envois), et l'URL publique renvoyée
 * (`https://s3.z1storage.com/…`) est autorisée par la CSP `img-src` comme par
 * `images.remotePatterns`.
 */

import { randomUUID } from "node:crypto";
import { put } from "@vercel/blob";
import { sniffImageMime } from "@/lib/net/fetch-image";
import {
  getStorageNodes,
  selectStorageNode,
  uploadWithFallback,
} from "@/lib/vibe/server/api/backend/storage";

const EXTENSIONS: Record<string, string> = {
  "image/avif": "avif",
  "image/gif": "gif",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export type PersistGeneratedImageResult =
  | { ok: true; url: string }
  | {
      ok: false;
      reason: "empty" | "invalid_image" | "no_storage" | "upload_failed";
    };

// Nombre de tentatives d'envoi vers le stockage objet avant abandon.
// Une image générée est payante (quota) : on retente brièvement un échec
// transitoire (bucket indisponible, réseau) plutôt que de basculer sur une
// URL signée qui expirerait.
const UPLOAD_ATTEMPTS = 3;
const UPLOAD_RETRY_DELAY_MS = 250;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasVercelBlobToken(): boolean {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim()
  );
}

async function uploadToVercelBlob(params: {
  buffer: Uint8Array;
  contentType: string;
  key: string;
}): Promise<string | null> {
  if (!hasVercelBlobToken()) {
    return null;
  }
  for (let attempt = 1; attempt <= UPLOAD_ATTEMPTS; attempt += 1) {
    try {
      const blob = await put(params.key, Buffer.from(params.buffer), {
        access: "public",
        addRandomSuffix: false,
        contentType: params.contentType,
      });
      if (blob?.url) {
        return blob.url;
      }
    } catch (error) {
      console.warn(
        `[ImageStorage] Échec Vercel Blob (tentative ${attempt}/${UPLOAD_ATTEMPTS}):`,
        error instanceof Error ? error.message : String(error)
      );
    }
    if (attempt < UPLOAD_ATTEMPTS) {
      await pause(UPLOAD_RETRY_DELAY_MS * attempt);
    }
  }
  return null;
}

/**
 * Dépose les octets d'une image générée et renvoie son URL publique.
 *
 * Utilise le pool S3/Z1 s'il est configuré avec des identifiants valides,
 * puis bascule sur Vercel Blob (`@vercel/blob`) en priorité/repli lorsque
 * le jeton Blob est disponible (comme `/api/files/upload`).
 */
export async function persistGeneratedImage(params: {
  buffer: Uint8Array;
  contentType: string;
  userId: string;
}): Promise<PersistGeneratedImageResult> {
  if (!params.buffer || params.buffer.byteLength === 0) {
    return { ok: false, reason: "empty" };
  }

  // Dernière barrière avant l'écriture : un buffer non vide n'est pas une
  // image. Les octets magiques décident du type ET de l'extension — le
  // `contentType` de l'appelant n'est plus qu'une indication.
  const sniffedType = sniffImageMime(params.buffer);
  if (!sniffedType) {
    return { ok: false, reason: "invalid_image" };
  }

  const s3Nodes = getStorageNodes();
  const blobAvailable = hasVercelBlobToken();

  // Aucune credential de stockage (ni S3/Z1, ni Vercel Blob) sur cette instance.
  if (s3Nodes.length === 0 && !blobAvailable) {
    return { ok: false, reason: "no_storage" };
  }

  const contentType = sniffedType;
  const extension = EXTENSIONS[contentType] ?? "png";
  const key = `generations/${params.userId}/${randomUUID()}.${extension}`;

  if (s3Nodes.length > 0) {
    const node = selectStorageNode(params.userId);
    for (let attempt = 1; attempt <= UPLOAD_ATTEMPTS; attempt += 1) {
      const result = await uploadWithFallback(node, key, params.buffer, {
        acl: "public-read",
        contentDisposition: "inline",
        contentType,
      });
      if (result.success) {
        return { ok: true, url: result.publicUrl };
      }
      if (attempt < UPLOAD_ATTEMPTS) {
        await pause(UPLOAD_RETRY_DELAY_MS * attempt);
      }
    }
  }

  if (blobAvailable) {
    const blobUrl = await uploadToVercelBlob({
      buffer: params.buffer,
      contentType,
      key,
    });
    if (blobUrl) {
      return { ok: true, url: blobUrl };
    }
  }

  return { ok: false, reason: "upload_failed" };
}
