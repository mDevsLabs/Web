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
  | { ok: false; reason: "empty" | "no_storage" | "upload_failed" };

// Nombre de tentatives d'envoi vers le stockage objet avant abandon.
// Une image générée est payante (quota) : on retente brièvement un échec
// transitoire (bucket indisponible, réseau) plutôt que de basculer sur une
// URL signée qui expirerait.
const UPLOAD_ATTEMPTS = 3;
const UPLOAD_RETRY_DELAY_MS = 250;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Dépose les octets d'une image générée et renvoie son URL publique.
 *
 * Ne lève jamais : l'appelant doit pouvoir servir la génération même si le
 * stockage est momentanément indisponible (il retombe alors sur l'URL
 * d'origine, voire sur un data URI pour un `b64_json`).
 */
export async function persistGeneratedImage(params: {
  buffer: Uint8Array;
  contentType: string;
  userId: string;
}): Promise<PersistGeneratedImageResult> {
  if (!params.buffer || params.buffer.byteLength === 0) {
    return { ok: false, reason: "empty" };
  }

  // Aucune credential de stockage sur cette instance : inutile d'appeler S3
  // pour récolter une erreur réseau opaque.
  if (getStorageNodes().length === 0) {
    return { ok: false, reason: "no_storage" };
  }

  const contentType = params.contentType.toLowerCase().trim() || "image/png";
  const extension = EXTENSIONS[contentType] ?? "png";
  const node = selectStorageNode(params.userId);
  const key = `generations/${params.userId}/${randomUUID()}.${extension}`;

  // Reprise bornée : un échec transitoire ne doit pas faire perdre une image
  // déjà payée. Chaque tentative réutilise la même clé (idempotente).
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

  return { ok: false, reason: "upload_failed" };
}
