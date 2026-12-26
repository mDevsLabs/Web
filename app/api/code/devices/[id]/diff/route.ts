import { NextResponse } from "next/server";
import { fetchRemoteGitDiff } from "@/lib/agent/remote-device-executor";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { requireRemoteControlAccess } from "@/lib/code/remote-gate";

/**
 * GET /api/code/devices/[id]/diff?directory=...
 * Lit le diff Git en lecture seule sur un dossier autorisé de l'appareil.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }

  const gate = await requireRemoteControlAccess({
    requireLiveView: true,
    user: auth.user,
    userId: auth.userId,
  });
  if (!gate.allowed) {
    return gate.response;
  }

  const { id: deviceId } = await context.params;
  const { searchParams } = new URL(request.url);
  const directory = searchParams.get("directory")?.trim() ?? "";

  if (!directory) {
    return errorResponse("invalid_request", {
      message: "Paramètre `directory` requis.",
    });
  }

  try {
    const res = await fetchRemoteGitDiff({
      deviceId,
      directory,
      userId: auth.userId,
    });
    if (!res.ok) {
      return NextResponse.json(
        { code: res.code, message: res.message, ok: false },
        { headers: { "Cache-Control": "no-store" }, status: res.status }
      );
    }
    return NextResponse.json(res.data, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/code/devices/[id]/diff", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger les différences Git de cet appareil.",
    });
  }
}
