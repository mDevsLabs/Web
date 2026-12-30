import "server-only";

import { randomUUID } from "node:crypto";
import { put } from "@vercel/blob";
import type { ApiErrorPayload } from "@/lib/api/error-schema";
import {
  legacyIdentityMatchEnabled,
  resolveReadIdentityVariants,
} from "@/lib/auth/identity-scope";
import { getTierStorageBytes } from "@/lib/plans/tier-limits";
import { decideCloudUpload } from "@/lib/storage/cloud-upload-policy";
import { deleteStorageObject } from "@/lib/storage/private-files";
import {
  getStorageNodes,
  selectStorageNode,
  uploadWithFallback,
} from "@/lib/vibe/server/api/backend/storage";
import * as connection from "./connection";
import { dbReady, getRawClient } from "./connection";

async function resolveStorageReadSql() {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (hasDbUrl && typeof connection.getHttpSql === "function") {
    return connection.getHttpSql() as unknown as NonNullable<
      ReturnType<typeof getRawClient>
    >;
  }
  await dbReady().catch(() => null);
  return getRawClient();
}

const DEFAULT_CLOUD_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;

function hasVercelBlobToken(): boolean {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim()
  );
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
  const sql = await resolveStorageReadSql();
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
        LIMIT 1
      `.catch(() => []),
      sql<{ bytes_used: number | string; files_count: number | string }[]>`
        SELECT COALESCE(SUM(bytes_used::numeric), 0) AS bytes_used,
               COALESCE(SUM(files_count::numeric), 0) AS files_count
        FROM cloud_storage_usage
        WHERE user_id = ${userId}::text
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
  const sql = await resolveStorageReadSql();
  if (!sql) return [];

  try {
    const rows = await sql<CloudFileInfo[]>`
      SELECT id::text, filename, original_name, url, size_bytes::int, mime_type, uploaded_at::text
      FROM cloud_files
      WHERE user_id = ${userId}::text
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
 * Recherche des fichiers Cloud directement en PostgreSQL (ILIKE + index pg_trgm
 * + pagination LIMIT/OFFSET + total via fenêtre), au lieu de transférer 200
 * lignes et de filtrer en mémoire Node.js.
 */
export async function searchUserCloudFiles(params: {
  limit: number;
  offset?: number;
  terms: readonly string[];
  userId: string;
}): Promise<{ files: CloudFileInfo[]; total: number }> {
  if (!params.userId) {
    return { files: [], total: 0 };
  }
  const patterns = params.terms
    .map((term) => term.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((term) => `%${term.replace(/[%_\\]/g, "\\$&")}%`);
  const safeLimit = Math.min(100, Math.max(1, params.limit));
  const safeOffset = Math.max(0, params.offset ?? 0);

  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  const whereClauses: string[] = ["user_id = $1::text"];
  const queryParams: Array<string | number> = [params.userId];
  for (const pat of patterns) {
    queryParams.push(pat);
    const idx = queryParams.length;
    whereClauses.push(
      `(original_name ILIKE $${idx} ESCAPE '\\' OR COALESCE(mime_type, '') ILIKE $${idx} ESCAPE '\\')`
    );
  }
  queryParams.push(safeLimit, safeOffset);
  const limitIdx = queryParams.length - 1;
  const offsetIdx = queryParams.length;

  const query = `
    SELECT id::text, filename, original_name, url, size_bytes::int, mime_type, uploaded_at::text,
           count(*) OVER ()::int AS total_count
    FROM cloud_files
    WHERE ${whereClauses.join(" AND ")}
    ORDER BY uploaded_at DESC
    LIMIT $${limitIdx}
    OFFSET $${offsetIdx}
  `;

  try {
    let rows: Array<CloudFileInfo & { total_count?: number | string }> = [];
    if (hasDbUrl && typeof connection.getHttpSql === "function") {
      rows = (await connection
        .getHttpSql()
        .query(query, queryParams)) as typeof rows;
    } else {
      await dbReady().catch(() => null);
      const raw = getRawClient();
      if (!raw) {
        return { files: [], total: 0 };
      }
      rows = (await raw.unsafe(query, queryParams)) as typeof rows;
    }
    const total = Number(rows[0]?.total_count ?? 0);
    return {
      files: rows.map(({ total_count: _ignored, ...file }) => file),
      total,
    };
  } catch (error) {
    console.error("[Storage] Erreur recherche SQL cloud_files:", error);
    return { files: [], total: 0 };
  }
}

export type CloudFileObject = {
  filename: string;
  mime_type: string | null;
  original_name: string | null;
  r2_key: string | null;
  url: string | null;
};

/**
 * Résout un fichier de la Bibliothèque pour un usage strictement SERVEUR
 * (outils Agent, extraction de documents). La clé canonique permet de lire
 * l'objet privé sans jamais exposer d'URL : ces octets ne sortent d'ici que
 * sous forme de texte extrait.
 */
export async function getUserCloudFileObject(
  userId: string,
  fileId: string
): Promise<CloudFileObject | null> {
  const sql = await resolveStorageReadSql();
  if (!sql) return null;

  try {
    // Périmètre d'identité résolu par la FRONTIÈRE unique : `users.id` seul,
    // sauf si l'exploitant a explicitement activé la tolérance héritée. La
    // sous-requête polymorphe transformait un pseudonyme en identité.
    const variants = await resolveReadIdentityVariants({ userId });
    if (variants.length === 0) {
      return null;
    }
    const rows = await sql<CloudFileObject[]>`
      SELECT filename, original_name, r2_key, url, mime_type
      FROM cloud_files
      WHERE (id::text = ${fileId}::text OR filename = ${fileId})
        AND user_id = ANY(${variants})
      LIMIT 1
    `;
    return rows[0] ?? null;
  } catch (error) {
    console.error("[Storage] Erreur résolution cloud_files:", error);
    return null;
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
        AND user_id = ${userId}::text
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
        message: "Service momentanément indisponible.",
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
        message: "L'envoi de fichiers est momentanément indisponible.",
        status: 503,
      },
    };
  }

  // Résolution de l'identifiant canonique et du forfait réel en base.
  // L'ID exact gagne toujours ; les correspondances e-mail/pseudo ne sont
  // tentées que sous `CHAT_OWNER_LEGACY_MATCH=true` (S-04).
  let canonicalUserId = params.userId;
  let effectiveTier = params.userTier || "Free";
  try {
    const legacy = legacyIdentityMatchEnabled();
    const userRows = legacy
      ? await sql<{ id: string; tier: string | null }[]>`
          SELECT id::text AS id, tier FROM users
          WHERE id::text = ${params.userId}::text
             OR (email IS NOT NULL AND LOWER(email) = LOWER(${params.userId}))
             OR (username IS NOT NULL AND LOWER(username) = LOWER(${params.userId}))
          ORDER BY (id::text = ${params.userId}::text) DESC, id
          LIMIT 1
        `
      : await sql<{ id: string; tier: string | null }[]>`
          SELECT id::text AS id, tier FROM users
          WHERE id::text = ${params.userId}::text
          ORDER BY id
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

  // Réservation ATOMIQUE du quota AVANT l'upload distant. Lire l'usage puis
  // l'incrémenter après l'écriture laissait deux uploads concurrents franchir
  // chacun le même contrôle initial. La condition de borne vit désormais dans
  // l'UPDATE lui-même : une seule des deux réservations peut passer.
  const quotaLimit =
    currentStorage.bytes_limit > 0
      ? currentStorage.bytes_limit
      : Number.MAX_SAFE_INTEGER;

  const releaseReservation = async (): Promise<void> => {
    try {
      await sql`
        UPDATE cloud_storage_usage
        SET bytes_used = GREATEST(0, bytes_used - ${fileSize}::numeric),
            files_count = GREATEST(0, files_count - 1),
            updated_at = NOW()
        WHERE user_id = ${canonicalUserId}::text
      `;
    } catch (releaseError) {
      console.error(
        "[Storage] Erreur libération réservation quota:",
        releaseError
      );
    }
  };

  try {
    const reserved = await sql<{ bytes_used: number | string }[]>`
      INSERT INTO cloud_storage_usage (user_id, bytes_used, files_count, updated_at)
      SELECT ${canonicalUserId}::text, ${fileSize}::numeric, 1, NOW()
      WHERE ${fileSize}::numeric <= ${quotaLimit}::numeric
      ON CONFLICT (user_id)
      DO UPDATE SET
        bytes_used = cloud_storage_usage.bytes_used + ${fileSize}::numeric,
        files_count = cloud_storage_usage.files_count + 1,
        updated_at = NOW()
      WHERE cloud_storage_usage.bytes_used + ${fileSize}::numeric <= ${quotaLimit}::numeric
      RETURNING bytes_used
    `;
    if (reserved.length === 0) {
      return {
        ok: false,
        payload: {
          code: "quota_exceeded",
          details: {
            bytes_limit: currentStorage.bytes_limit,
            bytes_used: currentStorage.bytes_used,
          },
          message: "Le quota de la Bibliothèque est atteint.",
          status: 413,
        },
      };
    }
  } catch (reservationError) {
    console.error("[Storage] Erreur réservation quota:", reservationError);
    return {
      ok: false,
      payload: {
        code: "database_error",
        message: "Erreur lors de la réservation du quota de stockage.",
        status: 500,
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
  let objectUrl = "";

  // Aucune ACL publique : ces objets sont des documents privés. L'absence de
  // `acl` laisse l'ACL par défaut du bucket (privée) ; la lecture passe par la
  // route proxy qui vérifie la propriété.
  if (s3Nodes.length > 0) {
    const primaryNode = selectStorageNode(`${canonicalUserId}-${uniqueId}`);
    const uploadResult = await uploadWithFallback(
      primaryNode,
      fileKey,
      params.bytes,
      {
        contentDisposition: decision.disposition,
        contentType: decision.contentType,
      }
    );
    if (uploadResult.success) {
      storedKey = `node-${uploadResult.activeNode.id}:${uploadResult.activeNode.bucket}:${fileKey}`;
      objectUrl = uploadResult.publicUrl;
    }
  }

  if (!objectUrl && blobAvailable) {
    try {
      const blob = await put(fileKey, Buffer.from(params.bytes), {
        access: "private",
        addRandomSuffix: false,
        contentType: decision.contentType,
      });
      if (blob?.url) {
        storedKey = `blob:${blob.pathname}`;
        objectUrl = blob.url;
      }
    } catch (error) {
      console.warn(
        "[Storage] Échec upload repli Vercel Blob:",
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  if (!objectUrl) {
    await releaseReservation();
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
    // Les octets ont DÉJÀ été réservés dans `cloud_storage_usage` : la
    // transaction ne fait que persister la métadonnée du fichier, sans
    // réincrémenter le quota (ce serait compter deux fois).
    const inserted = await sql<CloudFileInfo[]>`
      INSERT INTO cloud_files (user_id, filename, original_name, r2_key, url, size_bytes, mime_type)
      VALUES (${canonicalUserId}::text, ${cleanFilename}, ${safeOriginal}, ${storedKey}, ${objectUrl}, ${fileSize}, ${decision.contentType})
      RETURNING id::text, filename, original_name, url, size_bytes::int, mime_type, uploaded_at::text
    `;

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
    // Nettoie l'objet déjà déposé et LIBÈRE la réservation : sans cela un échec
    // de persistance consommerait définitivement le quota pour un fichier
    // invisible de l'utilisateur.
    await deleteStorageObject({ r2Key: storedKey, url: objectUrl }).catch(
      () => undefined
    );
    await releaseReservation();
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

export type StorageQuotaReservationResult =
  | {
      ok: true;
      bytesLimit: number;
      /** Libère les octets réservés (échec d'upload ou annulation). */
      release: () => Promise<void>;
      /** Persiste la métadonnée du fichier sans réincrémenter le quota. */
      commit: (file: {
        filename: string;
        mimeType: string;
        originalName: string;
        r2Key: string;
        sizeBytes: number;
        url: string;
      }) => Promise<boolean>;
    }
  | {
      ok: false;
      payload: { code: string; message: string; status: number };
    };

/**
 * Réservation atomique pour un upload qui n'utilise PAS `uploadUserCloudFile`
 * (pièces jointes Vercel Blob). La borne vit dans l'`UPDATE`, pas dans un
 * `SELECT` préalable : deux uploads concurrents ne peuvent pas la franchir.
 */
export async function reserveCloudUploadQuota(params: {
  bytes: number;
  userId: string;
  userTier?: string;
}): Promise<StorageQuotaReservationResult> {
  const storage = await getUserCloudStorage(params.userId, params.userTier);
  const limit =
    storage.bytes_limit > 0 ? storage.bytes_limit : Number.MAX_SAFE_INTEGER;
  const bytes = Math.max(0, Math.trunc(params.bytes));

  await dbReady().catch(() => null);
  const sql = getRawClient();
  if (!sql) {
    return {
      ok: false,
      payload: {
        code: "service_unavailable",
        message: "Le quota de stockage n'est pas disponible.",
        status: 503,
      },
    };
  }

  let settled = false;
  const release = async (): Promise<void> => {
    // BUG-53c : libération idempotente — un double release ne doit jamais
    // décrémenter le quota d'autres fichiers.
    if (settled) {
      return;
    }
    settled = true;
    try {
      await sql`
        UPDATE cloud_storage_usage
        SET bytes_used = GREATEST(0, bytes_used - ${bytes}::numeric),
            files_count = GREATEST(0, files_count - 1),
            updated_at = NOW()
        WHERE user_id = ${params.userId}::text
      `;
    } catch (error) {
      settled = false;
      console.error("[Storage] Erreur libération réservation quota:", error);
    }
  };

  try {
    const reserved = await sql<{ bytes_used: number | string }[]>`
      INSERT INTO cloud_storage_usage (user_id, bytes_used, files_count, updated_at)
      SELECT ${params.userId}::text, ${bytes}::numeric, 1, NOW()
      WHERE ${bytes}::numeric <= ${limit}::numeric
      ON CONFLICT (user_id)
      DO UPDATE SET
        bytes_used = cloud_storage_usage.bytes_used + ${bytes}::numeric,
        files_count = cloud_storage_usage.files_count + 1,
        updated_at = NOW()
      WHERE cloud_storage_usage.bytes_used + ${bytes}::numeric <= ${limit}::numeric
      RETURNING bytes_used
    `;
    if (reserved.length === 0) {
      return {
        ok: false,
        payload: {
          code: "quota_exceeded",
          message: "Le quota de la Bibliothèque est atteint.",
          status: 413,
        },
      };
    }
  } catch (error) {
    console.error("[Storage] Erreur réservation quota:", error);
    return {
      ok: false,
      payload: {
        code: "database_error",
        message: "Erreur lors de la réservation du quota de stockage.",
        status: 500,
      },
    };
  }

  return {
    ok: true,
    bytesLimit: limit,
    release,
    commit: async (file) => {
      if (settled) {
        return false;
      }
      // BUG-53c : interdire la validation d'une taille différente de celle réservée.
      const actualSize = Math.trunc(file.sizeBytes);
      if (!Number.isFinite(file.sizeBytes) || actualSize !== bytes) {
        console.error(
          `[Storage] Taille de commit incohérente (réservé=${bytes}, reçu=${file.sizeBytes}).`
        );
        return false;
      }
      try {
        await sql`
          INSERT INTO cloud_files (
            user_id, filename, original_name, r2_key, url, size_bytes, mime_type
          )
          VALUES (
            ${params.userId}::text, ${file.filename}, ${file.originalName},
            ${file.r2Key}, ${file.url}, ${actualSize}, ${file.mimeType}
          )
        `;
        settled = true;
        return true;
      } catch (error) {
        console.error("[Storage] Erreur enregistrement pièce jointe:", error);
        return false;
      }
    },
  };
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
    return { error: "Service momentanément indisponible", success: false };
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
        AND user_id = ${userId}::text
      LIMIT 1
    `;

    if (existing.length === 0) {
      return { error: "Fichier introuvable.", notFound: true, success: false };
    }

    const fileOwner = existing[0].user_id;

    const remote = await deleteStorageObject({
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

    // Transaction idempotente : verrou par propriétaire, suppression atomique
    // de `cloud_files` puis recalcul + upsert complet de `cloud_storage_usage`
    // depuis les lignes restantes de `cloud_files` afin de réparer même une
    // ligne d'usage absente ou désynchronisée.
    let reconciled = false;
    try {
      await sql.begin(async (txRaw) => {
        const tx = txRaw as unknown as typeof sql;
        await tx`SELECT pg_advisory_xact_lock(hashtext(${`storage:${fileOwner}`})::bigint)`;

        await tx<{ id: string; size_bytes: number; user_id: string }[]>`
          DELETE FROM cloud_files
          WHERE id::text = ${existing[0].id}::text
            AND user_id = ${fileOwner}::text
          RETURNING id::text, user_id, size_bytes
        `;

        const upserted = await tx<
          { bytes_used: string; files_count: number }[]
        >`
          WITH stats AS (
            SELECT
              COALESCE(SUM(size_bytes), 0)::numeric AS total_bytes,
              COUNT(*)::int AS total_files
            FROM cloud_files
            WHERE user_id = ${fileOwner}::text
          )
          INSERT INTO cloud_storage_usage (user_id, bytes_used, files_count, updated_at)
          SELECT ${fileOwner}::text, stats.total_bytes, stats.total_files, NOW()
          FROM stats
          ON CONFLICT (user_id)
          DO UPDATE SET
            bytes_used = EXCLUDED.bytes_used,
            files_count = EXCLUDED.files_count,
            updated_at = NOW()
          RETURNING bytes_used, files_count
        `;

        if (upserted.length === 0) {
          throw new Error("Échec de réconciliation de cloud_storage_usage.");
        }
        reconciled = true;
      });
    } catch (txError) {
      console.error(
        `[Storage] Réconciliation SQL échouée après suppression distante (fileId=${existing[0].id}, owner=${fileOwner}):`,
        txError
      );
      return {
        error:
          "Le fichier distant a été supprimé mais la mise à jour du quota a échoué. Réessayez pour finaliser la synchronisation.",
        retryable: true,
        success: false,
      };
    }

    if (!reconciled) {
      return {
        error: "La synchronisation du quota de stockage n'a pas abouti.",
        retryable: true,
        success: false,
      };
    }

    return { success: true };
  } catch (error) {
    console.error("[Storage] Erreur suppression cloud_files:", error);
    return {
      error: "La suppression a échoué. Réessayez.",
      success: false,
    };
  }
}
