import type { Hono } from "hono";
import { jwtVerify, SignJWT } from "jose";
import { getRedisClient } from "@/lib/cache/redis-client";
import { buildPrivateFileDownloadUrl } from "@/lib/storage/private-urls";
import {
  extractToken,
  getDb,
  getJwtSecret,
  getTierMediaUploadLimitBytes,
  getTierStorageLimitBytes,
  verifyToken,
} from "../config";
import { decidePublicUpload, extensionForMimeType } from "../upload-policy";
import {
  buildS3Client,
  formatQuotaBytes,
  getStorageNodes,
  selectStorageNode,
  type StorageNode,
} from "./helpers";

/**
 * Flux d'upload direct présigné (0 RAM / 0 Compute de transit sur gros médias) :
 * préparation de l'intention, finalisation avec vérification HEAD + entête
 * binaire, et annulation atomique protégée anti-rejeu.
 */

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

const deleteStoredObjectBestEffort = async (node: StorageNode, key: string) => {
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
  bucket: string;
  contentType: string;
  disposition: "attachment" | "inline";
  filename: string;
  jti: string;
  nodeId: number;
  originalName: string;
  size: number;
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
      disposition: payload.disposition === "inline" ? "inline" : "attachment",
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

const consumeIntentJti = async (
  jti: string
): Promise<"ok" | "consumed" | "unavailable"> => {
  try {
    const redis = await getRedisClient();
    if (!redis?.isReady) return "unavailable";
    const deleted = await redis.del(`${PRESIGN_REDIS_PREFIX}${jti}`);
    return deleted === 1 ? "ok" : "consumed";
  } catch {
    return "unavailable";
  }
};

export function registerPresignUploadRoutes(app: Hono) {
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
      const quotaLimit =
        bytesLimit > 0 ? bytesLimit : Number.MAX_SAFE_INTEGER;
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
      const originalName = rawName
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 200);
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
        await redis.set(`${PRESIGN_REDIS_PREFIX}${jti}`, "1", {
          EX: PRESIGN_EXPIRES_SECONDS + 300,
        });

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
        return c.json(
          { error: "Cet upload a déjà été finalisé ou annulé." },
          409
        );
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

      // Vérifier existence et taille réelle via HEAD (anti-falsification client)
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
          {
            error:
              "La taille réelle du fichier ne correspond pas à la réservation.",
          },
          400
        );
      }

      // Relire les 64 premiers octets et re-valider la signature binaire réelle
      const rangeRes = await s3Client.fetch(objectUrl, {
        headers: { Range: `bytes=0-${MAGIC_HEADER_BYTES - 1}` },
        method: "GET",
      });
      if (!rangeRes.ok) {
        await deleteStoredObjectBestEffort(node, intent.filename);
        await releaseUserQuota(userId, intent.size);
        return c.json(
          { error: "Impossible de vérifier le contenu du fichier." },
          502
        );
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
}
