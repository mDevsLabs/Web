import type { Hono } from "hono";
import { buildPrivateFileDownloadUrl } from "@/lib/storage/private-urls";
import {
  extractToken,
  getDb,
  getTierMediaUploadLimitBytes,
  getTierStorageLimitBytes,
  verifyToken,
} from "../config";
import { decidePublicUpload, extensionForMimeType } from "../upload-policy";
import {
  buildS3Client,
  formatQuotaBytes,
  MULTIPART_OVERHEAD_BYTES,
  parseBoundedMultipart,
  readRequestBodyWithCap,
  selectStorageNode,
  uploadWithFallback,
} from "./helpers";

/**
 * Routes d'upload direct multipart (`upload-avatar` et `upload-file`) pour
 * le backend Vibe. Isolées de `routes.ts` pour garder chaque module lisible.
 */
export function registerUploadFileRoutes(app: Hono) {
  // POST /upload-avatar & /v1/upload-avatar
  const handleUploadAvatar = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const payload = await verifyToken(token);
      const userId = payload.sub as string;

      // Borne connue AVANT la lecture : le flux est arrêté dès qu'il est
      // dépassé, y compris en chunked, avant toute matérialisation du multipart.
      const MAX_AVATAR_SIZE = 10 * 1024 * 1024;
      const rawBytes = await readRequestBodyWithCap(
        c.req.raw,
        MAX_AVATAR_SIZE + MULTIPART_OVERHEAD_BYTES
      );
      if (!rawBytes) {
        return c.json({ error: "Image trop volumineuse (max 10 MB)." }, 413);
      }
      const parsedBody = await parseBoundedMultipart(c.req.raw, rawBytes);
      const file = parsedBody?.get("avatar") || parsedBody?.get("file");

      if (!(file instanceof File) || file.size === 0) {
        return c.json({ error: "Fichier invalide ou non fourni." }, 400);
      }

      if (file.size > MAX_AVATAR_SIZE) {
        return c.json({ error: "Image trop volumineuse (max 10 MB)." }, 413);
      }
      const arrayBuffer = await file.arrayBuffer();
      // Le type déclaré ne suffit pas : signature binaire vérifiée. Un avatar
      // ne peut être qu'une image raster, jamais un SVG ou du HTML déguisé.
      const decision = decidePublicUpload({
        bytes: new Uint8Array(arrayBuffer),
        declaredType: file.type,
        mode: "image",
      });
      if (!decision.ok) {
        return c.json(
          {
            error:
              "Format d'image non pris en charge (JPEG, PNG, WebP ou GIF requis).",
          },
          400
        );
      }

      const primaryNode = selectStorageNode(`avatar-${userId}`);
      // Extension dérivée du type VALIDÉ, jamais du nom fourni : un avatar
      // nommé `.html` ne doit pas produire une URL `.html`.
      const ext = extensionForMimeType(decision.contentType);
      const filename = `avatars/${userId}-${Date.now()}.${ext}`;

      const uploadResult = await uploadWithFallback(
        primaryNode,
        filename,
        arrayBuffer,
        {
          acl: "public-read",
          contentDisposition: decision.disposition,
          contentType: decision.contentType,
        }
      );

      if (!uploadResult.success) {
        console.error(
          "Erreur Z1 Storage S3 (avatar, fallback épuisé):",
          uploadResult.error
        );
        return c.json(
          {
            error:
              "L'upload a échoué sur tous les buckets de stockage. Réessayez plus tard.",
          },
          503
        );
      }

      const publicUrl = uploadResult.publicUrl;

      const sql = getDb();
      await sql`UPDATE users SET avatar_url = ${publicUrl} WHERE id = ${Number(userId)}`;
      try {
        await sql`
          INSERT INTO profiles (user_id, avatar_url)
          VALUES (${Number(userId)}, ${publicUrl})
          ON CONFLICT (user_id)
          DO UPDATE SET avatar_url = ${publicUrl}, updated_at = NOW()
        `;
      } catch {}

      c.header("X-Content-Type-Options", "nosniff");
      return c.json({ avatarUrl: publicUrl, success: true });
    } catch (err: any) {
      console.error("Erreur de téléversement de l'avatar :", err);
      return c.json({ error: "L'envoi a échoué. Réessayez." }, 500);
    }
  };

  app.post("/upload-avatar", handleUploadAvatar);
  app.post("/v1/upload-avatar", handleUploadAvatar);
  app.post("/upload-avatar/", handleUploadAvatar);
  app.post("/v1/upload-avatar/", handleUploadAvatar);

  // POST /upload-file & /v1/upload-file (sécurisé: auth + taille bornée par
  // forfait + allowlist de types)
  const handleUploadFile = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }
      let payload: { sub?: string; tier?: string } | null = null;
      try {
        payload = await verifyToken(token);
      } catch {
        return c.json({ error: "Token invalide." }, 401);
      }

      // Le plafond dépend du forfait ACTUEL du compte, relu en base.
      const userId = payload?.sub ? String(payload.sub) : "";
      let tier = "Free";
      try {
        const uploadSql = getDb();
        const userRows = await uploadSql`
          SELECT tier, is_blocked FROM users
          WHERE id::text = ${userId}::text
          LIMIT 1
        `;
        if (userRows.length === 0) {
          return c.json({ error: "Compte introuvable." }, 401);
        }
        if (userRows[0].is_blocked === true) {
          return c.json({ blocked: true, error: "Compte bloqué." }, 403);
        }
        tier = userRows[0].tier || "Free";
      } catch (error) {
        console.error("[upload] Forfait du compte indisponible:", error);
        return c.json({ error: "Service temporairement indisponible." }, 503);
      }
      const maxFileBytes = getTierMediaUploadLimitBytes(tier);

      // Refus AVANT tout buffering : `Content-Length` d'abord, puis lecture
      // bornée du flux. Rien ne s'accumule au-delà de la limite.
      const rawBytes = await readRequestBodyWithCap(
        c.req.raw,
        maxFileBytes + MULTIPART_OVERHEAD_BYTES
      );
      if (!rawBytes) {
        return c.json(
          {
            error: `Fichier trop volumineux (max ${formatQuotaBytes(
              maxFileBytes
            )} avec votre forfait).`,
          },
          413
        );
      }
      const form = await parseBoundedMultipart(c.req.raw, rawBytes);
      const file = form?.get("file");
      if (!(file instanceof File)) {
        return c.json({ error: "Fichier invalide ou non fourni." }, 400);
      }
      if (file.size > maxFileBytes) {
        return c.json(
          {
            error: `Fichier trop volumineux (max ${formatQuotaBytes(
              maxFileBytes
            )} avec votre forfait).`,
          },
          413
        );
      }
      if (file.size === 0) {
        return c.json({ error: "Fichier vide." }, 400);
      }

      const quotaSql = getDb();
      const bytesLimit = getTierStorageLimitBytes(tier);

      // Type décidé par signature binaire sur les octets du fichier.
      const fileBytes = new Uint8Array(await file.arrayBuffer());
      const decision = decidePublicUpload({
        bytes: fileBytes,
        declaredType: file.type,
        mode: "any",
      });
      if (!decision.ok) {
        return c.json({ error: decision.error }, 400);
      }

      const quotaLimit =
        bytesLimit > 0 ? bytesLimit : Number.MAX_SAFE_INTEGER;
      const releaseReservation = async (): Promise<void> => {
        try {
          await quotaSql`
            UPDATE cloud_storage_usage
            SET bytes_used = GREATEST(0, bytes_used - ${file.size}::numeric),
                files_count = GREATEST(0, files_count - 1),
                updated_at = NOW()
            WHERE user_id = ${userId}::text
          `;
        } catch (releaseError) {
          console.error("[upload] Libération quota impossible:", releaseError);
        }
      };
      try {
        const reserved = await quotaSql`
          INSERT INTO cloud_storage_usage (user_id, bytes_used, files_count, updated_at)
          SELECT ${userId}::text, ${file.size}::numeric, 1, NOW()
          WHERE ${file.size}::numeric <= ${quotaLimit}::numeric
          ON CONFLICT (user_id)
          DO UPDATE SET
            bytes_used = cloud_storage_usage.bytes_used + ${file.size}::numeric,
            files_count = cloud_storage_usage.files_count + 1,
            updated_at = NOW()
          WHERE cloud_storage_usage.bytes_used + ${file.size}::numeric <= ${quotaLimit}::numeric
          RETURNING bytes_used
        `;
        if (reserved.length === 0) {
          return c.json(
            {
              bytes_limit: bytesLimit,
              error: `Quota de stockage dépassé (${formatQuotaBytes(bytesLimit)} avec votre forfait).`,
              over_limit: true,
            },
            413
          );
        }
      } catch (quotaError) {
        console.error("[upload] Réservation quota impossible:", quotaError);
        return c.json({ error: "Quota de stockage indisponible." }, 503);
      }

      const uniqueId = crypto.randomUUID();
      const extension = extensionForMimeType(decision.contentType);
      const filename = `uploads/${userId}/${uniqueId}.${extension}`;

      const primaryNode = selectStorageNode(`${userId}-${uniqueId}`);

      const uploadResult = await uploadWithFallback(
        primaryNode,
        filename,
        fileBytes,
        {
          contentDisposition: decision.disposition,
          contentType: decision.contentType,
        }
      );

      if (!uploadResult.success) {
        await releaseReservation();
        console.error(
          "Erreur Z1 Storage S3 (file, fallback épuisé):",
          uploadResult.error
        );
        return c.json(
          {
            error:
              "L'upload a échoué sur tous les buckets de stockage. Réessayez plus tard.",
          },
          503
        );
      }

      const publicUrl = uploadResult.publicUrl;
      const activeNode = uploadResult.activeNode;
      const storedKey = `node-${activeNode.id}:${activeNode.bucket}:${filename}`;
      const originalName = file.name
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 200);

      let insertedFileId: string | null = null;
      try {
        const inserted = await quotaSql`
          INSERT INTO cloud_files (user_id, filename, original_name, r2_key, url, size_bytes, mime_type)
          VALUES (${userId}::text, ${`${uniqueId}.${extension}`}, ${originalName}, ${storedKey}, ${publicUrl}, ${file.size}, ${decision.contentType})
          RETURNING id
        `;
        insertedFileId = inserted[0]?.id ? String(inserted[0].id) : null;
      } catch (error) {
        try {
          const s3Client = await buildS3Client(activeNode);
          await s3Client.fetch(
            `${activeNode.endpoint}/${activeNode.bucket}/${filename}`,
            { method: "DELETE" }
          );
        } catch (deleteError) {
          console.error(
            "[upload] Suppression objet orphelin impossible:",
            deleteError
          );
        }
        await releaseReservation();
        console.error("[upload] Enregistrement du fichier impossible:", error);
        return c.json({ error: "Enregistrement du fichier impossible." }, 503);
      }

      c.header("X-Content-Type-Options", "nosniff");
      return c.json({
        contentType: decision.contentType,
        pathname: filename,
        url: insertedFileId ? buildPrivateFileDownloadUrl(insertedFileId) : null,
      });
    } catch (err: any) {
      console.error("Erreur de téléversement de fichier S3 :", err);
      return c.json({ error: "L'envoi a échoué. Réessayez." }, 500);
    }
  };

  app.post("/upload-file", handleUploadFile);
  app.post("/v1/upload-file", handleUploadFile);
  app.post("/upload-file/", handleUploadFile);
  app.post("/v1/upload-file/", handleUploadFile);
}
