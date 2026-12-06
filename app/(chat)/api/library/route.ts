import { type NextRequest, NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import {
  deleteUserCloudFile,
  getUserCloudFiles,
  getUserCloudStorage,
  renameUserCloudFile,
  uploadUserCloudFile,
} from "@/lib/db/queries/storage";

// Aligné sur `app/(chat)/api/files/upload/route.ts`.
const MAX_LIBRARY_FILE_SIZE = 50 * 1024 * 1024;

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
    const [storage, files] = await Promise.all([
      getUserCloudStorage(userId, user.tier),
      getUserCloudFiles(userId),
    ]);

    return NextResponse.json({
      files,
      storage,
    });
  } catch (error) {
    logError("Erreur API Library GET", error);
    return errorResponse("internal_error", { message: "Erreur serveur." });
  }
}

export async function POST(req: NextRequest) {
  const token = await getMaiSessionToken();
  if (!token) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");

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
      return errorResponse("invalid_request", {
        details: { limit: MAX_LIBRARY_FILE_SIZE },
        message: `Le fichier dépasse la limite de ${Math.round(MAX_LIBRARY_FILE_SIZE / 1024 / 1024)} Mo.`,
      });
    }

    const auth = await requireUser(token);
    if (!auth) {
      return errorResponse("auth_required", { message: "Non authentifié." });
    }
    const { user, userId } = auth;

    const bytes = new Uint8Array(await file.arrayBuffer());
    const upload = await uploadUserCloudFile({
      bytes,
      declaredType: file.type,
      filename: file.name,
      maxFileBytes: MAX_LIBRARY_FILE_SIZE,
      userId,
      userTier: user.tier,
    });
    if (!upload.ok) {
      return NextResponse.json(upload.payload, {
        status: upload.payload.status,
      });
    }
    return NextResponse.json(upload.data);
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

  try {
    const body = await req.json();
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    const name = typeof body?.name === "string" ? body.name.trim() : "";

    if (!/^[0-9a-f-]{36}$/i.test(id) || !name || name.length > 255) {
      return errorResponse("invalid_request", {
        message: "L'identifiant et le nom du fichier sont requis.",
      });
    }

    const auth = await requireUser(token);
    if (!auth) {
      return errorResponse("auth_required", { message: "Non authentifié." });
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
