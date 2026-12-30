import { extractDocument } from "@/lib/agent/tools/internal/extract";
import { readBoundedMultipart } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import {
  createProjectFile,
  deleteProjectFile,
  getProjectFileById,
  getProjectFiles,
} from "@/lib/db/queries";
import {
  deleteUserCloudFile,
  uploadUserCloudFile,
} from "@/lib/db/queries/storage";
import { ChatbotError } from "@/lib/errors";
import { getProjectAccess } from "@/lib/projects/access";
import {
  canDeleteProjectFile,
  canUploadProjectFile,
} from "@/lib/projects/permissions";
import { parseProjectUploadResponse } from "@/lib/projects/upload-contract";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { buildPrivateFileDownloadUrl } from "@/lib/storage/private-urls";

// Fichiers d'un Projet partagé : stockage cloud mAI (Neon / S3, même chemin
// que /api/library) — jamais Vercel Blob ici. Le
// texte est extrait à l'upload (pdf-parse/mammoth/Papa déjà présents) pour
// une injection bornée dans les conversations du projet.
const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 Mo
// Frontières et en-têtes du multipart, au-dessus de la taille utile du fichier.
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

const ALLOWED_CONTENT_TYPES = [
  "application/json",
  "application/pdf",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/csv",
  "text/markdown",
  "text/plain",
];

const BLOCKED_CONTENT_TYPES = new Set([
  "application/javascript",
  "application/xhtml+xml",
  "image/svg+xml",
  "text/html",
  "text/javascript",
]);

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function isExtractable(contentType: string, fileName: string): boolean {
  if (
    contentType.startsWith("text/") ||
    contentType === "application/json" ||
    contentType === "application/pdf" ||
    contentType === DOCX_MIME
  ) {
    return true;
  }
  return /\.(txt|md|markdown|csv|json|pdf|docx)$/i.test(fileName);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { user, userId } = session;
  const access = await getProjectAccess({
    projectId: id,
    userEmail: user.email,
    userId,
  });
  if (!access) {
    return new ChatbotError(
      "not_found:database",
      "Projet introuvable"
    ).toResponse();
  }
  const files = await getProjectFiles({ projectId: id });
  return Response.json({ files });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const { id } = await params;
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { user, userId } = session;

  const limited = await enforceApiRateLimit({
    action: "file_upload",
    request,
    userId,
  });
  if (limited) {
    return limited;
  }

  // Un membre peut contribuer au projet partagé avec ses propres fichiers.
  const access = await getProjectAccess({
    projectId: id,
    userEmail: user.email,
    userId,
  });
  if (!access) {
    return new ChatbotError(
      "not_found:database",
      "Projet introuvable"
    ).toResponse();
  }
  if (!canUploadProjectFile(access.role)) {
    return new ChatbotError(
      "forbidden:api",
      "Vous n'êtes pas membre de ce projet."
    ).toResponse();
  }

  try {
    // Le flux est borné avant parsing : `formData()` matérialisait tout le
    // corps, y compris en `Transfer-Encoding: chunked`.
    const lecture = await readBoundedMultipart(
      request,
      MAX_FILE_SIZE + MULTIPART_OVERHEAD_BYTES
    );
    if (!lecture.ok) {
      return errorResponse(
        lecture.reason === "too_large"
          ? "payload_too_large"
          : "invalid_request",
        {
          message:
            lecture.reason === "too_large"
              ? `Le fichier dépasse la limite de ${Math.round(MAX_FILE_SIZE / 1024 / 1024)} Mo.`
              : "Corps multipart invalide.",
        }
      );
    }
    const file = lecture.formData.get("file");
    if (!file || !(file instanceof File)) {
      return errorResponse("invalid_request", {
        message: "Aucun fichier fourni.",
      });
    }
    if (file.size > MAX_FILE_SIZE) {
      return errorResponse("payload_too_large");
    }
    const contentType = (file.type || "application/octet-stream")
      .split(";")[0]
      .trim()
      .toLowerCase();
    const allowed =
      !BLOCKED_CONTENT_TYPES.has(contentType) &&
      (ALLOWED_CONTENT_TYPES.includes(contentType) ||
        contentType === DOCX_MIME ||
        contentType.startsWith("image/") ||
        contentType.startsWith("text/"));
    if (!allowed) {
      return errorResponse("unsupported_media_type", {
        message: "Type de fichier non pris en charge.",
      });
    }

    // Les octets restent en mémoire : l'objet déposé est PRIVÉ, donc
    // l'extraction ne peut plus le relire par URL publique. On analyse le
    // buffer local, déjà borné par `MAX_FILE_SIZE`.
    const bytes = new Uint8Array(await file.arrayBuffer());

    const tierResult = await resolveEffectiveUserTier(user);
    if (!tierResult.ok) {
      return tierResult.response;
    }

    // Upload direct vers le stockage cloud mAI (Z1/S3 + Neon, compte du membre).
    const upload = await uploadUserCloudFile({
      bytes,
      declaredType: file.type,
      filename: file.name,
      maxFileBytes: MAX_FILE_SIZE,
      userId,
      userTier: tierResult.tier,
    });
    if (!upload.ok) {
      return Response.json(upload.payload, {
        status: upload.payload.status,
      });
    }

    // La réponse réelle de /cloud/upload est `{ file: { id, url } }`. Sans
    // cette validation, `url` et `id` étaient lus à la racine et valaient
    // `undefined` : la pièce jointe était enregistrée avec une URL vide.
    const uploadRef = parseProjectUploadResponse(upload.data);
    if (!uploadRef) {
      return errorResponse("upstream_error", {
        message:
          "Réponse d'upload incomplète : identifiant ou URL du fichier manquant.",
        status: 502,
      });
    }
    const storageUrl = uploadRef.url;
    const fileRef = uploadRef.id;

    // Extraction texte pour les documents (PDF/DOCX/CSV/texte) : cache borné
    // en base, injecté sous budget par la policy (lib/chat/project-files.ts).
    let extractionStatus: "pending" | "ready" | "unsupported" | "failed" =
      "unsupported";
    let extractedText: string | null = null;
    if (isExtractable(contentType, file.name)) {
      try {
        const extracted = await extractDocument({
          buffer: Buffer.from(bytes),
          contentType,
          maxChars: 100_000,
          url: file.name,
        });
        if (extracted.data?.text) {
          extractionStatus = "ready";
          extractedText = extracted.data.text;
        } else {
          extractionStatus = "failed";
        }
      } catch {
        extractionStatus = "failed";
      }
    }

    let created: Awaited<ReturnType<typeof createProjectFile>>;
    try {
      created = await createProjectFile({
        contentType,
        extractedText,
        extractionStatus,
        fileName: file.name,
        fileRef,
        fileSize: file.size,
        projectId: id,
        storageUrl,
        uploadedBy: userId,
      });
    } catch (persistError) {
      // L'objet est déjà stocké : si la persistance locale échoue, on tente de
      // le supprimer pour ne pas laisser un objet orphelin facturé au compte.
      try {
        await deleteUserCloudFile(fileRef, userId);
      } catch (cleanupError) {
        logError(
          "Erreur de nettoyage du téléversement de fichier du projet",
          cleanupError
        );
      }
      throw persistError;
    }
    if (!created) {
      return errorResponse("database_error", {
        message: "La pièce jointe n'a pas pu être enregistrée.",
      });
    }
    return Response.json({
      file: {
        ...created,
        storageUrl: created.fileRef
          ? buildPrivateFileDownloadUrl(created.fileRef)
          : created.storageUrl,
      },
    });
  } catch (error) {
    logError("Erreur de téléversement de fichier du projet", error);
    return errorResponse("internal_error", {
      message: "Impossible de traiter le fichier.",
    });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const { id } = await params;
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { user, userId } = session;
  const { searchParams } = new URL(request.url);
  const fileId = searchParams.get("fileId");
  if (!fileId) {
    return new ChatbotError(
      "bad_request:api",
      "fileId est requis."
    ).toResponse();
  }

  const access = await getProjectAccess({
    projectId: id,
    userEmail: user.email,
    userId,
  });
  if (!access) {
    return new ChatbotError(
      "not_found:database",
      "Projet introuvable"
    ).toResponse();
  }

  const file = await getProjectFileById({ id: fileId });
  if (!file || file.projectId !== id) {
    return new ChatbotError(
      "not_found:database",
      "Fichier introuvable"
    ).toResponse();
  }
  // Un fichier est supprimable par son auteur ou par le propriétaire du
  // projet — décision portée par la matrice de permissions, pas par l'UI.
  if (
    !canDeleteProjectFile({
      fileUploadedBy: file.uploadedBy,
      role: access.role,
      userId,
    })
  ) {
    return new ChatbotError(
      "forbidden:api",
      "Ce fichier ne peut pas être supprimé."
    ).toResponse();
  }

  try {
    // Le fichier appartient au compte de son UPLOADER, pas à celui qui le
    // supprime : le propriétaire du projet peut retirer le fichier d'un membre.
    // Utiliser l'identité du demandeur ne trouvait rien (`cloud_files.user_id`
    // différent), laissait l'objet distant orphelin et ne restituait pas le
    // quota de stockage au bon compte.
    const storageOwnerId = file.uploadedBy?.trim() || userId;
    if (file.fileRef) {
      // 404 / introuvable = déjà supprimé : c'est l'état voulu, pas une erreur.
      const remoteDelete = await deleteUserCloudFile(
        file.fileRef,
        storageOwnerId
      );
      if (!remoteDelete.success && !remoteDelete.notFound) {
        throw new Error(
          `Suppression cloud refusée : ${remoteDelete.error ?? "erreur inconnue"}`
        );
      }
    }
    await deleteProjectFile({ id: fileId });
    return Response.json({ success: true });
  } catch (error) {
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    logError("Erreur de suppression de fichier du projet", error);
    return new ChatbotError("bad_request:database").toResponse();
  }
}
