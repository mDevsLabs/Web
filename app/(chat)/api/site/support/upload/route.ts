import { neon } from "@neondatabase/serverless";
import { type NextRequest, NextResponse } from "next/server";
import {
  inspectSupportFile,
  isAdminUser,
  SUPPORT_ATTACHMENT_LIMITS,
} from "@/app/(chat)/site/actions/support-utils";
import { readBoundedMultipart } from "@/lib/api/bounded-body";
import { authenticateSession } from "@/lib/site/session-auth";
import { deleteStorageObject } from "@/lib/storage/private-files";
import { buildSupportAttachmentDownloadUrl } from "@/lib/storage/private-urls";
import {
  getStorageNodes,
  selectStorageNode,
  uploadWithFallback,
} from "@/lib/vibe/server/api/backend/storage";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Extension canonique dérivée du type RÉELLEMENT détecté, pas du nom fourni.
const EXTENSION_BY_CONTENT_TYPE: Record<string, string> = {
  "application/pdf": "pdf",
  "image/gif": "gif",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "text/markdown": "md",
  "text/plain": "txt",
};

function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquante");
  return neon(url);
}

export async function POST(req: NextRequest) {
  try {
    // Identité vérifiée côté serveur (session signée) avant toute lecture réseau
    const auth = await authenticateSession(req);
    if (!auth.ok) return auth.response;

    // Garde anti-DoS : lecture stream bornée en octets (y compris en chunked sans Content-Length)
    const maxRequestSize =
      SUPPORT_ATTACHMENT_LIMITS.MAX_FILE_SIZE + 1024 * 1024; // marge multipart
    const lecture = await readBoundedMultipart(req, maxRequestSize);
    if (!lecture.ok) {
      if (lecture.reason === "too_large") {
        return NextResponse.json(
          { error: "Fichier trop volumineux (max 8 Mo).", success: false },
          { status: 413 }
        );
      }
      return NextResponse.json(
        { error: "Corps multipart invalide.", success: false },
        { status: 400 }
      );
    }

    const form = lecture.formData;
    const file = form.get("file") as File | null;
    const ticketIdRaw = (form.get("ticketId") as string | null)?.trim() || null;

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Fichier manquant.", success: false },
        { status: 400 }
      );
    }
    if (ticketIdRaw && !UUID_RE.test(ticketIdRaw)) {
      return NextResponse.json(
        { error: "ticketId invalide.", success: false },
        { status: 400 }
      );
    }
    const ticketId = ticketIdRaw;

    // Validation taille
    if (file.size === 0)
      return NextResponse.json(
        { error: "Fichier vide.", success: false },
        { status: 400 }
      );
    if (file.size > SUPPORT_ATTACHMENT_LIMITS.MAX_FILE_SIZE) {
      return NextResponse.json(
        {
          error: `Fichier trop volumineux (max 8 Mo). Taille reçue : ${(file.size / 1024 / 1024).toFixed(2)} Mo`,
          success: false,
        },
        { status: 413 }
      );
    }

    // Le `type` du navigateur n'est qu'une déclaration : les octets tranchent.
    // HTML/SVG/JS déguisés en image ou en PDF sont refusés ici, avant tout
    // dépôt sur le stockage.
    const bytes = new Uint8Array(await file.arrayBuffer());
    const inspection = inspectSupportFile({
      bytes,
      declaredType: file.type,
      fileName: file.name,
    });
    if (!inspection.ok) {
      return NextResponse.json(
        { error: inspection.error, success: false },
        { status: 415 }
      );
    }

    const sql = getSql();

    // Identité et rôle dérivés de la session + DB (pas du formulaire)
    const userRows = await sql`
      SELECT email, username FROM users WHERE id::text = ${auth.identity.userId}::text LIMIT 1
    `;
    const uploaderEmail = String(userRows[0]?.email || "")
      .trim()
      .toLowerCase();
    if (!uploaderEmail) {
      return NextResponse.json(
        { error: "Compte introuvable. Reconnectez-vous.", success: false },
        { status: 403 }
      );
    }
    const uploaderId = auth.identity.userId;
    const isAdmin = isAdminUser(uploaderEmail);
    const uploaderRole = isAdmin ? "admin" : "user";

    // Compteur 5 par rôle par ticket (si ticketId fourni)
    if (ticketId) {
      try {
        // Vérifier existence ticket
        const tRows =
          await sql`SELECT id, user_id, user_email FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1`;
        if (tRows.length === 0)
          return NextResponse.json(
            { error: "Ticket introuvable.", success: false },
            { status: 404 }
          );
        // Vérif accès : admin ou owner
        const ownerOk =
          isAdmin ||
          String(tRows[0].user_id) === uploaderId ||
          String(tRows[0].user_email || "").toLowerCase() === uploaderEmail;
        if (!ownerOk)
          return NextResponse.json(
            { error: "Non autorisé sur ce ticket.", success: false },
            { status: 403 }
          );

        const cntRows =
          await sql`SELECT COUNT(*) as cnt FROM support_ticket_attachments WHERE ticket_id = ${ticketId}::uuid AND uploader_role = ${uploaderRole}`;
        const cnt = Number.parseInt(cntRows[0]?.cnt || "0", 10);
        if (cnt >= SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET) {
          return NextResponse.json(
            {
              error: `Limite atteinte : ${SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET} fichiers maximum pour ${uploaderRole === "admin" ? "l'administrateur" : "l'utilisateur"} sur cette conversation (déjà ${cnt}).`,
              success: false,
            },
            { status: 413 }
          );
        }
      } catch (e: any) {
        // Table pas encore migrée : toléré. Toute autre erreur DB doit échouer (fail-closed).
        if (!String(e?.message || "").includes("does not exist")) {
          console.error("count error", e);
          throw e;
        }
      }
    } else {
      // Upload sans ticket : quota cumulé par utilisateur sur la fenêtre de
      // purge. C'est ce plafond — et non plus le nombre par ticket — qui
      // empêche de remplir le stockage avec des objets jamais rattachés.
      try {
        const pendingRows = await sql`
          SELECT COUNT(*)::int AS cnt, COALESCE(SUM(file_size), 0)::bigint AS bytes
          FROM support_ticket_attachments
          WHERE ticket_id IS NULL
            AND uploader_id = ${uploaderId}
            AND created_at > NOW() - INTERVAL '24 hours'
        `;
        const pendingCount = Number(pendingRows[0]?.cnt || 0);
        const pendingBytes = Number(pendingRows[0]?.bytes || 0);
        if (
          pendingCount >=
            SUPPORT_ATTACHMENT_LIMITS.MAX_PENDING_FILES_PER_USER ||
          pendingBytes + file.size >
            SUPPORT_ATTACHMENT_LIMITS.MAX_PENDING_BYTES_PER_USER
        ) {
          return NextResponse.json(
            {
              error:
                "Trop de fichiers en attente de rattachement. Rattachez-les à une conversation ou réessayez plus tard.",
              success: false,
            },
            { status: 429 }
          );
        }
      } catch (e: any) {
        if (!String(e?.message || "").includes("does not exist")) {
          console.error("pending quota error", e);
          throw e;
        }
      }
    }

    // Nom fichier nettoyage + clé Z1
    const cleanOriginal =
      file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "fichier";
    const safeExt = EXTENSION_BY_CONTENT_TYPE[inspection.contentType] || "bin";
    const uuid = crypto.randomUUID();
    const keyFolder = ticketId
      ? `support/${ticketId}/${uploaderRole}`
      : `support/pending/${uploaderRole}`;
    const fileKey = `${keyFolder}/${uuid}.${safeExt}`;
    if (getStorageNodes().length === 0) {
      return NextResponse.json(
        {
          error:
            "Le stockage de fichiers n'est pas configuré sur cette instance.",
          success: false,
        },
        { status: 503 }
      );
    }
    const primaryNode = selectStorageNode(
      `${uploaderId}-${file.name}-${Date.now()}`
    );

    // Aucune ACL publique : ces pièces jointes sont privées et ne sortent que
    // par le proxy authentifié (propriétaire du ticket ou admin).
    const uploadRes = await uploadWithFallback(primaryNode, fileKey, bytes, {
      contentDisposition: inspection.disposition,
      contentType: inspection.contentType,
    });
    if (!uploadRes.success) {
      console.error("Z1 upload failed", uploadRes.error);
      return NextResponse.json(
        {
          error: "Échec de l'upload vers le stockage. Réessayez plus tard.",
          success: false,
        },
        { status: 500 }
      );
    }

    const storedKey = `node-${uploadRes.activeNode.id}:${uploadRes.activeNode.bucket}:${fileKey}`;
    const objectUrl = uploadRes.publicUrl;

    // Insertion DB (support_ticket_attachments)
    try {
      let inserted: any[];
      if (ticketId) {
        inserted = await sql`
          INSERT INTO support_ticket_attachments (ticket_id, uploader_id, uploader_email, uploader_role, file_url, file_key, file_name, file_size, mime_type)
          VALUES (${ticketId}::uuid, ${uploaderId}, ${uploaderEmail}, ${uploaderRole}, ${objectUrl}, ${storedKey}, ${cleanOriginal}, ${file.size}, ${inspection.contentType})
          RETURNING id, ticket_id, file_url, file_key, file_name, file_size, mime_type, created_at
        `;
      } else {
        inserted = await sql`
          INSERT INTO support_ticket_attachments (ticket_id, uploader_id, uploader_email, uploader_role, file_url, file_key, file_name, file_size, mime_type)
          VALUES (NULL, ${uploaderId}, ${uploaderEmail}, ${uploaderRole}, ${objectUrl}, ${storedKey}, ${cleanOriginal}, ${file.size}, ${inspection.contentType})
          RETURNING id, ticket_id, file_url, file_key, file_name, file_size, mime_type, created_at
        `;
      }
      const row = inserted[0];
      // L'objet est privé : le client reçoit un lien proxy, jamais l'URL S3.
      const downloadUrl = buildSupportAttachmentDownloadUrl(String(row.id));
      return NextResponse.json({
        attachment: {
          file_key: row.file_key,
          file_name: row.file_name,
          file_size: row.file_size,
          file_url: downloadUrl,
          id: row.id,
          mime_type: row.mime_type,
          ticket_id: row.ticket_id,
        },
        fileKey: storedKey,
        success: true,
        url: downloadUrl,
      });
    } catch (dbErr: any) {
      // Rattachement impossible : l'objet déjà écrit doit disparaître, sinon
      // il resterait un orphelin privé, invisible et facturé.
      console.error("DB insert attachment failed", dbErr);
      await deleteStorageObject({ r2Key: storedKey, url: objectUrl }).catch(
        (cleanupError) =>
          console.error("support upload cleanup failed", cleanupError)
      );
      return NextResponse.json(
        {
          error:
            "Upload stocké mais rattachement impossible. Réessayez ou contactez le support.",
          success: false,
        },
        { status: 500 }
      );
    }
  } catch (err: any) {
    console.error("Support upload error", err);
    return NextResponse.json(
      { error: "Erreur serveur upload.", success: false },
      { status: 500 }
    );
  }
}
