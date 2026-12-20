import type { Hono } from "hono";
import { SignJWT, jwtVerify } from "jose";
import { getRedisClient } from "@/lib/cache/redis-client";
import {
  extractToken,
  getDb,
  getJwtSecret,
  getTierMediaUploadLimitBytes,
  getTierStorageLimitBytes,
  verifyToken,
} from "../config";
import { buildPrivateFileDownloadUrl } from "@/lib/storage/private-urls";
import { decidePublicUpload, extensionForMimeType } from "../upload-policy";
import {
  buildS3Client,
  findStorageNodeForRecord,
  formatQuotaBytes,
  getFallbackNodes,
  getR2Bucket,
  getR2Endpoint,
  getR2PublicBase,
  getStorageNodes,
  hashApiKeyForLookup,
  MULTIPART_OVERHEAD_BYTES,
  parseBoundedMultipart,
  readRequestBodyWithCap,
  selectStorageNode,
  type StorageNode,
  uploadWithFallback,
} from "./helpers";

export function registerStorageRoutes(app: Hono) {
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
      console.error("Upload Avatar Error:", err);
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

      // Le plafond dépend du forfait ACTUEL du compte, relu en base : un JWT
      // émis avant une rétrogradation ne conserve pas l'ancien privilège, et
      // le préfixe d'une clé API n'accorde jamais de forfait. Une base
      // illisible retombe sur un refus temporaire, jamais sur le forfait du
      // jeton.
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

      // Le quota est réservé APRÈS validation du type mais AVANT l'upload.
      // L'ancien `SELECT bytes_used` puis comparaison en JS était sujet aux
      // courses : deux uploads concurrents franchissaient tous deux le test.
      const quotaSql = getDb();
      const bytesLimit = getTierStorageLimitBytes(tier);

      // Type décidé par signature binaire, pour TOUS les formats : les images
      // comme les conteneurs audio/vidéo. text/html, SVG actif, scripts et
      // formats inconnus sont refusés. Les octets du FICHIER (et non le
      // multipart brut, qui commence par la frontière) sont l'arbitre.
      const fileBytes = new Uint8Array(await file.arrayBuffer());
      const decision = decidePublicUpload({
        bytes: fileBytes,
        declaredType: file.type,
        mode: "any",
      });
      if (!decision.ok) {
        return c.json({ error: decision.error }, 400);
      }

      // La borne vit DANS l'UPSERT : sous verrou de ligne, une seule des deux
      // réservations concurrentes peut passer. Un `RETURNING` vide = quota plein.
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

      // Clé opaque et non énumérable : ni horodatage, ni nom fourni par le
      // client. L'extension vient du type VALIDÉ, jamais du nom de fichier.
      const uniqueId = crypto.randomUUID();
      const extension = extensionForMimeType(decision.contentType);
      const filename = `uploads/${userId}/${uniqueId}.${extension}`;

      const primaryNode = selectStorageNode(`${userId}-${uniqueId}`);

      // Document de l'utilisateur : objet PRIVÉ (aucune ACL publique).
      // L'accès passe exclusivement par /api/storage/private, qui vérifie
      // le propriétaire de la ligne cloud_files.
      // On passe directement `fileBytes` sans recopier une troisième fois le buffer.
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
      const originalName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 200);

      // Rattachement au compte : les octets ont DÉJÀ été réservés, la ligne ne
      // doit donc PAS réincrémenter `cloud_storage_usage` (double comptage).
      let insertedFileId: string | null = null;
      try {
        const inserted = await quotaSql`
          INSERT INTO cloud_files (user_id, filename, original_name, r2_key, url, size_bytes, mime_type)
          VALUES (${userId}::text, ${`${uniqueId}.${extension}`}, ${originalName}, ${storedKey}, ${publicUrl}, ${file.size}, ${decision.contentType})
          RETURNING id
        `;
        insertedFileId = inserted[0]?.id ? String(inserted[0].id) : null;
      } catch (error) {
        // Compensation : l'objet public est supprimé et la réservation rendue.
        // Sans cela, un échec de persistance laissait un orphelin et un quota
        // consommé à tort.
        try {
          const s3Client = await buildS3Client(activeNode);
          await s3Client.fetch(
            `${activeNode.endpoint}/${activeNode.bucket}/${filename}`,
            { method: "DELETE" }
          );
        } catch (deleteError) {
          console.error("[upload] Suppression objet orphelin impossible:", deleteError);
        }
        await releaseReservation();
        console.error("[upload] Enregistrement du fichier impossible:", error);
        return c.json({ error: "Enregistrement du fichier impossible." }, 503);
      }

      c.header("X-Content-Type-Options", "nosniff");
      // L'URL de stockage brute n'est jamais renvoyée : elle exposerait un
      // objet privé. Seul le lien proxy authentifié est communiqué.
      return c.json({
        contentType: decision.contentType,
        pathname: filename,
        url: insertedFileId ? buildPrivateFileDownloadUrl(insertedFileId) : null,
      });
    } catch (err: any) {
      console.error("Upload File S3 Error:", err);
      return c.json({ error: "L'envoi a échoué. Réessayez." }, 500);
    }
  };

  app.post("/upload-file", handleUploadFile);
  app.post("/v1/upload-file", handleUploadFile);
  app.post("/upload-file/", handleUploadFile);
  app.post("/v1/upload-file/", handleUploadFile);

  // ─────────────────────────────────────────────
  // UPLOAD DIRECT PRÉSIGNÉ S3/Z1 (gros médias jusqu'à 1 Go, 0 RAM / 0 Compute)
  // ─────────────────────────────────────────────
  const PRESIGN_EXPIRES_SECONDS = 900;
  const PRESIGN_INTENT_TYPE = "vibe_upload_intent";
  const PRESIGN_REDIS_PREFIX = "vibe:upload-intent:";
  const MAGIC_HEADER_BYTES = 64;

  const decodeBase64Header = (raw: unknown): Uint8Array => {
    if (typeof raw !== "string" || !raw.trim()) return new Uint8Array(0);
    const cleaned = raw.trim();
    if (cleaned.length > 256) return new Uint8Array(0);
    try {
      return new Uint8Array(Buffer.from(cleaned, "base64")).subarray(
        0,
        MAGIC_HEADER_BYTES
      );
    } catch {
      return new Uint8Array(0);
    }
  };

  const releaseUserQuota = async (userId: string, sizeBytes: number) => {
    const quotaSql = getDb();
    try {
      await quotaSql`
        UPDATE cloud_storage_usage
        SET bytes_used = GREATEST(0, bytes_used - ${sizeBytes}::numeric),
            files_count = GREATEST(0, files_count - 1),
            updated_at = NOW()
        WHERE user_id = ${userId}::text
      `;
    } catch (releaseError) {
      console.error("[upload/presign] Libération quota impossible:", releaseError);
    }
  };

  const deleteStoredObjectBestEffort = async (
    node: StorageNode,
    key: string
  ) => {
    try {
      const s3Client = await buildS3Client(node);
      await s3Client.fetch(`${node.endpoint}/${node.bucket}/${key}`, {
        method: "DELETE",
      });
    } catch (deleteError) {
      console.error("[upload/presign] Suppression objet impossible:", deleteError);
    }
  };

  const verifyIntentToken = async (
    rawToken: unknown,
    expectedUserId: string
  ): Promise<{
    jti: string;
    nodeId: number;
    bucket: string;
    filename: string;
    size: number;
    contentType: string;
    disposition: "attachment" | "inline";
    originalName: string;
  } | null> => {
    if (typeof rawToken !== "string" || !rawToken.trim()) return null;
    try {
      const { payload } = await jwtVerify(rawToken.trim(), getJwtSecret(), {
        algorithms: ["HS256"],
      });
      if (
        payload.typ !== PRESIGN_INTENT_TYPE ||
        String(payload.sub || "") !== expectedUserId ||
        typeof payload.jti !== "string" ||
        typeof payload.filename !== "string" ||
        !payload.filename.startsWith(`uploads/${expectedUserId}/`) ||
        typeof payload.size !== "number" ||
        !Number.isFinite(payload.size) ||
        payload.size <= 0 ||
        typeof payload.contentType !== "string" ||
        typeof payload.bucket !== "string" ||
        typeof payload.nodeId !== "number"
      ) {
        return null;
      }
      return {
        bucket: payload.bucket,
        contentType: payload.contentType,
        disposition:
          payload.disposition === "inline" ? "inline" : "attachment",
        filename: payload.filename,
        jti: payload.jti,
        nodeId: payload.nodeId,
        originalName:
          typeof payload.originalName === "string"
            ? payload.originalName
            : "fichier",
        size: payload.size,
      };
    } catch {
      return null;
    }
  };

  const consumeIntentJti = async (jti: string): Promise<"ok" | "consumed" | "unavailable"> => {
    try {
      const redis = await getRedisClient();
      if (!redis?.isReady) return "unavailable";
      const deleted = await redis.del(`${PRESIGN_REDIS_PREFIX}${jti}`);
      return deleted === 1 ? "ok" : "consumed";
    } catch {
      return "unavailable";
    }
  };

  // POST /v1/upload-file/presign
  const handlePresignUpload = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }
      let payload: { sub?: string } | null = null;
      try {
        payload = await verifyToken(token);
      } catch {
        return c.json({ error: "Token invalide." }, 401);
      }
      const userId = payload?.sub ? String(payload.sub) : "";
      if (!userId) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      // Garde anti-rejeu obligatoire : sans Redis prêt, refuser la présignature
      // (le client peut replier les petits fichiers sur /v1/upload-file).
      const redis = await getRedisClient().catch(() => null);
      if (!redis?.isReady) {
        return c.json(
          { error: "Upload direct temporairement indisponible." },
          503
        );
      }

      const body = await c.req.json().catch(() => null);
      const size = Number(body?.size ?? 0);
      const declaredType = String(body?.contentType ?? "").trim();
      const rawName = String(body?.filename ?? "fichier");
      const magicBytes = decodeBase64Header(body?.magicHeaderBase64);

      if (!Number.isInteger(size) || size <= 0) {
        return c.json({ error: "Taille de fichier invalide." }, 400);
      }

      const decision = decidePublicUpload({
        bytes: magicBytes,
        declaredType,
        mode: "any",
      });
      if (!decision.ok) {
        return c.json({ error: decision.error }, 400);
      }

      const sql = getDb();
      let tier = "Free";
      try {
        const userRows = await sql`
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
        console.error("[upload/presign] Forfait indisponible:", error);
        return c.json({ error: "Service temporairement indisponible." }, 503);
      }

      const maxFileBytes = getTierMediaUploadLimitBytes(tier);
      if (size > maxFileBytes) {
        return c.json(
          {
            error: `Fichier trop volumineux (max ${formatQuotaBytes(maxFileBytes)} avec votre forfait).`,
          },
          413
        );
      }

      const bytesLimit = getTierStorageLimitBytes(tier);
      const quotaLimit = bytesLimit > 0 ? bytesLimit : Number.MAX_SAFE_INTEGER;
      const reserved = await sql`
        INSERT INTO cloud_storage_usage (user_id, bytes_used, files_count, updated_at)
        SELECT ${userId}::text, ${size}::numeric, 1, NOW()
        WHERE ${size}::numeric <= ${quotaLimit}::numeric
        ON CONFLICT (user_id)
        DO UPDATE SET
          bytes_used = cloud_storage_usage.bytes_used + ${size}::numeric,
          files_count = cloud_storage_usage.files_count + 1,
          updated_at = NOW()
        WHERE cloud_storage_usage.bytes_used + ${size}::numeric <= ${quotaLimit}::numeric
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

      const uniqueId = crypto.randomUUID();
      const extension = extensionForMimeType(decision.contentType);
      const filename = `uploads/${userId}/${uniqueId}.${extension}`;
      const originalName = rawName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 200);
      const primaryNode = selectStorageNode(`${userId}-${uniqueId}`);
      if (!primaryNode) {
        await releaseUserQuota(userId, size);
        return c.json({ error: "Stockage indisponible." }, 503);
      }

      let signedUrl = "";
      let uploadToken = "";
      try {
        const s3Client = await buildS3Client(primaryNode);
        const targetUrl = new URL(
          `${primaryNode.endpoint}/${primaryNode.bucket}/${filename}`
        );
        targetUrl.searchParams.set(
          "X-Amz-Expires",
          String(PRESIGN_EXPIRES_SECONDS)
        );
        const signed = await s3Client.sign(targetUrl.toString(), {
          aws: { signQuery: true },
          headers: {
            "Content-Type": decision.contentType,
          },
          method: "PUT",
        });
        signedUrl = signed.url;

        const jti = crypto.randomUUID();
        await redis.set(
          `${PRESIGN_REDIS_PREFIX}${jti}`,
          "1",
          { EX: PRESIGN_EXPIRES_SECONDS + 300 }
        );

        uploadToken = await new SignJWT({
          bucket: primaryNode.bucket,
          contentType: decision.contentType,
          disposition: decision.disposition,
          filename,
          nodeId: primaryNode.id,
          originalName,
          size,
          typ: PRESIGN_INTENT_TYPE,
        })
          .setProtectedHeader({ alg: "HS256" })
          .setSubject(userId)
          .setJti(jti)
          .setIssuedAt()
          .setExpirationTime(`${PRESIGN_EXPIRES_SECONDS + 120}s`)
          .sign(getJwtSecret());
      } catch (signError) {
        await releaseUserQuota(userId, size);
        console.error("[upload/presign] Signature impossible:", signError);
        return c.json({ error: "Impossible de préparer l'upload direct." }, 503);
      }

      return c.json({
        contentType: decision.contentType,
        expiresIn: PRESIGN_EXPIRES_SECONDS,
        headers: { "Content-Type": decision.contentType },
        method: "PUT",
        pathname: filename,
        uploadToken,
        uploadUrl: signedUrl,
      });
    } catch (err: any) {
      console.error("[upload/presign] Erreur:", err);
      return c.json({ error: "L'envoi a échoué. Réessayez." }, 500);
    }
  };

  // POST /v1/upload-file/complete
  const handleCompletePresignUpload = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }
      let payload: { sub?: string } | null = null;
      try {
        payload = await verifyToken(token);
      } catch {
        return c.json({ error: "Token invalide." }, 401);
      }
      const userId = payload?.sub ? String(payload.sub) : "";
      if (!userId) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const body = await c.req.json().catch(() => null);
      const intent = await verifyIntentToken(body?.uploadToken, userId);
      if (!intent) {
        return c.json({ error: "Jeton d'upload invalide ou expiré." }, 400);
      }

      const consumed = await consumeIntentJti(intent.jti);
      if (consumed === "unavailable") {
        return c.json({ error: "Service temporairement indisponible." }, 503);
      }
      if (consumed === "consumed") {
        return c.json({ error: "Cet upload a déjà été finalisé ou annulé." }, 409);
      }

      const node = getStorageNodes().find(
        (n) => n.id === intent.nodeId && n.bucket === intent.bucket
      );
      if (!node) {
        await releaseUserQuota(userId, intent.size);
        return c.json({ error: "Nœud de stockage introuvable." }, 503);
      }

      const s3Client = await buildS3Client(node);
      const objectUrl = `${node.endpoint}/${node.bucket}/${intent.filename}`;

      // 1. Vérifier existence et taille réelle via HEAD (anti-falsification client)
      const headRes = await s3Client.fetch(objectUrl, { method: "HEAD" });
      if (!headRes.ok) {
        await releaseUserQuota(userId, intent.size);
        return c.json({ error: "Fichier introuvable sur le stockage." }, 400);
      }
      const actualSize = Number(headRes.headers.get("content-length") || "0");
      if (actualSize <= 0 || actualSize !== intent.size) {
        await deleteStoredObjectBestEffort(node, intent.filename);
        await releaseUserQuota(userId, intent.size);
        return c.json(
          { error: "La taille réelle du fichier ne correspond pas à la réservation." },
          400
        );
      }

      // 2. Relire les 64 premiers octets et re-valider la signature binaire réelle
      const rangeRes = await s3Client.fetch(objectUrl, {
        headers: { Range: `bytes=0-${MAGIC_HEADER_BYTES - 1}` },
        method: "GET",
      });
      if (!rangeRes.ok) {
        await deleteStoredObjectBestEffort(node, intent.filename);
        await releaseUserQuota(userId, intent.size);
        return c.json({ error: "Impossible de vérifier le contenu du fichier." }, 502);
      }
      const actualHeader = new Uint8Array(await rangeRes.arrayBuffer());
      const recheck = decidePublicUpload({
        bytes: actualHeader,
        declaredType: intent.contentType,
        mode: "any",
      });
      if (!recheck.ok || recheck.contentType !== intent.contentType) {
        await deleteStoredObjectBestEffort(node, intent.filename);
        await releaseUserQuota(userId, intent.size);
        return c.json(
          { error: "Le contenu téléversé ne correspond pas au format déclaré." },
          400
        );
      }

      const storedKey = `node-${node.id}:${node.bucket}:${intent.filename}`;
      const publicUrl = `${node.publicUrl}/${intent.filename}`;
      const sql = getDb();
      let insertedFileId: string | null = null;
      try {
        const inserted = await sql`
          INSERT INTO cloud_files (user_id, filename, original_name, r2_key, url, size_bytes, mime_type)
          VALUES (${userId}::text, ${intent.filename.split("/").pop() || intent.filename}, ${intent.originalName}, ${storedKey}, ${publicUrl}, ${actualSize}, ${recheck.contentType})
          RETURNING id
        `;
        insertedFileId = inserted[0]?.id ? String(inserted[0].id) : null;
      } catch (error) {
        await deleteStoredObjectBestEffort(node, intent.filename);
        await releaseUserQuota(userId, intent.size);
        console.error("[upload/complete] Enregistrement impossible:", error);
        return c.json({ error: "Enregistrement du fichier impossible." }, 503);
      }

      c.header("X-Content-Type-Options", "nosniff");
      return c.json({
        contentType: recheck.contentType,
        pathname: intent.filename,
        url: insertedFileId ? buildPrivateFileDownloadUrl(insertedFileId) : null,
      });
    } catch (err: any) {
      console.error("[upload/complete] Erreur:", err);
      return c.json({ error: "L'opération a échoué. Réessayez." }, 500);
    }
  };

  // POST /v1/upload-file/abort
  const handleAbortPresignUpload = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }
      let payload: { sub?: string } | null = null;
      try {
        payload = await verifyToken(token);
      } catch {
        return c.json({ error: "Token invalide." }, 401);
      }
      const userId = payload?.sub ? String(payload.sub) : "";
      if (!userId) {
        return c.json({ error: "Non authentifié." }, 401);
      }
      const body = await c.req.json().catch(() => null);
      const intent = await verifyIntentToken(body?.uploadToken, userId);
      if (!intent) {
        return c.json({ error: "Jeton d'upload invalide." }, 400);
      }
      const consumed = await consumeIntentJti(intent.jti);
      if (consumed === "unavailable") {
        return c.json({ error: "Service temporairement indisponible." }, 503);
      }
      if (consumed === "consumed") {
        return c.json({ ok: true });
      }
      const node = getStorageNodes().find(
        (n) => n.id === intent.nodeId && n.bucket === intent.bucket
      );
      if (node) {
        await deleteStoredObjectBestEffort(node, intent.filename);
      }
      await releaseUserQuota(userId, intent.size);
      return c.json({ ok: true });
    } catch (err: any) {
      console.error("[upload/abort] Erreur:", err);
      return c.json(
        { error: "Le service est momentanément indisponible." },
        500
      );
    }
  };

  app.post("/upload-file/presign", handlePresignUpload);
  app.post("/v1/upload-file/presign", handlePresignUpload);
  app.post("/upload-file/complete", handleCompletePresignUpload);
  app.post("/v1/upload-file/complete", handleCompletePresignUpload);
  app.post("/upload-file/abort", handleAbortPresignUpload);
  app.post("/v1/upload-file/abort", handleAbortPresignUpload);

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

      // Forfait actuel du compte uniquement (pas de privilège de préfixe).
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
      console.error("Cloud Storage Error:", err);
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
      console.error("Cloud Files Error:", err);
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

  // POST /cloud/upload & /v1/cloud/upload — Upload d'un fichier vers Z1 Storage avec fallback multi-buckets + mise à jour quota
  const handleCloudUpload = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const payload = await verifyToken(token);
      const userId = payload.sub as string;
      const sql = getDb();

      // Lire le fichier sous borne : `parseBody()` bufferisait tout le corps
      // avant que la taille ne soit comparée.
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
      // Le type est décidé après lecture (signature des images) et avant
      // l'upload : voir `decidePublicUpload` plus bas.

      // Valider le contenu AVANT toute réservation de quota (C-21 : un type
      // refusé ne doit jamais consommer ni fuiter le quota utilisateur).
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

      // Réservation ATOMIQUE avant l'upload : l'ancien `lire puis vérifier`
      // laissait deux uploads concurrents franchir le même contrôle. Ici la
      // borne est dans l'UPDATE : une seule réservation peut aboutir.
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
        console.error("[cloud/upload] Réservation quota impossible:", reservationError);
        return c.json({ error: "Erreur lors de la réservation du quota." }, 500);
      }

      // Générer une clé unique
      const ext =
        file.name
          .split(".")
          .pop()
          ?.replace(/[^a-zA-Z0-9]/g, "") || "bin";
      const uniqueId = crypto.randomUUID();
      const fileKey = `cloud/${userId}/${uniqueId}.${ext}`;
      const cleanOriginal = file.name;
      const cleanFilename = `${uniqueId}.${ext}`;

      // Sélectionner un nœud de stockage dans le pool à 10 buckets
      const primaryNode = selectStorageNode(`${userId}-${uniqueId}`);

      // Upload avec bascule automatique (fallback) sur les autres buckets du pool Z1 Storage
      // Documents privés : aucune ACL publique (défaut du bucket), lecture
      // uniquement via le proxy authentifié.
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

      // Insérer dans cloud_files
      let inserted: any[];
      try {
        inserted = await sql`
          INSERT INTO cloud_files (user_id, filename, original_name, r2_key, url, size_bytes, mime_type)
          VALUES (${userId}::text, ${cleanFilename}, ${cleanOriginal}, ${storedKey}, ${publicUrl}, ${fileSize}, ${mimeType})
          RETURNING id, filename, original_name, url, size_bytes, mime_type, uploaded_at
        `;
      } catch (insertError) {
        // Sans ligne `cloud_files`, l'utilisateur ne peut ni voir ni supprimer
        // le fichier : libérer la réservation pour ne pas consommer son quota.
        console.error("[cloud/upload] Enregistrement du fichier impossible:", insertError);
        await releaseReservation();
        return c.json({ error: "Fichier non enregistré. Réessayez." }, 500);
      }

      // Le quota a déjà été réservé : ne pas l'incrémenter une seconde fois.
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
      console.error("Cloud Upload Error:", err);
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

      // Récupérer le fichier (vérification propriété)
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

      // Suppression distante AVANT toute écriture locale. Un objet déjà absent
      // (404/204) est un succès idempotent ; une erreur S3/403/503/réseau
      // laisse la ligne `cloud_files` en place : elle sert d'état durable de
      // reprise, et aucune place de quota n'est libérée à tort.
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

      // Suppression de la référence et décrément du quota dans LA MÊME
      // instruction : le DELETE ne rend une ligne qu'une fois, donc deux
      // requêtes concurrentes ne peuvent pas décrémenter deux fois.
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
      console.error("Cloud Delete Error:", err);
      return c.json({ error: "La suppression a échoué. Réessayez." }, 500);
    }
  };

  app.delete("/cloud/files/:id", handleDeleteFile);
  app.delete("/v1/cloud/files/:id", handleDeleteFile);
}

