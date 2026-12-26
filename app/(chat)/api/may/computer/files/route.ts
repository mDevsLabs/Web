import { readBoundedMultipart } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import {
  assertMayComputerAccess,
  assertMayComputerOperational,
} from "@/lib/may/computer/broker";
import {
  getMaxComputerFileBytes,
  listUserWorkspaceFiles,
  writeValidatedFileToWorkspace,
} from "@/lib/may/computer/files";

const MULTIPART_OVERHEAD_BYTES = 256 * 1024;

/**
 * GET /api/may/computer/files
 * Liste en lecture seule des fichiers de l'espace ordinateur (expiration J+7).
 */
export async function GET() {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }

  const guard = await assertMayComputerAccess({
    email: access.context.email,
    tier: access.context.tier,
    userId: access.context.userId,
  });
  if (!guard.allowed && guard.code !== "vm_unavailable") {
    return errorResponse("access_denied", {
      message: guard.message,
      status: 403,
    });
  }

  try {
    const files = await listUserWorkspaceFiles(access.context.userId);
    return Response.json(
      { files },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/may/computer/files", error);
    return errorResponse("internal_error", {
      message: "Impossible de lister les fichiers de l'ordinateur.",
    });
  }
}

/**
 * POST /api/may/computer/files
 * Envoi d'un petit fichier par l'utilisateur, analysé et validé avant entrée
 * dans l'espace VM (exécutables strictement refusés).
 */
export async function POST(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }

  const guard = await assertMayComputerOperational({
    email: access.context.email,
    tier: access.context.tier,
    userId: access.context.userId,
  });
  if (!guard.allowed) {
    return errorResponse(
      guard.code === "vm_unavailable" ? "service_unavailable" : "access_denied",
      {
        message: guard.message,
        status: guard.code === "vm_unavailable" ? 503 : 403,
      }
    );
  }

  try {
    const maxBytes = getMaxComputerFileBytes();
    const lecture = await readBoundedMultipart(
      request,
      maxBytes + MULTIPART_OVERHEAD_BYTES
    );
    if (!lecture.ok) {
      return errorResponse(
        lecture.reason === "too_large"
          ? "payload_too_large"
          : "invalid_request",
        {
          message:
            lecture.reason === "too_large"
              ? `Le fichier dépasse la taille maximale de ${Math.round(maxBytes / 1024 / 1024)} Mo.`
              : "Requête d'envoi invalide.",
        }
      );
    }

    const file = lecture.formData.get("file");
    if (!file || !(file instanceof File)) {
      return errorResponse("invalid_request", {
        message: "Aucun fichier fourni.",
      });
    }

    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const safeName =
      file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "fichier";
    const relPath =
      typeof lecture.formData.get("path") === "string" &&
      String(lecture.formData.get("path")).trim()
        ? String(lecture.formData.get("path")).trim()
        : `uploads/${safeName}`;

    const res = await writeValidatedFileToWorkspace({
      bytes: rawBytes,
      declaredMimeType: file.type,
      enforceSmallLimit: true,
      origin: "uploaded_by_user",
      path: relPath,
      userId: access.context.userId,
    });

    if (!res.ok) {
      return errorResponse("invalid_request", { message: res.message });
    }

    return Response.json({ file: res.file }, { status: 201 });
  } catch (error) {
    logError("POST /api/may/computer/files", error);
    return errorResponse("internal_error", {
      message: "Impossible d'envoyer ce fichier vers l'ordinateur.",
    });
  }
}
