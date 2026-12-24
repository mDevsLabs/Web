import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { requireCodeOrWebUser } from "@/lib/code/auth-dual";
import {
  addOrRequestDeviceRoot,
  approvePendingRootOnDevice,
  listUserCliDevices,
  revokeDeviceRoot,
} from "@/lib/code/device-registry";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const addRootSchema = z.object({
  label: z.string().trim().max(80).optional(),
  path: z.string().trim().min(1).max(1024),
});

const approveRootSchema = z.object({
  rootId: z.string().uuid(),
});

/**
 * GET /api/code/devices/[id]/roots — Liste les racines autorisées et demandes en attente.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireCodeOrWebUser(request);
  if (!auth.ok) {
    return auth.response;
  }
  const { id } = await context.params;
  const devices = await listUserCliDevices(auth.userId);
  const found = devices.find((d) => d.id === id);
  if (!found) {
    return errorResponse("not_found", {
      message: "Appareil introuvable ou révoqué.",
      status: 404,
    });
  }
  return NextResponse.json(
    { roots: found.roots },
    { headers: { "Cache-Control": "no-store" } }
  );
}

/**
 * POST /api/code/devices/[id]/roots
 * Depuis le CLI : approuve directement la racine autorisée (après contrôle denylist).
 * Depuis le Web : crée une demande `pending_device_approval` à valider sur l'appareil (CLI-D8).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireCodeOrWebUser(request);
  if (!auth.ok) {
    return auth.response;
  }
  if (auth.surface === "web") {
    const crossOrigin = refuserMutationCrossOrigin(request);
    if (crossOrigin) {
      return crossOrigin;
    }
  }
  const { id } = await context.params;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data;
    const parsed = addRootSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    const result = await addOrRequestDeviceRoot({
      deviceId: id,
      label: parsed.data.label,
      rawPath: parsed.data.path,
      surface: auth.surface,
      userId: auth.userId,
    });
    if (!result.ok) {
      return errorResponse("invalid_request", {
        message: result.message,
        status: result.status,
      });
    }

    return NextResponse.json(
      { ok: true, root: result.root },
      { headers: { "Cache-Control": "no-store" }, status: 201 }
    );
  } catch (error) {
    logError("POST /api/code/devices/[id]/roots", error);
    return errorResponse("internal_error", {
      message: "Impossible d'ajouter ce dossier autorisé.",
    });
  }
}

/**
 * PATCH /api/code/devices/[id]/roots
 * Valide une demande de racine venant du Web : strictement réservé à l'appareil (surface CLI).
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireCodeOrWebUser(request);
  if (!auth.ok) {
    return auth.response;
  }
  if (auth.surface !== "cli") {
    return errorResponse("access_denied", {
      message:
        "Une demande de dossier autorisé doit obligatoirement être validée localement sur l'appareil via « mai dossiers valider ».",
      status: 403,
    });
  }
  const { id } = await context.params;

  try {
    const bodyResult2 = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult2.ok) {
      return bodyResult2.response;
    }
    const raw = bodyResult2.data;
    const parsed = approveRootSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    const approved = await approvePendingRootOnDevice({
      deviceId: id,
      rootId: parsed.data.rootId,
      userId: auth.userId,
    });
    if (!approved) {
      return errorResponse("not_found", {
        message: "Demande de dossier introuvable.",
        status: 404,
      });
    }

    return NextResponse.json(
      { ok: true, root: approved },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("PATCH /api/code/devices/[id]/roots", error);
    return errorResponse("internal_error", {
      message: "Impossible de valider ce dossier autorisé.",
    });
  }
}

/**
 * DELETE /api/code/devices/[id]/roots?rootId=...
 * Retire une racine autorisée (CLI ou Web).
 */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireCodeOrWebUser(request);
  if (!auth.ok) {
    return auth.response;
  }
  if (auth.surface === "web") {
    const crossOrigin = refuserMutationCrossOrigin(request);
    if (crossOrigin) {
      return crossOrigin;
    }
  }
  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const rootId = searchParams.get("rootId")?.trim();
  if (!rootId) {
    return errorResponse("invalid_request", {
      message: "Identifiant de racine (`rootId`) requis.",
    });
  }

  try {
    const removed = await revokeDeviceRoot({
      deviceId: id,
      rootId,
      surface: auth.surface,
      userId: auth.userId,
    });
    if (!removed) {
      return errorResponse("not_found", {
        message: "Dossier autorisé introuvable.",
        status: 404,
      });
    }
    return NextResponse.json(
      { ok: true, revoked: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("DELETE /api/code/devices/[id]/roots", error);
    return errorResponse("internal_error", {
      message: "Impossible de retirer ce dossier autorisé.",
    });
  }
}
