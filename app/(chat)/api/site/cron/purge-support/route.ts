import { neon } from "@neondatabase/serverless";
import { type NextRequest, NextResponse } from "next/server";
import { authorizeCronRequestAsync } from "@/lib/security/cron-auth";
import { SUPPORT_ATTACHMENT_LIMITS } from "@/lib/support/types";
import {
  buildS3Client,
  findStorageNodeForRecord,
} from "@/lib/vibe/server/api/backend/storage/helpers";

function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquante");
  return neon(url);
}

async function deleteStoredObject(
  fileKey: string,
  fileUrl: string
): Promise<boolean> {
  if (fileKey.startsWith("reserving:")) return true;
  const parsed = findStorageNodeForRecord(fileKey, fileUrl);
  if (!parsed?.node) return false;
  try {
    const client = await buildS3Client(parsed.node);
    const url = `${parsed.node.endpoint}/${parsed.node.bucket}/${parsed.rawKey}`;
    const res = await client.fetch(url, { method: "DELETE" });
    return res.ok || res.status === 204 || res.status === 404;
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  // Fail-closed : valide Upstash-Signature (QStash) ou CRON_SECRET par en-tête.
  const decision = await authorizeCronRequestAsync(req);
  if (!decision.ok) {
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

    // 3. Purger Z1 Storage. En cas d'échec après la suppression en cascade des
    // tickets, enregistrer un tombstone durable pour éviter les objets orphelins.
    let purgedFiles = 0;
    let failedFiles = 0;
    for (const f of fileKeys) {
      if (await deleteStoredObject(f.file_key, f.file_url)) {
        purgedFiles++;
      } else {
        failedFiles++;
        try {
          await sql`
            INSERT INTO support_storage_tombstones (file_key, file_url)
            VALUES (${f.file_key}, ${f.file_url || null})
            ON CONFLICT (file_key) DO NOTHING
          `;
        } catch (tombstoneError) {
          console.error("purge tombstone insert error", tombstoneError);
        }
      }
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
