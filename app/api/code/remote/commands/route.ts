import { NextResponse } from "next/server";
import { fetchRemoteDeviceCommands } from "@/lib/agent/remote-device-executor";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { requireRemoteControlAccess } from "@/lib/code/remote-gate";

/**
 * GET /api/code/remote/commands?deviceId=...&directory=...
 * Liste les commandes slash disponibles sur l'appareil pour un dossier autorisé.
 */
export async function GET(request: Request) {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }

  const gate = await requireRemoteControlAccess({
    user: auth.user,
    userId: auth.userId,
  });
  if (!gate.allowed) {
    return gate.response;
  }

  const { searchParams } = new URL(request.url);
  const deviceId = searchParams.get("deviceId")?.trim() ?? "";
  const directory = searchParams.get("directory")?.trim() ?? "";

  if (!deviceId || !directory) {
    return errorResponse("invalid_request", {
      message: "Paramètres `deviceId` et `directory` requis.",
    });
  }

  try {
    const res = await fetchRemoteDeviceCommands({
      deviceId,
      directory,
      userId: auth.userId,
    });
    if (!res.ok) {
      return NextResponse.json(
        {
          code: res.code,
          commands: [],
          message: res.message,
          ok: false,
        },
        { headers: { "Cache-Control": "no-store" }, status: res.status }
      );
    }

    return NextResponse.json(
      {
        commands: res.data.commands ?? [],
        ok: true,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/code/remote/commands", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger les commandes de cet appareil.",
    });
  }
}
