import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { remoteDeviceExecutor } from "@/lib/agent/remote-device-executor";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { requireRemoteControlAccess } from "@/lib/code/remote-gate";
import { dbReady } from "@/lib/db/queries/connection";
import { chat } from "@/lib/db/schema";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const startRunSchema = z.object({
  chatId: z.string().uuid(),
  prompt: z.string().trim().min(1).max(20_000),
});

/**
 * POST /api/code/remote/runs
 * Démarre un run Agent ou Plan sur l'appareil figé de la conversation (RUN-3 / RUN-4).
 * Protégé côté serveur : forfait payant Plus/Pro/Max + feature flag + isolation compte.
 */
export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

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
    const parsed = startRunSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    const db = await dbReady();
    const [conv] = await db
      .select()
      .from(chat)
      .where(and(eq(chat.id, parsed.data.chatId), eq(chat.userId, auth.userId)))
      .limit(1);

    if (!conv) {
      return errorResponse("not_found", {
        message: "Conversation introuvable.",
        status: 404,
      });
    }
    if (conv.mode !== "agent" && conv.mode !== "plan") {
      return errorResponse("invalid_request", {
        message:
          "Seuls les modes Agent et Plan peuvent s'exécuter sur un appareil distant.",
        status: 400,
      });
    }
    if (
      conv.executionTarget !== "device" ||
      !conv.executionDeviceId ||
      !conv.executionDirectory
    ) {
      return errorResponse("invalid_request", {
        message:
          "Cette conversation est figée sur le Cloud : créez une nouvelle conversation sur un appareil pour exécuter en local.",
        status: 400,
      });
    }

    const result = await remoteDeviceExecutor.startRun({
      chatId: conv.id,
      deviceId: conv.executionDeviceId,
      directory: conv.executionDirectory,
      mode: conv.mode,
      prompt: parsed.data.prompt,
      userId: auth.userId,
    });

    if (!result.ok) {
      const status =
        result.errorCode === "device_offline" ||
        result.errorCode === "tunnel_unavailable"
          ? 503
          : result.errorCode === "path_forbidden" ||
              result.errorCode === "root_required"
            ? 403
            : result.errorCode === "protocol_incompatible"
              ? 426
              : 400;
      return NextResponse.json(
        {
          canForkToCloud:
            result.errorCode === "device_offline" ||
            result.errorCode === "tunnel_unavailable",
          code: result.errorCode,
          message: result.message,
          ok: false,
        },
        { headers: { "Cache-Control": "no-store" }, status }
      );
    }

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
      status: 201,
    });
  } catch (error) {
    logError("POST /api/code/remote/runs", error);
    return errorResponse("internal_error", {
      message: "Impossible de démarrer le run sur l'appareil.",
    });
  }
}
