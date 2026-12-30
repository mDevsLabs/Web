import type { NeonQueryFunction } from "@neondatabase/serverless";
import { type NextRequest, NextResponse } from "next/server";
import {
  inspectSupportFile,
  SUPPORT_ATTACHMENT_LIMITS,
} from "@/app/(chat)/site/actions/support-utils";
import { readBoundedMultipart } from "@/lib/api/bounded-body";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { isAdminUser } from "@/lib/auth/admin-policy";
import { getHttpSql } from "@/lib/db/queries/connection";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { authenticateSession } from "@/lib/site/session-auth";
import { deleteStorageObject } from "@/lib/storage/private-files";
import { buildSupportAttachmentDownloadUrl } from "@/lib/storage/private-urls";
import { isTicketOwner } from "@/lib/support/core/mappers";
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

export async function POST(req: NextRequest) {
  const crossOrigin = refuserMutationCrossOrigin(req);
  if (crossOrigin) {
    return crossOrigin;
  }
  try {
    // Identité vérifiée côté serveur (session signée) avant toute lecture réseau
    const auth = await authenticateSession(req);
    if (!auth.ok) return auth.response;

    // Quota et cadence contrôlés AVANT toute lecture du corps multipart.
    const limited = await enforceApiRateLimit({
      action: "file_upload",
      request: req,
      userId: auth.identity.userId,
    });
    if (limited) {
      return limited;
    }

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

    const sql = getHttpSql() as unknown as NeonQueryFunction<false, false>;

    // Identité et rôle dérivés de la session + DB (pas du formulaire).
    // `to_jsonb` tolère l'absence de la colonne `role` sur une base non migrée.
    const userRows = await sql`
      SELECT email, username, to_jsonb(users)->>'role' AS role
      FROM users WHERE id::text = ${auth.identity.userId}::text LIMIT 1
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
    const isAdmin = isAdminUser({
      email: uploaderEmail,
      role: (userRows[0]?.role as string | null) ?? null,
      userId: uploaderId,
    });
    const uploaderRole = isAdmin ? "admin" : "user";

    // Nom fichier nettoyage + clé Z1
    const cleanOriginal =
      file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "fichier";
    const safeExt = EXTENSION_BY_CONTENT_TYPE[inspection.contentType] || "bin";
    const uuid = crypto.randomUUID();
    const keyFolder = ticketId
      ? `support/${ticketId}/${uploaderRole}`
      : `support/pending/${uploaderRole}`;
    const fileKey = `${keyFolder}/${uuid}.${safeExt}`;
    const reservationKey = `reserving:${uuid}`;

    if (getStorageNodes().length === 0) {
      return NextResponse.json(
        {
          error: "L'envoi de fichiers est momentanément indisponible.",
          success: false,
        },
        { status: 503 }
      );
    }

    // C-03 : réservation transactionnelle et conditionnelle AVANT l'upload.
    // Échec fermé si la table/colonne attendue manque (aucun catch silencieux).
    let reservedId: string;
    if (ticketId) {
      const tRows =
        await sql`SELECT id, user_id, user_email FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1`;
      if (tRows.length === 0)
        return NextResponse.json(
          { error: "Ticket introuvable.", success: false },
          { status: 404 }
        );
      const ownerOk =
        isAdmin ||
        isTicketOwner(tRows[0], {
          email: uploaderEmail,
          id: uploaderId,
          isAdmin,
          name: "",
          tier: "",
        });
      if (!ownerOk)
        return NextResponse.json(
          { error: "Non autorisé sur ce ticket.", success: false },
          { status: 403 }
        );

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
          {
            error: `Limite atteinte : ${SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET} fichiers maximum pour ${uploaderRole === "admin" ? "l'administrateur" : "l'utilisateur"} sur cette conversation.`,
            success: false,
          },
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
            error:
              "Trop de fichiers en attente de rattachement. Rattachez-les à une conversation ou réessayez plus tard.",
            success: false,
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
        console.error(
          "Échec de la libération de la réservation d'envoi support",
          cleanupErr
        );
      }
    };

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
      await releaseReservationRow();
      console.error("Échec du téléversement Z1", uploadRes.error);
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

    // Finalisation de la ligne réservée (support_ticket_attachments)
    try {
      const updated = await sql`
        UPDATE support_ticket_attachments
        SET file_url = ${objectUrl}, file_key = ${storedKey}
        WHERE id = ${reservedId}::uuid AND file_key = ${reservationKey}
        RETURNING id, ticket_id, file_url, file_key, file_name, file_size, mime_type, created_at
      `;
      if (updated.length === 0) {
        throw new Error("Réservation d'upload introuvable.");
      }
      const row = updated[0];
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
      // Rattachement impossible : libérer la réservation ET supprimer l'objet.
      console.error(
        "Échec de la finalisation de la pièce jointe en base",
        dbErr
      );
      await releaseReservationRow();
      await deleteStorageObject({ r2Key: storedKey, url: objectUrl }).catch(
        (cleanupError) =>
          console.error("support upload cleanup failed", cleanupError)
      );
      return NextResponse.json(
        {
          error: "Envoi impossible. Réessayez ou contactez le support.",
          success: false,
        },
        { status: 500 }
      );
    }
  } catch (err: any) {
    console.error("Erreur de téléversement du support", err);
    return NextResponse.json(
      { error: "Envoi impossible.", success: false },
      { status: 500 }
    );
  }
}
