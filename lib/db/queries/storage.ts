import "server-only";

import { randomUUID } from "node:crypto";
import { del, put } from "@vercel/blob";
import type { ApiErrorPayload } from "@/lib/api/error-schema";
import { getTierStorageBytes } from "@/lib/plans/tier-limits";
import { decideCloudUpload } from "@/lib/storage/cloud-upload-policy";
import {
  buildS3Client,
  findStorageNodeForRecord,
  getFallbackNodes,
  getStorageNodes,
  selectStorageNode,
  uploadWithFallback,
} from "@/lib/vibe/server/api/backend/storage";
import { dbReady, getRawClient } from "./connection";

const DEFAULT_CLOUD_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;
const REMOTE_DELETE_TIMEOUT_MS = 15_000;

function hasVercelBlobToken(): boolean {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim()
  );
}

function isVercelBlobUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    return new URL(url).hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}

async function deleteRemoteCloudObject(params: {
  r2Key?: string | null;
  url?: string | null;
}): Promise<{ error?: string; ok: boolean }> {
  const { r2Key, url } = params;
  const isBlob =
    Boolean(r2Key?.startsWith("blob:")) ||
    (isVercelBlobUrl(url) && !r2Key?.startsWith("node-"));

  if (isBlob) {
    if (!url || !hasVercelBlobToken()) {
      return { ok: true };
    }
    try {
      await del(url);
      return { ok: true };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.toLowerCase().includes("not found") || msg.includes("404")) {
        return { ok: true };
      }
      return { error: msg, ok: false };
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
      candidates.push(fallbackNode);
    }
  }

  let lastFailure = "inconnue";
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const s3Client = await buildS3Client(candidate);
      const deleteUrl = `${candidate.endpoint}/${candidate.bucket}/${rawKey}`;
      const delRes = await s3Client.fetch(deleteUrl, {
        method: "DELETE",
        signal: AbortSignal.timeout(REMOTE_DELETE_TIMEOUT_MS),
      });
      if (delRes.ok || delRes.status === 404) {
        return { ok: true };
      }
      lastFailure = `HTTP ${delRes.status}`;
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : "erreur réseau";
    }
  }

  return { error: lastFailure, ok: false };
}

export interface CloudFileInfo {
  filename: string;
  id: string;
  mime_type: string;
  original_name: string;
  size_bytes: number;
  uploaded_at: string;
  url: string;
}

export interface CloudStorageStats {
  bytes_limit: number;
  bytes_used: number;
  files_count: number;
  over_limit: boolean;
  percent_used: number;
  tier: string;
}

/**
 * Récupère les métriques de stockage Cloud pour un utilisateur depuis Neon.
 */
export async function getUserCloudStorage(
  userId: string,
  userTier = "Free"
): Promise<CloudStorageStats> {
  await dbReady().catch(() => null);
  const sql = getRawClient();
  if (!sql) {
    const bytesLimit = getTierStorageBytes(userTier);
    return {
      bytes_limit: bytesLimit,
      bytes_used: 0,
      files_count: 0,
      over_limit: false,
      percent_used: 0,
      tier: userTier,
    };
  }

  try {
    const [uRows, usageRows] = await Promise.all([
      sql<{ tier: string | null }[]>`
        SELECT tier FROM users
        WHERE id::text = ${userId}::text
           OR username = ${userId}::text
           OR email = ${userId}::text
        LIMIT 1
      `.catch(() => []),
      sql<{ bytes_used: number | string; files_count: number | string }[]>`
        SELECT COALESCE(SUM(bytes_used::numeric), 0) AS bytes_used,
               COALESCE(SUM(files_count::numeric), 0) AS files_count
        FROM cloud_storage_usage
        WHERE (
          user_id = ${userId}::text
          OR user_id IN (SELECT id::text FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
          OR user_id IN (SELECT email FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
          OR user_id IN (SELECT username FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
        )
        LIMIT 1
      `.catch(() => []),
    ]);

    const effectiveTier = (uRows[0]?.tier || userTier || "Free").trim();
    const bytesUsed = Number(usageRows[0]?.bytes_used || 0);
    const filesCount = Number(usageRows[0]?.files_count || 0);
    const bytesLimit = getTierStorageBytes(effectiveTier);
    const percentUsed =
      bytesLimit > 0 ? Math.min(100, (bytesUsed / bytesLimit) * 100) : 0;

    return {
      bytes_limit: bytesLimit,
      bytes_used: bytesUsed,
      files_count: filesCount,
      // Limite à 0 = aucune limite connue : ne pas signaler de dépassement.
      over_limit: bytesLimit > 0 && bytesUsed >= bytesLimit,
      percent_used: Math.round(percentUsed * 100) / 100,
      tier: effectiveTier,
    };
  } catch (error) {
    console.error("[Storage] Erreur récupération cloud_storage_usage:", error);
    const bytesLimit = getTierStorageBytes(userTier);
    return {
      bytes_limit: bytesLimit,
      bytes_used: 0,
      files_count: 0,
      over_limit: false,
      percent_used: 0,
      tier: userTier,
    };
  }
}

/**
 * Récupère la liste des fichiers Cloud de l'utilisateur depuis Neon.
 */
export async function getUserCloudFiles(
  userId: string,
  limit = 200
): Promise<CloudFileInfo[]> {
  await dbReady().catch(() => null);
  const sql = getRawClient();
  if (!sql) return [];

  try {
    const rows = await sql<CloudFileInfo[]>`
      SELECT id::text, filename, original_name, url, size_bytes::int, mime_type, uploaded_at::text
      FROM cloud_files
      WHERE (
        user_id = ${userId}::text
        OR user_id IN (SELECT id::text FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
        OR user_id IN (SELECT email FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
        OR user_id IN (SELECT username FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
      )
      ORDER BY uploaded_at DESC
      LIMIT ${limit}
    `.catch(() => []);

    return rows;
  } catch (error) {
    console.error("[Storage] Erreur récupération cloud_files:", error);
    return [];
  }
}

/**
 * Renomme un fichier Cloud dans Neon.
 */
export async function renameUserCloudFile(
  fileId: string,
  userId: string,
  newName: string
): Promise<boolean> {
  await dbReady().catch(() => null);
  const sql = getRawClient();
  if (!sql) return false;

  try {
    const result = await sql`
      UPDATE cloud_files
      SET original_name = ${newName}
      WHERE (id::text = ${fileId}::text OR filename = ${fileId})
        AND (
          user_id = ${userId}::text
          OR user_id IN (SELECT id::text FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
          OR user_id IN (SELECT email FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
          OR user_id IN (SELECT username FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
        )
      RETURNING id
    `;
    return result.length > 0;
  } catch (error) {
    console.error("[Storage] Erreur renommage cloud_files:", error);
    return false;
  }
}

export type CloudUploadData = {
  file: CloudFileInfo;
  percent_used: number;
  storage: CloudStorageStats;
  success: true;
};

export type CloudUploadResult =
  | { data: CloudUploadData; ok: true; status: 200 }
  | { ok: false; payload: ApiErrorPayload };

/**
 * Téléverse un fichier vers le stockage objet (Z1/S3 ou repli Vercel Blob)
 * puis enregistre la métadonnée et le quota directement dans Neon, sans
 * passer par l'ancien backend Val Town.
 */
export async function uploadUserCloudFile(params: {
  bytes: Uint8Array;
  declaredType: string;
  filename: string;
  maxFileBytes?: number;
  userId: string;
  userTier?: string | null;
}): Promise<CloudUploadResult> {
  const fileSize = params.bytes.byteLength;
  if (fileSize <= 0) {
    return {
      ok: false,
      payload: {
        code: "invalid_request",
        message: "Le fichier est vide.",
        status: 400,
      },
    };
  }

  const maxFileBytes = params.maxFileBytes ?? DEFAULT_CLOUD_UPLOAD_MAX_BYTES;
  if (fileSize > maxFileBytes) {
    return {
      ok: false,
      payload: {
        code: "payload_too_large",
        message: `Le fichier dépasse la limite de ${Math.round(maxFileBytes / 1024 / 1024)} Mo.`,
        status: 413,
      },
    };
  }

  const safeOriginal =
    (params.filename || "fichier").trim().slice(0, 255) || "fichier";
  const decision = decideCloudUpload({
    bytes: params.bytes,
    declaredType: params.declaredType,
    filename: safeOriginal,
  });
  if (!decision.ok) {
    return {
      ok: false,
      payload: {
        code: "unsupported_media_type",
        message: decision.error,
        status: 400,
      },
    };
  }

  await dbReady().catch(() => null);
  const sql = getRawClient();
  if (!sql) {
    return {
      ok: false,
      payload: {
        code: "database_error",
        message: "Base de données indisponible.",
        status: 503,
      },
    };
  }

  const s3Nodes = getStorageNodes();
  const blobAvailable = hasVercelBlobToken();
  if (s3Nodes.length === 0 && !blobAvailable) {
    return {
      ok: false,
      payload: {
        code: "service_unavailable",
        message:
          "Le stockage de fichiers n'est pas configuré sur cette instance.",
        status: 503,
      },
    };
  }

  // Résolution de l'identifiant canonique et du forfait réel en base pour
  // que `cloud_files.user_id` et le quota restent cohérents même si la session
  // portait un e-mail ou un pseudo.
  let canonicalUserId = params.userId;
  let effectiveTier = params.userTier || "Free";
  try {
    const userRows = await sql<{ id: string; tier: string | null }[]>`
      SELECT id::text AS id, tier FROM users
      WHERE id::text = ${params.userId}::text
         OR LOWER(email) = LOWER(${params.userId})
         OR LOWER(username) = LOWER(${params.userId})
      LIMIT 1
    `;
    if (userRows[0]?.id) {
      canonicalUserId = userRows[0].id;
      effectiveTier = userRows[0].tier || effectiveTier;
    }
  } catch {
    // Repli sur l'identifiant déjà vérifié par la session.
  }

  const currentStorage = await getUserCloudStorage(
    canonicalUserId,
    effectiveTier
  );
  if (
    currentStorage.bytes_limit > 0 &&
    currentStorage.bytes_used + fileSize > currentStorage.bytes_limit
  ) {
    return {
      ok: false,
      payload: {
        code: "quota_exceeded",
        details: {
          bytes_limit: currentStorage.bytes_limit,
          bytes_used: currentStorage.bytes_used,
        },
        message: "Le quota de la Bibliothèque est atteint.",
        status: 409,
      },
    };
  }

  const rawExt =
    safeOriginal
      .split(".")
      .pop()
      ?.replace(/[^a-zA-Z0-9]/g, "")
      .toLowerCase() || "bin";
  const uniqueId = randomUUID();
  const cleanFilename = `${uniqueId}.${rawExt.slice(0, 16) || "bin"}`;
  const fileKey = `cloud/${canonicalUserId}/${cleanFilename}`;

  let storedKey = "";
  let publicUrl = "";

  if (s3Nodes.length > 0) {
    const primaryNode = selectStorageNode(`${canonicalUserId}-${uniqueId}`);
    const uploadResult = await uploadWithFallback(
      primaryNode,
      fileKey,
      params.bytes,
      {
        acl: "public-read",
        contentDisposition: decision.disposition,
        contentType: decision.contentType,
      }
    );
    if (uploadResult.success) {
      storedKey = `node-${uploadResult.activeNode.id}:${uploadResult.activeNode.bucket}:${fileKey}`;
      publicUrl = uploadResult.publicUrl;
    }
  }

  if (!publicUrl && blobAvailable) {
    try {
      const blob = await put(fileKey, Buffer.from(params.bytes), {
        access: "public",
        addRandomSuffix: false,
        contentType: decision.contentType,
      });
      if (blob?.url) {
        storedKey = `blob:${blob.pathname}`;
        publicUrl = blob.url;
      }
    } catch (error) {
      console.warn(
        "[Storage] Échec upload repli Vercel Blob:",
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  if (!publicUrl) {
    return {
      ok: false,
      payload: {
        code: "service_unavailable",
        message:
          "Le stockage de fichiers est momentanément indisponible. Réessayez dans un instant.",
        status: 503,
      },
    };
  }

  try {
    const inserted = await sql.begin(async (txRaw) => {
      const tx = txRaw as unknown as typeof sql;
      const rows = await tx<CloudFileInfo[]>`
        INSERT INTO cloud_files (user_id, filename, original_name, r2_key, url, size_bytes, mime_type)
        VALUES (${canonicalUserId}::text, ${cleanFilename}, ${safeOriginal}, ${storedKey}, ${publicUrl}, ${fileSize}, ${decision.contentType})
        RETURNING id::text, filename, original_name, url, size_bytes::int, mime_type, uploaded_at::text
      `;
      await tx`
        INSERT INTO cloud_storage_usage (user_id, bytes_used, files_count, updated_at)
        VALUES (${canonicalUserId}::text, ${fileSize}, 1, NOW())
        ON CONFLICT (user_id)
        DO UPDATE SET
          bytes_used = cloud_storage_usage.bytes_used + ${fileSize},
          files_count = cloud_storage_usage.files_count + 1,
          updated_at = NOW()
      `;
      return rows;
    });

    const fileRow = inserted[0];
    if (!fileRow) {
      throw new Error("Insertion cloud_files sans ligne retournée");
    }

    const updatedStorage = await getUserCloudStorage(
      canonicalUserId,
      effectiveTier
    );

    return {
      data: {
        file: fileRow,
        percent_used: updatedStorage.percent_used,
        storage: updatedStorage,
        success: true,
      },
      ok: true,
      status: 200,
    };
  } catch (error) {
    // Nettoie l'objet déjà déposé pour ne pas laisser d'orphelin non comptabilisé.
    await deleteRemoteCloudObject({ r2Key: storedKey, url: publicUrl }).catch(
      () => undefined
    );
    console.error("[Storage] Erreur persistance cloud_files:", error);
    return {
      ok: false,
      payload: {
        code: "database_error",
        message: "Erreur lors de l'enregistrement du fichier.",
        status: 500,
      },
    };
  }
}

/**
 * Supprime un fichier Cloud (objet distant d'abord, puis Neon et usage).
 */
export async function deleteUserCloudFile(
  fileId: string,
  userId: string
): Promise<{
  success: boolean;
  error?: string;
  notFound?: boolean;
  retryable?: boolean;
}> {
  await dbReady().catch(() => null);
  const sql = getRawClient();
  if (!sql) {
    return { error: "Base de données non disponible", success: false };
  }

  try {
    const existing = await sql<
      {
        id: string;
        r2_key: string | null;
        size_bytes: number;
        url: string | null;
        user_id: string;
      }[]
    >`
      SELECT id::text, r2_key, url, size_bytes, user_id
      FROM cloud_files
      WHERE (id::text = ${fileId}::text OR filename = ${fileId})
        AND (
          user_id = ${userId}::text
          OR user_id IN (SELECT id::text FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
          OR user_id IN (SELECT email FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
          OR user_id IN (SELECT username FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
        )
      LIMIT 1
    `;

    if (existing.length === 0) {
      return { error: "Fichier introuvable.", notFound: true, success: false };
    }

    const fileSize = Number(existing[0].size_bytes || 0);
    const fileOwner = existing[0].user_id;

    const remote = await deleteRemoteCloudObject({
      r2Key: existing[0].r2_key,
      url: existing[0].url,
    });
    if (!remote.ok) {
      console.error(
        `[Storage] Suppression distante impossible pour ${fileId}: ${remote.error}`
      );
      return {
        error:
          "La suppression du fichier distant a échoué. Le fichier est conservé et peut être supprimé à nouveau.",
        retryable: true,
        success: false,
      };
    }

    await sql.begin(async (txRaw) => {
      const tx = txRaw as unknown as typeof sql;
      await tx`
        WITH removed AS (
          DELETE FROM cloud_files
          WHERE id::text = ${existing[0].id}::text
          RETURNING size_bytes
        )
        UPDATE cloud_storage_usage
        SET bytes_used = GREATEST(0, bytes_used - COALESCE((SELECT size_bytes FROM removed), ${fileSize}, 0)),
            files_count = GREATEST(0, files_count - 1),
            updated_at = NOW()
        WHERE EXISTS (SELECT 1 FROM removed)
          AND user_id = (
            SELECT user_id FROM cloud_storage_usage
            WHERE (
              user_id = ${userId}::text
              OR user_id IN (SELECT id::text FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
              OR user_id IN (SELECT email FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
              OR user_id IN (SELECT username FROM users WHERE id::text = ${userId}::text OR email = ${userId}::text OR username = ${userId}::text)
            )
              OR user_id = ${fileOwner}::text
            ORDER BY (user_id = ${fileOwner}::text) DESC, bytes_used DESC
            LIMIT 1
          )
      `;
    });

    return { success: true };
  } catch (error) {
    console.error("[Storage] Erreur suppression cloud_files:", error);
    return { error: "Erreur serveur lors de la suppression.", success: false };
  }
}
