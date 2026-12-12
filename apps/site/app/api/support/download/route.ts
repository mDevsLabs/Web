import { NextRequest, NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { AwsClient } from "aws4fetch";
import { isAdminUser } from "@/app/actions/support-utils";
import { authenticateSession } from "@/lib/session-auth";

/**
 * Téléchargement authentifié d'une pièce jointe support.
 *
 * Les objets sont déposés sans ACL publique : leur URL de stockage n'est plus
 * une autorisation. Cette route vérifie la session puis la propriété (auteur
 * de la pièce jointe, propriétaire du ticket, ou administrateur) avant de
 * streamer l'objet. Le type servi vient d'une liste blanche et tout ce qui
 * n'est pas une image raster est renvoyé en pièce jointe, avec `nosniff`.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquante");
  return neon(url);
}

function cleanUrl(url: string) {
  return (url || "").trim().replace(/\/$/, "");
}

interface StorageNode {
  accessKeyId: string;
  bucket: string;
  endpoint: string;
  id: number;
  region: string;
  secretAccessKey: string;
}

function getStorageNodes(): StorageNode[] {
  const nodes: StorageNode[] = [];
  const baseAccessKey =
    process.env.S3_ACCESS_KEY_ID || process.env.Z1_ACCESS_KEY_ID || "";
  const baseSecretKey =
    process.env.S3_SECRET_ACCESS_KEY || process.env.Z1_SECRET_ACCESS_KEY || "";
  const baseEndpoint = cleanUrl(
    process.env.S3_ENDPOINT ||
      process.env.Z1_ENDPOINT ||
      "https://s3.z1storage.com"
  );
  const baseRegion = process.env.S3_REGION || process.env.Z1_REGION || "auto";

  for (let i = 1; i <= 10; i++) {
    const bucket =
      process.env[`S3_BUCKET_${i}`] || process.env[`Z1_BUCKET_${i}`];
    const accessKeyId =
      process.env[`S3_ACCESS_KEY_ID_${i}`] ||
      process.env[`Z1_ACCESS_KEY_ID_${i}`] ||
      baseAccessKey;
    const secretAccessKey =
      process.env[`S3_SECRET_ACCESS_KEY_${i}`] ||
      process.env[`Z1_SECRET_ACCESS_KEY_${i}`] ||
      baseSecretKey;
    if (!bucket || !accessKeyId || !secretAccessKey) continue;
    nodes.push({
      accessKeyId,
      bucket,
      endpoint: cleanUrl(
        process.env[`S3_ENDPOINT_${i}`] ||
          process.env[`Z1_ENDPOINT_${i}`] ||
          baseEndpoint
      ),
      id: i,
      region:
        process.env[`S3_REGION_${i}`] || process.env[`Z1_REGION_${i}`] || baseRegion,
      secretAccessKey,
    });
  }

  if (nodes.length === 0 && baseAccessKey && baseSecretKey) {
    const bucket = process.env.S3_BUCKET || "mai-storage-1";
    nodes.push({
      accessKeyId: baseAccessKey,
      bucket,
      endpoint: baseEndpoint,
      id: 1,
      region: baseRegion,
      secretAccessKey: baseSecretKey,
    });
  }
  return nodes;
}

function findNodeForKey(
  fileKey: string,
  fileUrl?: string
): { node: StorageNode; rawKey: string } | null {
  const nodes = getStorageNodes();
  if (fileKey.startsWith("node-")) {
    const parts = fileKey.split(":");
    if (parts.length >= 3) {
      const nodeId = Number.parseInt(parts[0].replace("node-", ""), 10);
      const found = nodes.find((node) => node.id === nodeId);
      if (found) return { node: found, rawKey: parts.slice(2).join(":") };
    }
  }
  for (const node of nodes) {
    if (fileKey.startsWith(`${node.bucket}/`)) {
      return { node, rawKey: fileKey.slice(node.bucket.length + 1) };
    }
    if (
      fileUrl &&
      (fileUrl.includes(`/${node.bucket}/`) ||
        fileUrl.includes(`://${node.bucket}.`))
    ) {
      return { node, rawKey: fileKey };
    }
  }
  if (nodes[0]) return { node: nodes[0], rawKey: fileKey };
  return null;
}

const INLINE_TYPES = new Set([
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const SAFE_TYPES = new Set([
  ...INLINE_TYPES,
  "application/pdf",
  "text/markdown",
  "text/plain",
]);

function resolveContentType(stored: string | null): string {
  const normalized = String(stored || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  return SAFE_TYPES.has(normalized) ? normalized : "application/octet-stream";
}

function resolveDisposition(contentType: string, fileName: string | null) {
  const disposition = INLINE_TYPES.has(contentType) ? "inline" : "attachment";
  const safeName =
    String(fileName || "fichier")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .slice(0, 120) || "fichier";
  return `${disposition}; filename="${safeName}"`;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const auth = await authenticateSession(req);
  if (!auth.ok) return auth.response;

  const id = (req.nextUrl.searchParams.get("id") || "").trim();
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  }

  try {
    const sql = getSql();
    const rows = await sql`
      SELECT a.id, a.uploader_id, a.uploader_email, a.file_key, a.file_url,
             a.file_name, a.mime_type,
             t.user_id AS ticket_user_id, t.user_email AS ticket_user_email
      FROM support_ticket_attachments a
      LEFT JOIN support_tickets t ON t.id = a.ticket_id
      WHERE a.id::text = ${id}::text
      LIMIT 1
    `;
    const attachment = rows[0];
    if (!attachment) {
      return NextResponse.json(
        { error: "Pièce jointe introuvable." },
        { status: 404 }
      );
    }

    const userRows =
      await sql`SELECT email FROM users WHERE id::text = ${auth.identity.userId}::text LIMIT 1`;
    const email = String(userRows[0]?.email || "")
      .trim()
      .toLowerCase();

    const ownerOk =
      isAdminUser(email) ||
      String(attachment.uploader_id) === auth.identity.userId ||
      (email && String(attachment.uploader_email || "").toLowerCase() === email) ||
      (attachment.ticket_user_id &&
        String(attachment.ticket_user_id) === auth.identity.userId) ||
      (email &&
        String(attachment.ticket_user_email || "").toLowerCase() === email);
    if (!ownerOk) {
      return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
    }

    const parsed = findNodeForKey(
      String(attachment.file_key || ""),
      String(attachment.file_url || "")
    );
    if (!parsed) {
      return NextResponse.json(
        { error: "Stockage indisponible." },
        { status: 503 }
      );
    }

    const client = new AwsClient({
      accessKeyId: parsed.node.accessKeyId,
      region: parsed.node.region,
      secretAccessKey: parsed.node.secretAccessKey,
      service: "s3",
    });
    const objectUrl = `${parsed.node.endpoint}/${parsed.node.bucket}/${parsed.rawKey}`;
    const signed = await client.sign(objectUrl, { method: "GET" });
    const response = await fetch(signed.url, {
      headers: signed.headers,
      method: "GET",
      cache: "no-store",
    });
    if (response.status === 404) {
      return NextResponse.json(
        { error: "Fichier introuvable." },
        { status: 404 }
      );
    }
    if (!response.ok) {
      return NextResponse.json(
        { error: "Stockage indisponible." },
        { status: 503 }
      );
    }

    const contentType = resolveContentType(attachment.mime_type);
    const headers = new Headers({
      "Cache-Control": "private, no-store",
      "Content-Disposition": resolveDisposition(
        contentType,
        attachment.file_name
      ),
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
    });
    const length = response.headers.get("content-length");
    if (length) headers.set("Content-Length", length);
    return new Response(response.body, { headers });
  } catch (error) {
    console.error("support download error", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}
