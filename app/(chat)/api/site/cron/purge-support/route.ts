import { neon } from "@neondatabase/serverless";
import { AwsClient } from "aws4fetch";
import { type NextRequest, NextResponse } from "next/server";
import { timingSafeCompare } from "@/lib/security/timing";
import { SUPPORT_ATTACHMENT_LIMITS } from "@/lib/support/types";

function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquante");
  return neon(url);
}

function cleanUrl(url: string) {
  let c = (url || "").trim();
  if (c.endsWith("/")) c = c.slice(0, -1);
  return c;
}

interface StorageNode {
  accessKeyId: string;
  bucket: string;
  endpoint: string;
  id: number;
  publicUrl: string;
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
    const endpoint = cleanUrl(
      process.env[`S3_ENDPOINT_${i}`] ||
        process.env[`Z1_ENDPOINT_${i}`] ||
        baseEndpoint
    );
    const region =
      process.env[`S3_REGION_${i}`] ||
      process.env[`Z1_REGION_${i}`] ||
      baseRegion;
    const publicUrl =
      process.env[`S3_PUBLIC_URL_${i}`] || process.env[`Z1_PUBLIC_URL_${i}`]
        ? cleanUrl(
            process.env[`S3_PUBLIC_URL_${i}`] ||
              (process.env[`Z1_PUBLIC_URL_${i}`] as string)
          )
        : `${endpoint}/${bucket}`;
    if (bucket && accessKeyId && secretAccessKey) {
      nodes.push({
        accessKeyId,
        bucket,
        endpoint,
        id: i,
        publicUrl: publicUrl || `${endpoint}/${bucket}`,
        region,
        secretAccessKey,
      });
    }
  }
  if (nodes.length === 0 && baseAccessKey && baseSecretKey) {
    const b = process.env.S3_BUCKET || "mai-storage-1";
    nodes.push({
      accessKeyId: baseAccessKey,
      bucket: b,
      endpoint: baseEndpoint,
      id: 1,
      publicUrl: `${baseEndpoint}/${b}`,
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
  if (fileKey && fileKey.startsWith("node-")) {
    const parts = fileKey.split(":");
    if (parts.length >= 3) {
      const nodeId = Number.parseInt(parts[0].replace("node-", ""), 10);
      const found = nodes.find((n) => n.id === nodeId);
      if (found) return { node: found, rawKey: parts.slice(2).join(":") };
    }
  }
  for (const node of nodes) {
    if (fileKey && fileKey.startsWith(`${node.bucket}/`))
      return { node, rawKey: fileKey.slice(node.bucket.length + 1) };
    if (
      fileUrl &&
      (fileUrl.includes(`/${node.bucket}/`) ||
        fileUrl.includes(`://${node.bucket}.`))
    )
      return { node, rawKey: fileKey };
  }
  if (nodes[0]) return { node: nodes[0], rawKey: fileKey };
  return null;
}

async function deleteStoredObject(
  fileKey: string,
  fileUrl: string
): Promise<boolean> {
  if (fileKey.startsWith("reserving:")) return true;
  const parsed = findNodeForKey(fileKey, fileUrl);
  if (!parsed) return false;
  try {
    const client = new AwsClient({
      accessKeyId: parsed.node.accessKeyId,
      region: parsed.node.region,
      secretAccessKey: parsed.node.secretAccessKey,
      service: "s3",
    });
    const url = `${parsed.node.endpoint}/${parsed.node.bucket}/${parsed.rawKey}`;
    const res = await client.fetch(url, { method: "DELETE" });
    return res.ok || res.status === 204 || res.status === 404;
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  // Fail-closed : sans CRON_SECRET configuré, l'endpoint refuse tout appel.
  // Secret accepté uniquement en en-tête (Authorization: Bearer ou x-cron-secret), jamais en query string (loggée par les proxies).
  const cronSecret = process.env.CRON_SECRET;
  const authHeader =
    req.headers.get("authorization") || req.headers.get("x-cron-secret") || "";
  const provided = authHeader.replace(/^Bearer\s+/i, "").trim();

  if (!cronSecret || !provided || !timingSafeCompare(provided, cronSecret)) {
    return NextResponse.json(
      { error: "Non autorisé.", success: false },
      { status: 401 }
    );
  }

  try {
    const sql = getSql();

    // 1. Lister les fichiers à purger AVANT suppression (pour delete Z1)
    let fileKeys: Array<{ file_key: string; file_url: string }> = [];
    try {
      const rows: any[] = await sql`
        SELECT a.file_key, a.file_url FROM support_ticket_attachments a
        JOIN support_tickets t ON t.id = a.ticket_id
        WHERE t.updated_at < NOW() - INTERVAL '365 days'
      `;
      fileKeys = rows as Array<{ file_key: string; file_url: string }>;
    } catch (e: any) {
      if (!String(e?.message || "").includes("does not exist")) {
        console.error("purge list files error", e);
      }
    }

    // 2. Appeler la fonction SQL qui supprime les tickets (cascade)
    let deletedCount = 0;
    try {
      const res = await sql`SELECT purge_inactive_support_tickets() as deleted`;
      deletedCount = Number.parseInt(res[0]?.deleted || "0", 10);
    } catch (e: any) {
      // Fallback si fonction n'existe pas : DELETE direct
      if (String(e?.message || "").includes("does not exist")) {
        const res2 =
          await sql`DELETE FROM support_tickets WHERE updated_at < NOW() - INTERVAL '365 days' RETURNING id`;
        deletedCount = res2.length;
      } else {
        throw e;
      }
    }

    // 3. Purger Z1 Storage
    let purgedFiles = 0;
    let failedFiles = 0;
    for (const f of fileKeys) {
      if (await deleteStoredObject(f.file_key, f.file_url)) purgedFiles++;
      else failedFiles++;
    }

    // 4. Fichiers « pending » (upload sans ticket) jamais rattachés. La purge
    // historique ne joignait que les tickets existants : ces lignes
    // `ticket_id IS NULL` échappaient à toute collecte et restaient
    // indéfiniment sur le stockage.
    let pendingFiles: Array<{
      file_key: string;
      file_url: string;
      id: string;
    }> = [];
    try {
      const rows: any[] = await sql`
        SELECT id::text AS id, file_key, file_url FROM support_ticket_attachments
        WHERE ticket_id IS NULL
          AND created_at < NOW() - make_interval(hours => ${SUPPORT_ATTACHMENT_LIMITS.PENDING_TTL_HOURS})
      `;
      pendingFiles = rows as Array<{
        file_key: string;
        file_url: string;
        id: string;
      }>;
    } catch (e: any) {
      if (!String(e?.message || "").includes("does not exist")) {
        console.error("purge pending list error", e);
      }
    }

    let purgedPendingFiles = 0;
    let failedPendingFiles = 0;
    for (const f of pendingFiles) {
      // La ligne n'est supprimée qu'APRÈS la suppression effective de
      // l'objet : un échec storage laisse la trace pour un nouvel essai au
      // prochain tick (sinon l'objet devient orphelin et introuvable).
      if (!(await deleteStoredObject(f.file_key, f.file_url))) {
        failedPendingFiles++;
        continue;
      }
      try {
        await sql`DELETE FROM support_ticket_attachments WHERE id = ${f.id}::uuid`;
        purgedPendingFiles++;
      } catch (deleteError) {
        console.error("purge pending delete error", deleteError);
        failedPendingFiles++;
      }
    }
    const deletedPendingFiles = purgedPendingFiles;

    // 5. C-16 : Outbox durable des suppressions manuelles de tickets (idempotente).
    let tombstones: Array<{ file_key: string; file_url: string | null }> = [];
    try {
      const rows: any[] = await sql`
        SELECT file_key, file_url FROM support_storage_tombstones
        ORDER BY created_at ASC
        LIMIT 200
      `;
      tombstones = rows as Array<{ file_key: string; file_url: string | null }>;
    } catch (e: any) {
      if (!String(e?.message || "").includes("does not exist")) {
        console.error("purge tombstones list error", e);
      }
    }

    let purgedTombstones = 0;
    let failedTombstones = 0;
    for (const t of tombstones) {
      if (!(await deleteStoredObject(t.file_key, t.file_url ?? ""))) {
        failedTombstones++;
        continue;
      }
      try {
        await sql`DELETE FROM support_storage_tombstones WHERE file_key = ${t.file_key}`;
        purgedTombstones++;
      } catch (deleteError) {
        console.error("purge tombstone delete error", deleteError);
        failedTombstones++;
      }
    }

    return NextResponse.json({
      checkedAt: new Date().toISOString(),
      deletedPendingFiles,
      deletedTickets: deletedCount,
      failedFiles: failedFiles + failedPendingFiles + failedTombstones,
      purgedFiles: purgedFiles + purgedPendingFiles + purgedTombstones,
      purgedTombstones,
      success: true,
    });
  } catch (err: any) {
    console.error("purge-support error", err);
    return NextResponse.json(
      { error: "Erreur purge", success: false },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
