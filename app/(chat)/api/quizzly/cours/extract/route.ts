import { NextResponse } from "next/server";
import { readBoundedMultipart } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import {
  planGuardResponse,
  requireAuthenticatedTier,
} from "@/lib/auth/plan-guard";
import { MAX_COURSE_UPLOAD_BYTES } from "@/lib/quizzly/import-course-pure";
import { extractCourseDocumentForPreview } from "@/lib/quizzly/user-quiz-queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * Extrait le texte d'un document PDF/DOCX/TXT de cours pour prévisualisation
 * éditable avant génération du quiz Quizzly (bornes anti-bombe appliquées).
 */
export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }

  const multipart = await readBoundedMultipart(
    request,
    MAX_COURSE_UPLOAD_BYTES + 256 * 1024
  );
  if (!multipart.ok) {
    return errorResponse("invalid_request", {
      message:
        multipart.reason === "too_large"
          ? "Le document dépasse la taille maximale autorisée (8 Mo)."
          : "Impossible de lire le document importé.",
      status: multipart.reason === "too_large" ? 413 : 400,
    });
  }

  const file = multipart.formData.get("file");
  if (!(file instanceof File)) {
    return errorResponse("invalid_request", {
      message: "Fichier manquant (champ `file`).",
      status: 400,
    });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const extracted = await extractCourseDocumentForPreview({
    bytes,
    filename: file.name || "cours.txt",
    mimeType: file.type || "application/octet-stream",
  });

  if (!extracted.ok) {
    return errorResponse("invalid_request", {
      message: extracted.message,
      status: extracted.status,
    });
  }

  return NextResponse.json(extracted, {
    headers: { "Cache-Control": "no-store" },
  });
}
