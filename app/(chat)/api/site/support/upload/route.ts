import { neon } from "@neondatabase/serverless";
import { type NextRequest, NextResponse } from "next/server";
import {
  isAdminUser,
  isAllowedSupportMime,
  SUPPORT_ATTACHMENT_LIMITS,
} from "@/app/(chat)/site/actions/support-utils";
import { authenticateSession } from "@/lib/site/session-auth";
import {
  getStorageNodes,
  selectStorageNode,
  uploadWithFallback,
} from "@/lib/vibe/server/api/backend/storage";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquante");
  return neon(url);
}

export async function POST(req: NextRequest) {
  try {
    // Garde anti-DoS : refuse avant de bufferiser le body (le plafond file.size seul arrive trop tard)
    const contentLength = Number.parseInt(
      req.headers.get("content-length") || "0",
      10
    );
    const maxRequestSize =
      SUPPORT_ATTACHMENT_LIMITS.MAX_FILE_SIZE + 1024 * 1024; // marge multipart
    if (Number.isFinite(contentLength) && contentLength > maxRequestSize) {
      return NextResponse.json(
        { error: "Fichier trop volumineux (max 8 Mo).", success: false },
        { status: 413 }
      );
    }

    // Identité vérifiée côté serveur (session signée) — jamais depuis le formulaire
    const auth = await authenticateSession(req);
    if (!auth.ok) return auth.response;

    const form = await req.formData();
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

    // Validation MIME / extension (allowlist stricte, SVG/HTML refusés)
    const mime = file.type || "";
    if (!isAllowedSupportMime(mime, file.name)) {
      return NextResponse.json(
        {
          error: `Type de fichier non autorisé (${mime || "inconnu"}). Autorisés : images, .txt, .md uniquement.`,
          success: false,
        },
        { status: 400 }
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
    }

    // Nom fichier nettoyage + clé Z1
    const cleanOriginal =
      file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "fichier";
    const ext =
      (cleanOriginal.split(".").pop() || "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "") || "bin";
    const uuid = crypto.randomUUID();
    const safeExt = ext.slice(0, 10);
    const keyFolder = ticketId
      ? `support/${ticketId}/${uploaderRole}`
      : `support/pending/${uploaderRole}`;
    const fileKey = `${keyFolder}/${uuid}.${safeExt}`;
    const arrayBuffer = await file.arrayBuffer();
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

    const uploadRes = await uploadWithFallback(
      primaryNode,
      fileKey,
      arrayBuffer,
      {
        acl: "public-read",
        contentType: mime || "application/octet-stream",
      }
    );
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
    const publicUrl = uploadRes.publicUrl;

    // Insertion DB (support_ticket_attachments)
    try {
      let inserted: any[];
      if (ticketId) {
        inserted = await sql`
          INSERT INTO support_ticket_attachments (ticket_id, uploader_id, uploader_email, uploader_role, file_url, file_key, file_name, file_size, mime_type)
          VALUES (${ticketId}::uuid, ${uploaderId}, ${uploaderEmail}, ${uploaderRole}, ${publicUrl}, ${storedKey}, ${cleanOriginal}, ${file.size}, ${mime || "application/octet-stream"})
          RETURNING id, ticket_id, file_url, file_key, file_name, file_size, mime_type, created_at
        `;
      } else {
        inserted = await sql`
          INSERT INTO support_ticket_attachments (ticket_id, uploader_id, uploader_email, uploader_role, file_url, file_key, file_name, file_size, mime_type)
          VALUES (NULL, ${uploaderId}, ${uploaderEmail}, ${uploaderRole}, ${publicUrl}, ${storedKey}, ${cleanOriginal}, ${file.size}, ${mime || "application/octet-stream"})
          RETURNING id, ticket_id, file_url, file_key, file_name, file_size, mime_type, created_at
        `;
      }
      const row = inserted[0];
      return NextResponse.json({
        attachment: {
          file_key: row.file_key,
          file_name: row.file_name,
          file_size: row.file_size,
          file_url: row.file_url,
          id: row.id,
          mime_type: row.mime_type,
          ticket_id: row.ticket_id,
        },
        fileKey: storedKey,
        success: true,
        url: publicUrl,
      });
    } catch (dbErr: any) {
      // Rattachage impossible : le fichier ne doit pas rester orphelin en prétendant un succès
      console.error("DB insert attachment failed", dbErr);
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
