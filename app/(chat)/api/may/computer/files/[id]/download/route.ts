import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { recordMayAuditEvent } from "@/lib/may/audit";
import { assertMayComputerOperational } from "@/lib/may/computer/broker";
import { readWorkspaceFileBytesForUser } from "@/lib/may/computer/files";
import {
  resolveDownloadContentType,
  resolveDownloadDisposition,
} from "@/lib/storage/private-urls";

/**
 * GET /api/may/computer/files/[id]/download
 * Téléchargement d'un fichier de l'espace utilisateur après vérification de
 * propriété et réanalyse de sécurité.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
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
    const { id } = await context.params;
    const readRes = await readWorkspaceFileBytesForUser({
      fileId: id,
      userId: access.context.userId,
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
      userId: access.context.userId,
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
    logError("GET /api/may/computer/files/[id]/download", error);
    return errorResponse("internal_error", {
      message: "Impossible de télécharger ce fichier pour le moment.",
    });
  }
}
