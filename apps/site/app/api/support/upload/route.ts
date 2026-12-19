import { NextRequest, NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { AwsClient } from "aws4fetch";
import {
  SUPPORT_ATTACHMENT_LIMITS,
  buildSupportDownloadUrl,
  inspectSupportFile,
  isAdminUser,
} from "@/app/actions/support-utils";
import { authenticateSession } from "@/lib/session-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquante");
  return neon(url);
}

// Reprend la logique de storage.ts mais adaptée Node (process.env)
interface StorageNode {
  id: number;
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicUrl: string;
}

function cleanUrl(url: string) {
  let c = (url || "").trim();
  if (c.endsWith("/")) c = c.slice(0, -1);
  c = c.replace(/^https:\/\/([^/:]+):443(\/.*)?$/, "https://$1$2");
  c = c.replace(/^http:\/\/([^/:]+):80(\/.*)?$/, "http://$1$2");
  return c;
}

const DEFAULT_FALLBACK = [
  "mai-storage-1",
  "mai-storage-2",
  "mai-storage-3",
  "mai-storage-4",
  "mai-storage-5",
  "mai-storage-6",
  "mai-storage-7",
  "mai-storage-8",
  "mai-storage-9",
  "mai-storage-10",
];

function getStorageNodes(): StorageNode[] {
  const nodes: StorageNode[] = [];
  const baseAccessKey = process.env.S3_ACCESS_KEY_ID || process.env.Z1_ACCESS_KEY_ID || "";
  const baseSecretKey = process.env.S3_SECRET_ACCESS_KEY || process.env.Z1_SECRET_ACCESS_KEY || "";
  const baseEndpoint = cleanUrl(process.env.S3_ENDPOINT || process.env.Z1_ENDPOINT || "https://s3.z1storage.com");
  const baseRegion = process.env.S3_REGION || process.env.Z1_REGION || "auto";
  const baseBucket = process.env.S3_BUCKET || process.env.Z1_BUCKET || "mai-storage-1";
  const basePublicUrl = process.env.S3_PUBLIC_URL || process.env.Z1_PUBLIC_URL;

  for (let i = 1; i <= 10; i++) {
    const explicitBucket =
      process.env[`S3_BUCKET_${i}`] ||
      process.env[`S3_BUCKET${i}`] ||
      process.env[`Z1_BUCKET_${i}`] ||
      process.env[`Z1_BUCKET${i}`] ||
      (i === 1 ? process.env.S3_BUCKET || process.env.Z1_BUCKET : "");
    const explicitAccessKey =
      process.env[`S3_ACCESS_KEY_ID_${i}`] ||
      process.env[`S3_ACCESS_KEY_ID${i}`] ||
      process.env[`Z1_ACCESS_KEY_ID_${i}`] ||
      process.env[`Z1_ACCESS_KEY_ID${i}`];
    const explicitSecretKey =
      process.env[`S3_SECRET_ACCESS_KEY_${i}`] ||
      process.env[`S3_SECRET_ACCESS_KEY${i}`] ||
      process.env[`Z1_SECRET_ACCESS_KEY_${i}`] ||
      process.env[`Z1_SECRET_ACCESS_KEY${i}`];

    if (!explicitBucket && !(explicitAccessKey && explicitSecretKey)) {
      continue;
    }

    const bucket = explicitBucket || DEFAULT_FALLBACK[i - 1] || `mai-storage-${i}`;
    const accessKeyId = explicitAccessKey || baseAccessKey;
    const secretAccessKey = explicitSecretKey || baseSecretKey;
    const rawEndpoint =
      process.env[`S3_ENDPOINT_${i}`] ||
      process.env[`S3_ENDPOINT${i}`] ||
      process.env[`Z1_ENDPOINT_${i}`] ||
      process.env[`Z1_ENDPOINT${i}`] ||
      baseEndpoint;
    const endpoint = cleanUrl(rawEndpoint);
    const region =
      process.env[`S3_REGION_${i}`] ||
      process.env[`S3_REGION${i}`] ||
      process.env[`Z1_REGION_${i}`] ||
      process.env[`Z1_REGION${i}`] ||
      baseRegion;
    const rawPublicUrl =
      process.env[`S3_PUBLIC_URL_${i}`] ||
      process.env[`S3_PUBLIC_URL${i}`] ||
      process.env[`Z1_PUBLIC_URL_${i}`] ||
      process.env[`Z1_PUBLIC_URL${i}`];

    let publicUrl = "";
    if (rawPublicUrl) publicUrl = cleanUrl(rawPublicUrl);
    else if (basePublicUrl) publicUrl = `${cleanUrl(basePublicUrl)}/${bucket}`;
    else if (bucket) publicUrl = `${endpoint}/${bucket}`;

    if (bucket && accessKeyId && secretAccessKey) {
      nodes.push({
        id: i,
        endpoint,
        region,
        accessKeyId,
        secretAccessKey,
        bucket,
        publicUrl: publicUrl || `${endpoint}/${bucket}`,
      });
    }
  }

  const fallbackEnvList = (process.env.Z1_FALLBACK_BUCKETS || process.env.S3_FALLBACK_BUCKETS || "")
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean);

  if (fallbackEnvList.length > 0) {
    for (let i = 1; i <= fallbackEnvList.length; i++) {
      if (nodes.some((n) => n.id === i)) continue;
      const bucket = fallbackEnvList[i - 1];
      const accessKeyId =
        process.env[`S3_ACCESS_KEY_ID_${i}`] ||
        process.env[`S3_ACCESS_KEY_ID${i}`] ||
        process.env[`Z1_ACCESS_KEY_ID_${i}`] ||
        process.env[`Z1_ACCESS_KEY_ID${i}`] ||
        baseAccessKey;
      const secretAccessKey =
        process.env[`S3_SECRET_ACCESS_KEY_${i}`] ||
        process.env[`S3_SECRET_ACCESS_KEY${i}`] ||
        process.env[`Z1_SECRET_ACCESS_KEY_${i}`] ||
        process.env[`Z1_SECRET_ACCESS_KEY${i}`] ||
        baseSecretKey;
      if (!bucket || !accessKeyId || !secretAccessKey) continue;
      const endpoint = cleanUrl(
        process.env[`S3_ENDPOINT_${i}`] ||
          process.env[`S3_ENDPOINT${i}`] ||
          process.env[`Z1_ENDPOINT_${i}`] ||
          process.env[`Z1_ENDPOINT${i}`] ||
          baseEndpoint
      );
      const region =
        process.env[`S3_REGION_${i}`] ||
        process.env[`S3_REGION${i}`] ||
        process.env[`Z1_REGION_${i}`] ||
        process.env[`Z1_REGION${i}`] ||
        baseRegion;
      const rawPublicUrl =
        process.env[`S3_PUBLIC_URL_${i}`] ||
        process.env[`S3_PUBLIC_URL${i}`] ||
        process.env[`Z1_PUBLIC_URL_${i}`] ||
        process.env[`Z1_PUBLIC_URL${i}`];
      const publicUrl = rawPublicUrl
        ? cleanUrl(rawPublicUrl)
        : basePublicUrl
          ? `${cleanUrl(basePublicUrl)}/${bucket}`
          : `${endpoint}/${bucket}`;

      nodes.push({
        id: i,
        endpoint,
        region,
        accessKeyId,
        secretAccessKey,
        bucket,
        publicUrl,
      });
    }
  } else if (nodes.length === 0 && baseAccessKey && baseSecretKey) {
    const publicUrl = basePublicUrl
      ? `${cleanUrl(basePublicUrl)}/${baseBucket}`
      : `${baseEndpoint}/${baseBucket}`;
    nodes.push({
      id: 1,
      endpoint: baseEndpoint,
      region: baseRegion,
      accessKeyId: baseAccessKey,
      secretAccessKey: baseSecretKey,
      bucket: baseBucket,
      publicUrl,
    });
  }

  nodes.sort((a, b) => a.id - b.id);
  return nodes;
}

function selectStorageNode(seed: string): StorageNode {
  const nodes = getStorageNodes();
  if (nodes.length === 0) throw new Error("Aucun nœud Z1 configuré");
  if (nodes.length === 1) return nodes[0];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }
  const idx = Math.abs(hash) % nodes.length;
  return nodes[idx];
}

async function uploadWithFallback(
  primaryNode: StorageNode,
  filePath: string,
  body: ArrayBuffer,
  contentType: string,
  contentDisposition?: "attachment" | "inline"
) {
  const all = getStorageNodes();
  const ordered = [primaryNode, ...all.filter((n) => n.id !== primaryNode.id)];
  let lastErr = "";
  for (const node of ordered) {
    try {
      const client = new AwsClient({
        accessKeyId: node.accessKeyId,
        secretAccessKey: node.secretAccessKey,
        region: node.region,
        service: "s3",
      });
      const payload = new Uint8Array(body);
      const url = `${node.endpoint}/${node.bucket}/${filePath}`;
      const headers: Record<string, string> = {
        "Content-Length": String(payload.byteLength),
        "Content-Type": contentType || "application/octet-stream",
      };
      // Pas de `x-amz-acl` : l'objet reste privé (ACL par défaut du bucket).
      if (contentDisposition) {
        headers["Content-Disposition"] = contentDisposition;
      }
      const signed = await client.sign(url, {
        method: "PUT",
        body: payload,
        headers,
      });
      const res = await fetch(signed.url, {
        method: "PUT",
        body: payload,
        headers: signed.headers,
        cache: "no-store",
      });
      if (res.ok) {
        return { success: true as const, node, publicUrl: `${node.publicUrl}/${filePath}` };
      }
      lastErr = await res.text().catch(() => `HTTP ${res.status}`);
      console.warn(`[Z1 Upload] bucket ${node.bucket} fail ${res.status}: ${lastErr}`);
    } catch (e: any) {
      lastErr = e?.message || String(e);
      console.warn(`[Z1 Upload] bucket ${node.bucket} exception: ${lastErr}`);
    }
  }
  return { success: false as const, error: lastErr, node: primaryNode, publicUrl: `${primaryNode.publicUrl}/${filePath}` };
}

// Nettoyage compensatoire : un objet déjà écrit ne doit jamais survivre à
// l'échec de son rattachement en base.
async function deleteUploadedObject(storedKey: string, fileUrl: string) {
  const parsed = (() => {
    if (storedKey.startsWith("node-")) {
      const parts = storedKey.split(":");
      if (parts.length >= 3) {
        const nodeId = parseInt(parts[0].replace("node-", ""), 10);
        const node = getStorageNodes().find((n) => n.id === nodeId);
        if (node) return { node, rawKey: parts.slice(2).join(":") };
      }
    }
    for (const node of getStorageNodes()) {
      if (storedKey.startsWith(`${node.bucket}/`)) {
        return { node, rawKey: storedKey.slice(node.bucket.length + 1) };
      }
      if (fileUrl.includes(`/${node.bucket}/`)) {
        return { node, rawKey: storedKey };
      }
    }
    return null;
  })();
  if (!parsed) return;
  try {
    const client = new AwsClient({
      accessKeyId: parsed.node.accessKeyId,
      secretAccessKey: parsed.node.secretAccessKey,
      region: parsed.node.region,
      service: "s3",
    });
    await client.fetch(
      `${parsed.node.endpoint}/${parsed.node.bucket}/${parsed.rawKey}`,
      { method: "DELETE" }
    );
  } catch (cleanupError) {
    console.error("support upload cleanup failed", cleanupError);
  }
}

const EXTENSION_BY_CONTENT_TYPE: Record<string, string> = {
  "application/pdf": "pdf",
  "image/gif": "gif",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "text/markdown": "md",
  "text/plain": "txt",
};

export async function POST(req: NextRequest) {
  try {
    // Garde anti-DoS : refuse avant de bufferiser le body (le plafond file.size seul arrive trop tard)
    const contentLength = parseInt(req.headers.get("content-length") || "0", 10);
    const maxRequestSize = SUPPORT_ATTACHMENT_LIMITS.MAX_FILE_SIZE + 1024 * 1024; // marge multipart
    if (Number.isFinite(contentLength) && contentLength > maxRequestSize) {
      return NextResponse.json({ success: false, error: "Fichier trop volumineux (max 8 Mo)." }, { status: 413 });
    }

    // Identité vérifiée côté serveur (session signée) — jamais depuis le formulaire
    const auth = await authenticateSession(req);
    if (!auth.ok) return auth.response;

    const form = await req.formData();
    const file = form.get("file") as File | null;
    const ticketIdRaw = (form.get("ticketId") as string | null)?.trim() || null;

    if (!(file instanceof File)) {
      return NextResponse.json({ success: false, error: "Fichier manquant." }, { status: 400 });
    }
    if (ticketIdRaw && !UUID_RE.test(ticketIdRaw)) {
      return NextResponse.json({ success: false, error: "ticketId invalide." }, { status: 400 });
    }
    const ticketId = ticketIdRaw;

    // Validation taille
    if (file.size === 0) return NextResponse.json({ success: false, error: "Fichier vide." }, { status: 400 });
    if (file.size > SUPPORT_ATTACHMENT_LIMITS.MAX_FILE_SIZE) {
      return NextResponse.json({ success: false, error: `Fichier trop volumineux (max 8 Mo). Taille reçue : ${(file.size / 1024 / 1024).toFixed(2)} Mo` }, { status: 413 });
    }

    // Le `type` déclaré ne vaut rien : les octets magiques tranchent. HTML,
    // SVG et scripts déguisés en image/PDF sont refusés avant tout dépôt.
    const bytes = new Uint8Array(await file.arrayBuffer());
    const inspection = inspectSupportFile({
      bytes,
      declaredType: file.type,
      fileName: file.name,
    });
    if (!inspection.ok) {
      return NextResponse.json(
        { success: false, error: inspection.error },
        { status: 415 }
      );
    }

    const sql = getSql();

    // Identité et rôle dérivés de la session + DB (pas du formulaire)
    const userRows = await sql`
      SELECT email, username FROM users WHERE id::text = ${auth.identity.userId}::text LIMIT 1
    `;
    const uploaderEmail = String(userRows[0]?.email || "").trim().toLowerCase();
    if (!uploaderEmail) {
      return NextResponse.json({ success: false, error: "Compte introuvable. Reconnectez-vous." }, { status: 403 });
    }
    const uploaderId = auth.identity.userId;
    const isAdmin = isAdminUser(uploaderEmail);
    const uploaderRole = isAdmin ? "admin" : "user";

    // Nom fichier nettoyage + clé Z1 (extension canonique issue du type détecté)
    const cleanOriginal = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "fichier";
    const safeExt = EXTENSION_BY_CONTENT_TYPE[inspection.contentType] || "bin";
    const uuid = crypto.randomUUID();
    const keyFolder = ticketId ? `support/${ticketId}/${uploaderRole}` : `support/pending/${uploaderRole}`;
    const fileKey = `${keyFolder}/${uuid}.${safeExt}`;
    const reservationKey = `reserving:${uuid}`;

    // C-03 : Réservation transactionnelle et conditionnelle AVANT l'upload.
    // Échec fermé si la table/colonne attendue manque (aucun catch silencieux).
    let reservedId: string;
    if (ticketId) {
      const tRows = await sql`SELECT id, user_id, user_email FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1`;
      if (tRows.length === 0) return NextResponse.json({ success: false, error: "Ticket introuvable." }, { status: 404 });
      const ownerOk = isAdmin || String(tRows[0].user_id) === uploaderId || String(tRows[0].user_email || "").toLowerCase() === uploaderEmail;
      if (!ownerOk) return NextResponse.json({ success: false, error: "Non autorisé sur ce ticket." }, { status: 403 });

      const lockKey = `support-attach:${ticketId}:${uploaderRole}`;
      const reserved = await sql`
        WITH _lock AS (
          SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
        ),
        stats AS (
          SELECT COUNT(*)::int AS cnt
          FROM support_ticket_attachments, _lock
          WHERE ticket_id = ${ticketId}::uuid AND uploader_role = ${uploaderRole}
        )
        INSERT INTO support_ticket_attachments (ticket_id, uploader_id, uploader_email, uploader_role, file_url, file_key, file_name, file_size, mime_type)
        SELECT ${ticketId}::uuid, ${uploaderId}, ${uploaderEmail}, ${uploaderRole}, '', ${reservationKey}, ${cleanOriginal}, ${file.size}, ${inspection.contentType}
        FROM stats
        WHERE stats.cnt < ${SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET}
        RETURNING id
      `;
      if (reserved.length === 0) {
        return NextResponse.json(
          { success: false, error: `Limite atteinte : ${SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET} fichiers maximum pour ${uploaderRole === "admin" ? "l'administrateur" : "l'utilisateur"} sur cette conversation.` },
          { status: 413 }
        );
      }
      reservedId = String(reserved[0].id);
    } else {
      const lockKey = `support-pending:${uploaderId}`;
      const ttlHours = SUPPORT_ATTACHMENT_LIMITS.PENDING_TTL_HOURS;
      const reserved = await sql`
        WITH _lock AS (
          SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
        ),
        stats AS (
          SELECT COUNT(*)::int AS cnt, COALESCE(SUM(file_size), 0)::bigint AS bytes
          FROM support_ticket_attachments, _lock
          WHERE ticket_id IS NULL
            AND uploader_id = ${uploaderId}
            AND created_at > NOW() - make_interval(hours => ${ttlHours})
        )
        INSERT INTO support_ticket_attachments (ticket_id, uploader_id, uploader_email, uploader_role, file_url, file_key, file_name, file_size, mime_type)
        SELECT NULL, ${uploaderId}, ${uploaderEmail}, ${uploaderRole}, '', ${reservationKey}, ${cleanOriginal}, ${file.size}, ${inspection.contentType}
        FROM stats
        WHERE stats.cnt < ${SUPPORT_ATTACHMENT_LIMITS.MAX_PENDING_FILES_PER_USER}
          AND stats.bytes + ${file.size} <= ${SUPPORT_ATTACHMENT_LIMITS.MAX_PENDING_BYTES_PER_USER}
        RETURNING id
      `;
      if (reserved.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Trop de fichiers en attente de rattachement. Rattachez-les à une conversation ou réessayez plus tard.",
          },
          { status: 429 }
        );
      }
      reservedId = String(reserved[0].id);
    }

    const releaseReservationRow = async () => {
      try {
        await sql`DELETE FROM support_ticket_attachments WHERE id = ${reservedId}::uuid AND file_key = ${reservationKey}`;
      } catch (cleanupErr) {
        console.error("Failed to release support upload reservation", cleanupErr);
      }
    };

    const primaryNode = selectStorageNode(`${uploaderId}-${file.name}-${Date.now()}`);
    const uploadRes = await uploadWithFallback(
      primaryNode,
      fileKey,
      bytes.buffer as ArrayBuffer,
      inspection.contentType,
      inspection.disposition
    );
    if (!uploadRes.success) {
      await releaseReservationRow();
      console.error("Z1 upload failed", uploadRes.error);
      return NextResponse.json({ success: false, error: "Échec de l'upload vers le stockage. Réessayez plus tard." }, { status: 500 });
    }

    const storedKey = `node-${uploadRes.node.id}:${uploadRes.node.bucket}:${fileKey}`;
    const publicUrl = uploadRes.publicUrl;

    // Finalisation de la ligne réservée (compensation complète en cas d'erreur).
    try {
      const updated = await sql`
        UPDATE support_ticket_attachments
        SET file_url = ${publicUrl}, file_key = ${storedKey}
        WHERE id = ${reservedId}::uuid
        RETURNING id, ticket_id, file_url, file_key, file_name, file_size, mime_type, created_at
      `;
      const row = updated[0];
      if (!row) {
        throw new Error("Réservation d'upload introuvable lors de la finalisation.");
      }
      const downloadUrl = buildSupportDownloadUrl(String(row.id));
      return NextResponse.json({
        success: true,
        attachment: {
          id: row.id,
          ticket_id: row.ticket_id,
          file_url: downloadUrl,
          file_key: row.file_key,
          file_name: row.file_name,
          file_size: row.file_size,
          mime_type: row.mime_type,
        },
        url: downloadUrl,
        fileKey: storedKey,
      });
    } catch (dbErr: any) {
      // Rattachage impossible : supprimer l'objet déjà écrit ET libérer la réservation.
      console.error("DB finalize attachment failed", dbErr);
      await deleteUploadedObject(storedKey, publicUrl);
      await releaseReservationRow();
      return NextResponse.json(
        { success: false, error: "Upload stocké mais rattachement impossible. Réessayez ou contactez le support." },
        { status: 500 }
      );
    }
  } catch (err: any) {
    console.error("Support upload error", err);
    return NextResponse.json({ success: false, error: "Erreur serveur upload." }, { status: 500 });
  }
}
