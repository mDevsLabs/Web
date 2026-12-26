import { type NextRequest, NextResponse } from "next/server";
import { logError } from "@/lib/api/error-response";
import { isResolvedAdminUser } from "@/lib/auth/admin-policy.server";
import {
  readIdentityCandidates,
  resolveReadIdentityVariants,
} from "@/lib/auth/identity-scope";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import * as connection from "@/lib/db/queries/connection";

async function resolvePrivateReadSql() {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (hasDbUrl && typeof connection.getHttpSql === "function") {
    return connection.getHttpSql() as unknown as NonNullable<
      ReturnType<typeof connection.getRawClient>
    >;
  }
  await connection.dbReady().catch(() => null);
  return connection.getRawClient();
}

import { getProjectAccess } from "@/lib/projects/access";
import { fetchStorageObject } from "@/lib/storage/private-files";
import {
  resolveDownloadContentType,
  resolveDownloadDisposition,
} from "@/lib/storage/private-urls";

/**
 * Proxy authentifié des fichiers privés (bibliothèque, fichiers de projets,
 * pièces jointes du support).
 *
 * POURQUOI CETTE ROUTE
 *
 * Les objets ne sont plus déposés en `public-read` : leur URL de stockage
 * n'est plus une autorisation. Toute lecture passe ici, où l'on vérifie la
 * session PUIS la propriété (compte, appartenance au projet, ticket support)
 * avant de streamer l'objet. La clé canonique reste en base et n'est jamais
 * renvoyée au client.
 *
 * Garde-fous de service : type issu d'une liste blanche (octet-stream sinon),
 * `Content-Disposition: attachment` hors images raster, `nosniff`, et
 * `Cache-Control: private, no-store` pour qu'aucun cache partagé ne conserve
 * le document après révocation d'accès.
 */

type CloudFileRow = {
  id: string;
  mime_type: string | null;
  original_name: string | null;
  r2_key: string | null;
  url: string | null;
  user_id: string;
};

type SupportAttachmentRow = {
  file_key: string | null;
  file_name: string | null;
  file_url: string | null;
  id: string;
  mime_type: string | null;
  ticket_user_email: string | null;
  ticket_user_id: string | null;
  uploader_email: string | null;
  uploader_id: string | null;
};

function normalize(value: string | null | undefined): string {
  return String(value || "")
    .trim()
    .toLowerCase();
}

async function isCloudFileOwner(params: {
  email: string | null;
  owner: string;
  userId: string;
}): Promise<boolean> {
  try {
    // L'ID canonique, et l'e-mail/pseudo SEULEMENT sous drapeau legacy. La
    // correspondance e-mail directe rouvrait le fichier à qui recevait
    // l'adresse après sa libération.
    const variants = await resolveReadIdentityVariants({
      email: params.email,
      userId: params.userId,
    });
    return variants.some(
      (candidate) => normalize(candidate) === normalize(params.owner)
    );
  } catch {
    return false;
  }
}

async function canReadCloudFile(params: {
  email: string | null;
  file: CloudFileRow;
  userId: string;
}): Promise<boolean> {
  if (
    await isCloudFileOwner({
      email: params.email,
      owner: params.file.user_id,
      userId: params.userId,
    })
  ) {
    return true;
  }

  const sql = await resolvePrivateReadSql();
  if (!sql) return false;
  try {
    const references = await sql<{ projectId: string }[]>`
      SELECT "projectId"::text AS "projectId"
      FROM "ProjectFile"
      WHERE "fileRef" = ${params.file.id}::text
    `;
    for (const reference of references) {
      const access = await getProjectAccess({
        projectId: reference.projectId,
        userEmail: params.email,
        userId: params.userId,
      });
      if (access) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

async function findSupportAttachment(
  attachmentId: string
): Promise<SupportAttachmentRow | null> {
  const sql = await resolvePrivateReadSql();
  if (!sql) return null;
  try {
    const rows = await sql<SupportAttachmentRow[]>`
      SELECT a.id::text AS id,
             a.uploader_id,
             a.uploader_email,
             a.file_key,
             a.file_url,
             a.file_name,
             a.mime_type,
             t.user_id AS ticket_user_id,
             t.user_email AS ticket_user_email
      FROM support_ticket_attachments a
      LEFT JOIN support_tickets t ON t.id = a.ticket_id
      WHERE a.id::text = ${attachmentId}::text
      LIMIT 1
    `;
    return rows[0] ?? null;
  } catch (error) {
    // Table pas encore migrée : on ne distingue pas « absent » de « cassé ».
    logError("Proxy privé : lecture pièce jointe support impossible", error);
    return null;
  }
}

async function canReadSupportAttachment(params: {
  attachment: SupportAttachmentRow;
  email: string | null;
  userId: string;
}): Promise<boolean> {
  const { attachment, email, userId } = params;
  if (await isResolvedAdminUser({ email, userId })) {
    return true;
  }
  const candidates = readIdentityCandidates({ email, userId }).map(normalize);
  const matches = (value: string | null) =>
    Boolean(value) && candidates.includes(normalize(value));

  if (matches(attachment.uploader_id)) return true;
  if (matches(attachment.uploader_email)) return true;
  if (!attachment.ticket_user_id && !attachment.ticket_user_email) {
    // Upload « pending » sans ticket : seul son auteur (ou l'admin) y accède.
    return false;
  }
  return (
    matches(attachment.ticket_user_id) || matches(attachment.ticket_user_email)
  );
}

async function streamObject(params: {
  fileName: string | null;
  mimeType: string | null;
  r2Key: string | null;
  url: string | null;
}): Promise<Response> {
  if (!params.r2Key) {
    return NextResponse.json(
      { error: "Le fichier n'a pas d'objet associé." },
      { status: 404 }
    );
  }

  const object = await fetchStorageObject({
    r2Key: params.r2Key,
    url: params.url,
  });
  if (!object.ok) {
    const status = object.error === "not_found" ? 404 : 503;
    return NextResponse.json(
      {
        error:
          status === 404
            ? "Fichier introuvable."
            : "Le stockage de fichiers est momentanément indisponible.",
      },
      { status }
    );
  }

  const contentType = resolveDownloadContentType(params.mimeType);
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Content-Disposition": resolveDownloadDisposition(
      contentType,
      params.fileName
    ),
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
  });
  if (object.contentLength !== null && object.contentLength >= 0) {
    headers.set("Content-Length", String(object.contentLength));
  }

  return new Response(object.body, { headers });
}

export async function GET(req: NextRequest) {
  const token = await getMaiSessionToken();
  if (!token) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  try {
    const auth = await requireUser(token);
    if (!auth) {
      return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const fileId = (searchParams.get("fileId") || "").trim();
    const attachmentId = (searchParams.get("attachmentId") || "").trim();
    if (!fileId && !attachmentId) {
      return NextResponse.json(
        { error: "Identifiant de fichier manquant." },
        { status: 400 }
      );
    }
    if (fileId && attachmentId) {
      return NextResponse.json(
        { error: "Un seul fichier par requête." },
        { status: 400 }
      );
    }

    const sql = await resolvePrivateReadSql();
    if (!sql) {
      return NextResponse.json(
        { error: "Service momentanément indisponible." },
        { status: 503 }
      );
    }

    if (fileId) {
      const rows = await sql<CloudFileRow[]>`
        SELECT id::text AS id,
               user_id,
               r2_key,
               url,
               mime_type,
               original_name
        FROM cloud_files
        WHERE id::text = ${fileId}::text
        LIMIT 1
      `;
      const file = rows[0];
      if (!file) {
        return NextResponse.json(
          { error: "Fichier introuvable." },
          { status: 404 }
        );
      }
      const allowed = await canReadCloudFile({
        email: auth.user.email,
        file,
        userId: auth.userId,
      });
      if (!allowed) {
        return NextResponse.json(
          { error: "Accès à ce fichier refusé." },
          { status: 403 }
        );
      }
      return streamObject({
        fileName: file.original_name,
        mimeType: file.mime_type,
        r2Key: file.r2_key,
        url: file.url,
      });
    }

    const attachment = await findSupportAttachment(attachmentId);
    if (!attachment) {
      return NextResponse.json(
        { error: "Pièce jointe introuvable." },
        { status: 404 }
      );
    }
    if (
      !(await canReadSupportAttachment({
        attachment,
        email: auth.user.email,
        userId: auth.userId,
      }))
    ) {
      return NextResponse.json(
        { error: "Accès à cette pièce jointe refusé." },
        { status: 403 }
      );
    }
    return streamObject({
      fileName: attachment.file_name,
      mimeType: attachment.mime_type,
      r2Key: attachment.file_key,
      url: attachment.file_url,
    });
  } catch (error) {
    logError("Erreur proxy fichier privé", error);
    return NextResponse.json(
      { error: "Le service est momentanément indisponible." },
      { status: 500 }
    );
  }
}
