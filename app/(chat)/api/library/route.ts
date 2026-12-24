import { type NextRequest, NextResponse } from "next/server";
import { readBoundedBody, readBoundedMultipart } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import {
  deleteUserCloudFile,
  getUserCloudFiles,
  getUserCloudStorage,
  renameUserCloudFile,
  uploadUserCloudFile,
} from "@/lib/db/queries/storage";
import { buildPrivateFileDownloadUrl } from "@/lib/storage/private-urls";

// Aligné sur `app/(chat)/api/files/upload/route.ts`.
const MAX_LIBRARY_FILE_SIZE = 50 * 1024 * 1024;
// Frontières et en-têtes du multipart, au-dessus de la taille utile du fichier.
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;
// Un renommage ne porte qu'un UUID et un nom ≤ 255 caractères.
const LIBRARY_JSON_BODY_MAX_BYTES = 16 * 1024;

export async function GET() {
  const token = await getMaiSessionToken();
  if (!token) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }

  try {
    const auth = await requireUser(token);
    if (!auth) {
      return errorResponse("auth_required", { message: "Non authentifié." });
    }
    const { user, userId } = auth;
    const tierResult = await resolveEffectiveUserTier(user);
    if (!tierResult.ok) {
      return tierResult.response;
    }
    const [storage, files] = await Promise.all([
      getUserCloudStorage(userId, tierResult.tier),
      getUserCloudFiles(userId),
    ]);

    // Les objets sont privés : on n'expose jamais l'URL de stockage brute.
    // Le client reçoit un lien vers la route proxy, qui revérifie la session
    // et la propriété à chaque téléchargement.
    return NextResponse.json({
      files: files.map((file) => ({
        ...file,
        url: buildPrivateFileDownloadUrl(file.id),
      })),
      storage,
    });
  } catch (error) {
    logError("Erreur API Library GET", error);
    return errorResponse("internal_error", {
      message: "Le service est momentanément indisponible.",
    });
  }
}

export async function POST(req: NextRequest) {
  const token = await getMaiSessionToken();
  if (!token) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }

  // L'identité est tranchée AVANT toute lecture du corps : la simple présence
  // d'un cookie ne doit pas faire matérialiser un multipart arbitrary.
  const auth = await requireUser(token);
  if (!auth) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }
  const { user, userId } = auth;

  try {
    // Le flux est borné avant parsing, y compris en `Transfer-Encoding: chunked`.
    const lecture = await readBoundedMultipart(
      req,
      MAX_LIBRARY_FILE_SIZE + MULTIPART_OVERHEAD_BYTES
    );
    if (!lecture.ok) {
      return errorResponse(
        lecture.reason === "too_large"
          ? "payload_too_large"
          : "invalid_request",
        {
          message:
            lecture.reason === "too_large"
              ? `Le fichier dépasse la limite de ${Math.round(MAX_LIBRARY_FILE_SIZE / 1024 / 1024)} Mo.`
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

    // `/api/files/upload` plafonne à 50 Mo par fichier ; cette route ne le
    // faisait pas et laissait le corps entier transiter en mémoire avant d'être
    // relayé. Même limite, donc même comportement entre les deux chemins
    // d'envoi de fichier.
    if (file.size > MAX_LIBRARY_FILE_SIZE) {
      return errorResponse("payload_too_large", {
        details: { limit: MAX_LIBRARY_FILE_SIZE },
        message: `Le fichier dépasse la limite de ${Math.round(MAX_LIBRARY_FILE_SIZE / 1024 / 1024)} Mo.`,
      });
    }

    const tierResult = await resolveEffectiveUserTier(user);
    if (!tierResult.ok) {
      return tierResult.response;
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const upload = await uploadUserCloudFile({
      bytes,
      declaredType: file.type,
      filename: file.name,
      maxFileBytes: MAX_LIBRARY_FILE_SIZE,
      userId,
      userTier: tierResult.tier,
    });
    if (!upload.ok) {
      return NextResponse.json(upload.payload, {
        status: upload.payload.status,
      });
    }
    return NextResponse.json({
      ...upload.data,
      file: {
        ...upload.data.file,
        url: buildPrivateFileDownloadUrl(upload.data.file.id),
      },
    });
  } catch (error) {
    logError("Erreur API Library POST", error);
    return errorResponse("internal_error", {
      message: "Erreur lors de l'upload.",
    });
  }
}

export async function DELETE(req: NextRequest) {
  const token = await getMaiSessionToken();
  if (!token) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }

  const { searchParams } = new URL(req.url);
  const fileId = searchParams.get("id");

  if (!fileId) {
    return errorResponse("invalid_request", {
      message: "L'identifiant du fichier est requis.",
    });
  }

  try {
    const auth = await requireUser(token);
    if (!auth) {
      return errorResponse("auth_required", { message: "Non authentifié." });
    }
    const result = await deleteUserCloudFile(fileId, auth.userId);
    if (!result.success) {
      const code = result.notFound
        ? "not_found"
        : result.retryable
          ? "upstream_error"
          : "internal_error";
      return errorResponse(code, {
        message: result.error || "Erreur lors de la suppression.",
      });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    logError("Erreur API Library DELETE", error);
    return errorResponse("internal_error", {
      message: "Erreur lors de la suppression.",
    });
  }
}

export async function PATCH(req: NextRequest) {
  const token = await getMaiSessionToken();
  if (!token) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }

  const auth = await requireUser(token);
  if (!auth) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }

  try {
    const lecture = await readBoundedBody(req, LIBRARY_JSON_BODY_MAX_BYTES);
    if (!lecture.ok) {
      return errorResponse(
        lecture.reason === "too_large"
          ? "payload_too_large"
          : "invalid_request",
        { message: "Corps JSON invalide ou trop volumineux." }
      );
    }
    const body: unknown = JSON.parse(lecture.text);
    const id =
      typeof (body as { id?: unknown })?.id === "string"
        ? (body as { id: string }).id.trim()
        : "";
    const name =
      typeof (body as { name?: unknown })?.name === "string"
        ? (body as { name: string }).name.trim()
        : "";

    if (!/^[0-9a-f-]{36}$/i.test(id) || !name || name.length > 255) {
      return errorResponse("invalid_request", {
        message: "L'identifiant et le nom du fichier sont requis.",
      });
    }

    const ok = await renameUserCloudFile(id, auth.userId, name);
    if (!ok) {
      // Aucune ligne modifiée : le fichier n'existe pas pour ce compte.
      return errorResponse("not_found", {
        message: "Fichier introuvable. Le nom n'a pas été modifié.",
      });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    logError("Erreur API Library PATCH", error);
    return errorResponse("internal_error", {
      message: "Impossible de renommer le fichier.",
    });
  }
}
