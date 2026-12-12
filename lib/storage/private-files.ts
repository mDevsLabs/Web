import "server-only";

/**
 * Accès serveur aux objets PRIVÉS du stockage (Z1/S3 et Vercel Blob privé).
 *
 * POURQUOI CE MODULE
 *
 * Les documents privés (bibliothèque, fichiers de projets, pièces jointes du
 * support) ne sont plus déposés en `public-read`. Leur URL de stockage n'est
 * donc plus lisible par un tiers qui l'aurait interceptée : le contenu ne
 * sort d'ici que via la route proxy authentifiée `/api/storage/private`, après
 * vérification de propriété.
 *
 * La clé canonique (`node-<id>:<bucket>:<chemin>` ou `blob:<pathname>`) est
 * persistée en base ; ce module la relit pour retrouver le bon nœud sans
 * jamais exposer cette clé au client.
 */

import { del, get } from "@vercel/blob";
import {
  buildS3Client,
  findStorageNodeForRecord,
  getFallbackNodes,
  getStorageNodes,
} from "@/lib/vibe/server/api/backend/storage";

const REMOTE_DELETE_TIMEOUT_MS = 15_000;
const REMOTE_READ_TIMEOUT_MS = 30_000;

export type StorageObjectStream =
  | {
      body: ReadableStream<Uint8Array> | null;
      contentLength: number | null;
      contentType: string | null;
      ok: true;
    }
  | { error: "not_found" | "unavailable"; ok: false };

export function isVercelBlobUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    return new URL(url).hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}

function hasVercelBlobToken(): boolean {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim()
  );
}

function resolveBlobPathname(
  r2Key: string,
  url?: string | null
): string | null {
  if (r2Key.startsWith("blob:")) {
    return r2Key.slice("blob:".length) || null;
  }
  if (!isVercelBlobUrl(url)) {
    return null;
  }
  try {
    const parsed = new URL(url as string);
    return decodeURIComponent(parsed.pathname.replace(/^\//, "")) || null;
  } catch {
    return null;
  }
}

/**
 * Ouvre un objet privé en lecture. L'appelant a déjà vérifié l'autorisation :
 * ce module ne prend aucune décision d'accès.
 */
export async function fetchStorageObject(params: {
  r2Key: string;
  url?: string | null;
}): Promise<StorageObjectStream> {
  const { r2Key, url } = params;

  const blobPathname = resolveBlobPathname(r2Key, url);
  if (blobPathname) {
    if (!hasVercelBlobToken()) {
      return { error: "unavailable", ok: false };
    }
    // Compatibilité : les blobs déposés avant ce correctif sont PUBLICs et
    // `get(..., { access: "private" })` échoue sur eux. On tente le privé
    // d'abord, puis le public en repli — la vérification d'accès a déjà eu
    // lieu dans la route, l'objet n'est jamais exposé directement.
    for (const access of ["private", "public"] as const) {
      try {
        const result = await get(blobPathname, {
          access,
          useCache: false,
        });
        if (!result) {
          return { error: "not_found", ok: false };
        }
        if (result.statusCode !== 200) {
          continue;
        }
        return {
          body: result.stream,
          contentLength: Number.isFinite(result.blob.size)
            ? Number(result.blob.size)
            : null,
          contentType: result.blob.contentType ?? null,
          ok: true,
        };
      } catch {
        // Mauvais niveau d'accès pour ce store : on tente le suivant.
      }
    }
    return { error: "unavailable", ok: false };
  }

  const nodes = getStorageNodes();
  if (!r2Key || nodes.length === 0) {
    return { error: "unavailable", ok: false };
  }

  const { node, rawKey } = findStorageNodeForRecord(r2Key, url ?? undefined);
  if (!node) {
    return { error: "unavailable", ok: false };
  }

  try {
    const client = await buildS3Client(node);
    const objectUrl = `${node.endpoint}/${node.bucket}/${rawKey}`;
    const signed = await client.sign(objectUrl, { method: "GET" });
    const response = await fetch(signed.url, {
      cache: "no-store",
      headers: signed.headers,
      method: "GET",
      signal: AbortSignal.timeout(REMOTE_READ_TIMEOUT_MS),
    });
    if (response.status === 404) {
      return { error: "not_found", ok: false };
    }
    if (!response.ok) {
      return { error: "unavailable", ok: false };
    }
    const lengthHeader = response.headers.get("content-length");
    const contentLength = lengthHeader
      ? Number.parseInt(lengthHeader, 10)
      : Number.NaN;
    return {
      body: response.body,
      contentLength: Number.isFinite(contentLength) ? contentLength : null,
      contentType: response.headers.get("content-type"),
      ok: true,
    };
  } catch {
    return { error: "unavailable", ok: false };
  }
}

/**
 * Lit intégralement un objet privé en mémoire (outils Agent, extraction de
 * documents). Le flux est consommé côté serveur : aucune URL n'est exposée.
 */
export async function readStorageObject(params: {
  r2Key: string;
  url?: string | null;
}): Promise<
  | { buffer: Buffer; contentType: string; ok: true }
  | { error: "not_found" | "unavailable"; ok: false }
> {
  const object = await fetchStorageObject(params);
  if (!object.ok) {
    return object;
  }
  if (!object.body) {
    return { error: "not_found", ok: false };
  }
  try {
    const buffer = Buffer.from(await new Response(object.body).arrayBuffer());
    return {
      buffer,
      contentType: object.contentType ?? "application/octet-stream",
      ok: true,
    };
  } catch {
    return { error: "unavailable", ok: false };
  }
}

/**
 * Supprime un objet distant. Utilisé pour la suppression explicite comme pour
 * le nettoyage compensatoire quand la persistance en base échoue après
 * l'écriture du binaire.
 */
export async function deleteStorageObject(params: {
  r2Key?: string | null;
  url?: string | null;
}): Promise<{ error?: string; ok: boolean }> {
  const { r2Key, url } = params;
  if (!r2Key && !url) {
    return { ok: true };
  }

  // Même sans clé (lignes historiques), l'URL suffit à reconnaître un blob.
  const blobPathname = resolveBlobPathname(r2Key ?? "", url);
  if (blobPathname) {
    if (!hasVercelBlobToken()) {
      return { ok: true };
    }
    try {
      await del(url && isVercelBlobUrl(url) ? url : blobPathname);
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (
        message.toLowerCase().includes("not found") ||
        message.includes("404")
      ) {
        return { ok: true };
      }
      return { error: message, ok: false };
    }
  }

  const nodes = getStorageNodes();
  if (!r2Key || nodes.length === 0) {
    return { ok: true };
  }

  const { node, rawKey } = findStorageNodeForRecord(r2Key, url ?? undefined);
  const candidates = [node];
  if (!r2Key.startsWith("node-")) {
    for (const fallbackNode of getFallbackNodes(node).slice(1)) {
      if (fallbackNode) {
        candidates.push(fallbackNode);
      }
    }
  }

  let lastFailure = "inconnue";
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const client = await buildS3Client(candidate);
      const deleteUrl = `${candidate.endpoint}/${candidate.bucket}/${rawKey}`;
      const response = await client.fetch(deleteUrl, {
        method: "DELETE",
        signal: AbortSignal.timeout(REMOTE_DELETE_TIMEOUT_MS),
      });
      if (response.ok || response.status === 404) {
        return { ok: true };
      }
      lastFailure = `HTTP ${response.status}`;
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : "erreur réseau";
    }
  }

  return { error: lastFailure, ok: false };
}
