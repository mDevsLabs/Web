import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { recordMayAuditEvent } from "@/lib/may/audit";
import { assertComputerOperational } from "@/lib/may/computer/broker";
import { readWorkspaceFileBytesForUser } from "@/lib/may/computer/files";
import {
  resolveDownloadContentType,
  resolveDownloadDisposition,
} from "@/lib/storage/private-urls";

/**
 * GET /api/computer/files/[id]/download
 * Téléchargement sécurisé d'un fichier de l'espace VM partagé.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const tierResult = await resolveEffectiveUserTier(session.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }

  const guard = await assertComputerOperational({
    email: session.user.email ?? "",
    tier: tierResult.tier,
    userId: session.userId,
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
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return errorResponse("invalid_request", {
        message: "Identifiant de fichier invalide.",
      });
    }
    const readRes = await readWorkspaceFileBytesForUser({
      fileId: id,
      userId: session.userId,
    });
    if (!readRes.ok) {
      return errorResponse("not_found", { message: readRes.message });
    }

    const fileName = readRes.file.path.split("/").pop() || "fichier";
    const safeContentType = resolveDownloadContentType(readRes.file.mimeType);
    const disposition = resolveDownloadDisposition(safeContentType, fileName);

    await recordMayAuditEvent({
      action: "computer_file_download",
      detail: { fileId: readRes.file.id, path: readRes.file.path },
      userId: session.userId,
    });

    return new Response(Buffer.from(readRes.bytes), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": disposition.startsWith("inline")
          ? `attachment; filename="${fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}"`
          : disposition,
        "Content-Type": safeContentType,
        "X-Content-Type-Options": "nosniff",
      },
      status: 200,
    });
  } catch (error) {
    logError("GET /api/computer/files/[id]/download", error);
    return errorResponse("internal_error", {
      message: "Impossible de télécharger ce fichier pour le moment.",
    });
  }
}
