import type { Hono } from "hono";
import { buildPrivateFileDownloadUrl } from "@/lib/storage/private-urls";
import {
  extractToken,
  getDb,
  getTierStorageLimitBytes,
  verifyToken,
} from "../config";
import { decidePublicUpload, extensionForMimeType } from "../upload-policy";
import {
  buildS3Client,
  findStorageNodeForRecord,
  formatQuotaBytes,
  getFallbackNodes,
  hashApiKeyForLookup,
  MULTIPART_OVERHEAD_BYTES,
  parseBoundedMultipart,
  readRequestBodyWithCap,
  selectStorageNode,
  uploadWithFallback,
} from "./helpers";
import { registerPresignUploadRoutes } from "./presign-routes";
import { registerUploadFileRoutes } from "./upload-file-route";

export function registerStorageRoutes(app: Hono) {
  registerUploadFileRoutes(app);
  registerPresignUploadRoutes(app);

  // ─────────────────────────────────────────────
  // GET /cloud/storage — Consommation actuelle de stockage
  // ─────────────────────────────────────────────
  const handleGetStorage = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      let userId = c.get("userId");
      let userPlan = c.get("userPlan") || "Free";

      if (token) {
        try {
          const payload = await verifyToken(token);
          userId = (payload.sub as string) || userId;
          userPlan = (payload.tier as string) || userPlan;
        } catch {}
      }

      const sql = getDb();

      // Résolution du user_id réel via mprojects_api_keys si clé API transmise
      if (token) {
        try {
          const apiKeyHash = await hashApiKeyForLookup(token);
          const keyRows = await sql`
            SELECT u.id::text AS canonical_id, u.tier
            FROM mprojects_api_keys k
            JOIN users u ON k.user_id = u.id::text
            WHERE k.api_key = ${apiKeyHash}::text
            LIMIT 1
          `;
          if (keyRows.length > 0 && keyRows[0].canonical_id) {
            userId = keyRows[0].canonical_id;
            userPlan = keyRows[0].tier || userPlan;
          }
        } catch {}
      }

      if (!userId) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const [userRes, usageRes] = await Promise.all([
        sql`SELECT tier FROM users WHERE id::text = ${userId}::text LIMIT 1`,
        sql`
          SELECT COALESCE(SUM(bytes_used::numeric), 0) as bytes_used, COALESCE(SUM(files_count::numeric), 0) as files_count
          FROM cloud_storage_usage
          WHERE user_id = ${userId}::text
          LIMIT 1
        `.catch(() => []),
      ]);

      const rawTier2 = userRes[0]?.tier || userPlan || "Free";
      const tier = String(rawTier2).trim();
      const bytesUsed = Number(usageRes[0]?.bytes_used || 0);
      const filesCount = Number(usageRes[0]?.files_count || 0);
      const bytesLimit = getTierStorageLimitBytes(tier);
      const percentUsed =
        bytesLimit > 0 ? Math.min(100, (bytesUsed / bytesLimit) * 100) : 0;

      return c.json({
        bytes_limit: bytesLimit,
        bytes_used: bytesUsed,
        files_count: filesCount,
        over_limit: bytesUsed >= bytesLimit,
        percent_used: Math.round(percentUsed * 100) / 100,
        tier,
      });
    } catch (err: any) {
      console.error("Erreur du stockage cloud :", err);
      return c.json(
        { error: "Le service est momentanément indisponible." },
        500
      );
    }
  };

  app.get("/cloud/storage", handleGetStorage);
  app.get("/v1/cloud/storage", handleGetStorage);
  app.get("/storage", handleGetStorage);
  app.get("/v1/storage", handleGetStorage);

  // ─────────────────────────────────────────────
  // GET /cloud/files — Liste des fichiers de l'utilisateur
  // ─────────────────────────────────────────────
  const handleGetFiles = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      let userId = c.get("userId");

      if (token) {
        try {
          const payload = await verifyToken(token);
          userId = (payload.sub as string) || userId;
        } catch {}
      }

      const sql = getDb();

      // Résolution du user_id réel via mprojects_api_keys si clé API transmise
      if (token) {
        try {
          const apiKeyHash = await hashApiKeyForLookup(token);
          const keyRows = await sql`
            SELECT u.id::text AS canonical_id
            FROM mprojects_api_keys k
            JOIN users u ON k.user_id = u.id::text
            WHERE k.api_key = ${apiKeyHash}::text
            LIMIT 1
          `;
          if (keyRows.length > 0 && keyRows[0].canonical_id) {
            userId = keyRows[0].canonical_id;
          }
        } catch {}
      }

      if (!userId) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const files = await sql`
        SELECT id, filename, original_name, url, size_bytes, mime_type, uploaded_at
        FROM cloud_files
        WHERE user_id = ${userId}::text
        ORDER BY uploaded_at DESC
        LIMIT 200
      `.catch(() => []);

      return c.json({ files, success: true });
    } catch (err: any) {
      console.error("Erreur des fichiers cloud :", err);
      return c.json(
        { error: "Le service est momentanément indisponible." },
        500
      );
    }
  };

  app.get("/cloud/files", handleGetFiles);
  app.get("/v1/cloud/files", handleGetFiles);
  app.get("/files", handleGetFiles);
  app.get("/v1/files", handleGetFiles);

  // POST /cloud/upload & /v1/cloud/upload — Upload d'un fichier avec fallback multi-buckets + mise à jour quota
  const handleCloudUpload = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const payload = await verifyToken(token);
      const userId = payload.sub as string;
      const sql = getDb();

      const MAX_FILE_SIZE = 10 * 1024 * 1024;
      const rawBytes = await readRequestBodyWithCap(
        c.req.raw,
        MAX_FILE_SIZE + MULTIPART_OVERHEAD_BYTES
      );
      if (!rawBytes) {
        return c.json({ error: "Fichier trop volumineux (max 10 MB)." }, 413);
      }
      const parsedBody = await parseBoundedMultipart(c.req.raw, rawBytes);
      const file = parsedBody?.get("file");
      if (!(file instanceof File)) {
        return c.json({ error: "Fichier invalide ou non fourni." }, 400);
      }

      const fileSize = file.size;
      if (fileSize === 0) {
        return c.json({ error: "Le fichier est vide." }, 400);
      }
      if (fileSize > MAX_FILE_SIZE) {
        return c.json({ error: "Fichier trop volumineux (max 10 MB)." }, 413);
      }

      const arrayBuffer = await file.arrayBuffer();
      const decision = decidePublicUpload({
        bytes: new Uint8Array(arrayBuffer),
        declaredType: file.type,
        mode: "any",
      });
      if (!decision.ok) {
        return c.json({ error: decision.error }, 400);
      }

      const userRes =
        await sql`SELECT tier FROM users WHERE id::text = ${userId}::text LIMIT 1`;
      const rawTier = userRes[0]?.tier || "Free";
      const tier = String(rawTier).trim();
      const bytesLimit = getTierStorageLimitBytes(tier);
      const quotaLimit =
        bytesLimit > 0 ? bytesLimit : Number.MAX_SAFE_INTEGER;

      const releaseReservation = async () => {
        try {
          await sql`
            UPDATE cloud_storage_usage
            SET bytes_used = GREATEST(0, bytes_used - ${fileSize}::numeric),
                files_count = GREATEST(0, files_count - 1),
                updated_at = NOW()
            WHERE user_id = ${userId}::text
          `;
        } catch (releaseError) {
          console.error(
            "[cloud/upload] Libération de la réservation impossible:",
            releaseError
          );
        }
      };

      let reservedBytesUsed = 0;
      try {
        const reserved = await sql`
          INSERT INTO cloud_storage_usage (user_id, bytes_used, files_count, updated_at)
          SELECT ${userId}::text, ${fileSize}::numeric, 1, NOW()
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
          const usageRows = await sql`
            SELECT bytes_used FROM cloud_storage_usage
            WHERE user_id = ${userId}::text LIMIT 1
          `.catch(() => []);
          const bytesUsed = Number(usageRows[0]?.bytes_used || 0);
          return c.json(
            {
              bytes_limit: bytesLimit,
              bytes_used: bytesUsed,
              error: `Quota de stockage dépassé. Vous utilisez ${formatQuotaBytes(bytesUsed)} sur ${formatQuotaBytes(
                bytesLimit
              )} (tier ${tier}).`,
              over_limit: true,
            },
            413
          );
        }
        reservedBytesUsed = Number(reserved[0]?.bytes_used || 0);
      } catch (reservationError) {
        console.error(
          "[cloud/upload] Réservation quota impossible:",
          reservationError
        );
        return c.json({ error: "Erreur lors de la réservation du quota." }, 500);
      }

      const ext = extensionForMimeType(decision.contentType);
      const uniqueId = crypto.randomUUID();
      const fileKey = `cloud/${userId}/${uniqueId}.${ext}`;
      const cleanOriginal = file.name
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 200);
      const cleanFilename = `${uniqueId}.${ext}`;

      const primaryNode = selectStorageNode(`${userId}-${uniqueId}`);

      const uploadResult = await uploadWithFallback(
        primaryNode,
        fileKey,
        arrayBuffer,
        {
          contentDisposition: decision.disposition,
          contentType: decision.contentType,
        }
      );

      if (!uploadResult.success) {
        console.error(
          "Z1 Storage Upload Error (fallback épuisé):",
          uploadResult.error
        );
        await releaseReservation();
        return c.json(
          {
            error:
              "Erreur lors de l'upload vers le stockage (tous les buckets en échec).",
          },
          500
        );
      }

      const activeNode = uploadResult.activeNode;
      const storedKey = `node-${activeNode.id}:${activeNode.bucket}:${fileKey}`;
      const publicUrl = uploadResult.publicUrl;
      const mimeType = decision.contentType;

      let inserted: any[];
      try {
        inserted = await sql`
          INSERT INTO cloud_files (user_id, filename, original_name, r2_key, url, size_bytes, mime_type)
          VALUES (${userId}::text, ${cleanFilename}, ${cleanOriginal}, ${storedKey}, ${publicUrl}, ${fileSize}, ${mimeType})
          RETURNING id, filename, original_name, url, size_bytes, mime_type, uploaded_at
        `;
      } catch (insertError) {
        console.error(
          "[cloud/upload] Enregistrement du fichier impossible:",
          insertError
        );
        await releaseReservation();
        return c.json({ error: "Fichier non enregistré. Réessayez." }, 500);
      }

      const newBytesUsed = reservedBytesUsed;
      const percentUsed =
        Math.round((newBytesUsed / bytesLimit) * 10_000) / 100;

      c.header("X-Content-Type-Options", "nosniff");
      const storedRow = inserted[0];
      return c.json({
        file: {
          ...storedRow,
          // L'URL brute n'est pas une autorisation : lien proxy vérifié.
          url: buildPrivateFileDownloadUrl(String(storedRow.id)),
        },
        percent_used: percentUsed,
        storage: {
          bytes_limit: bytesLimit,
          bytes_used: newBytesUsed,
          over_limit: newBytesUsed >= bytesLimit,
          percent_used: percentUsed,
          tier,
        },
        success: true,
      });
    } catch (err: any) {
      console.error("Erreur de téléversement cloud :", err);
      return c.json({ error: "L'envoi a échoué. Réessayez." }, 500);
    }
  };

  app.post("/cloud/upload", handleCloudUpload);
  app.post("/v1/cloud/upload", handleCloudUpload);
  app.post("/cloud/upload/", handleCloudUpload);
  app.post("/v1/cloud/upload/", handleCloudUpload);

  // DELETE /cloud/files/:id & /v1/cloud/files/:id — Suppression définitive d'un fichier
  const handleDeleteFile = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const payload = await verifyToken(token);
      const userId = payload.sub as string;
      const fileId = c.req.param("id");
      const sql = getDb();

      const fileRes = await sql`
        SELECT id, r2_key, url, size_bytes
        FROM cloud_files
        WHERE id = ${fileId}::uuid AND user_id = ${userId}::text
        LIMIT 1
      `;

      if (fileRes.length === 0) {
        return c.json({ error: "Fichier introuvable ou accès refusé." }, 404);
      }

      const { r2_key, url, size_bytes } = fileRes[0];

      const { node, rawKey } = findStorageNodeForRecord(r2_key, url);
      const candidates = [node];
      if (!r2_key?.startsWith("node-")) {
        for (const fallbackNode of getFallbackNodes(node).slice(1)) {
          candidates.push(fallbackNode);
        }
      }

      let remoteDeleted = false;
      let lastFailure = "inconnue";
      for (const candidate of candidates) {
        if (!candidate) continue;
        try {
          const s3Client = await buildS3Client(candidate);
          const deleteUrl = `${candidate.endpoint}/${candidate.bucket}/${rawKey}`;
          const delRes = await s3Client.fetch(deleteUrl, { method: "DELETE" });
          if (delRes.ok || delRes.status === 404) {
            remoteDeleted = true;
            break;
          }
          lastFailure = `HTTP ${delRes.status}`;
        } catch (s3Err: any) {
          lastFailure = s3Err?.message || "erreur réseau";
        }
      }

      if (!remoteDeleted) {
        console.error(
          `[storage] Suppression distante impossible pour ${fileId}: ${lastFailure}`
        );
        return c.json(
          {
            error:
              "La suppression du fichier distant a échoué. Le fichier est conservé et peut être supprimé à nouveau.",
            retryable: true,
            success: false,
          },
          502
        );
      }

      await sql`
        WITH removed AS (
          DELETE FROM cloud_files
          WHERE id = ${fileId}::uuid AND user_id = ${userId}::text
          RETURNING size_bytes
        )
        UPDATE cloud_storage_usage
        SET
          bytes_used  = GREATEST(0, bytes_used - COALESCE((SELECT size_bytes FROM removed), ${size_bytes}, 0)),
          files_count = GREATEST(0, files_count - 1),
          updated_at  = NOW()
        WHERE user_id = ${userId}::text
          AND EXISTS (SELECT 1 FROM removed)
      `;

      return c.json({ id: fileId, success: true });
    } catch (err: any) {
      console.error("Erreur de suppression cloud :", err);
      return c.json({ error: "La suppression a échoué. Réessayez." }, 500);
    }
  };

  app.delete("/cloud/files/:id", handleDeleteFile);
  app.delete("/v1/cloud/files/:id", handleDeleteFile);
}
