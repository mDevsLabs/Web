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
  listUserCliDevices,
  revokeCliDevice,
  updateCliDeviceSettings,
} from "@/lib/code/device-registry";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const patchSchema = z.object({
  availabilityMode: z.enum(["background_service", "cli_open_only"]).optional(),
  name: z.string().trim().min(1).max(80).optional(),
});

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
    { device: found },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(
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
    const parsed = patchSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    const updated = await updateCliDeviceSettings({
      ...parsed.data,
      deviceId: id,
      surface: auth.surface,
      userId: auth.userId,
    });
    if (!updated) {
      return errorResponse("not_found", {
        message: "Appareil introuvable ou révoqué.",
        status: 404,
      });
    }

    return NextResponse.json(
      { device: updated, ok: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("PATCH /api/code/devices/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de mettre à jour cet appareil.",
    });
  }
}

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

  try {
    const revoked = await revokeCliDevice({
      deviceId: id,
      surface: auth.surface,
      userId: auth.userId,
    });
    if (!revoked) {
      return errorResponse("not_found", {
        message: "Appareil introuvable ou déjà révoqué.",
        status: 404,
      });
    }
    return NextResponse.json(
      { ok: true, revoked: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("DELETE /api/code/devices/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de révoquer cet appareil.",
    });
  }
}
