import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { recordDeviceHeartbeat } from "@/lib/code/device-registry";

const heartbeatSchema = z.object({
  autoApproveMode: z.enum(["off", "auto", "yolo"]).optional(),
  cliVersion: z.string().trim().max(32).optional(),
  deviceId: z.string().uuid(),
  protocolVersion: z.number().int().min(1).max(100).optional(),
  serviceInstalled: z.boolean().optional(),
  status: z.enum(["online", "offline", "cli_open_only"]),
  tunnelUrl: z.string().trim().url().max(512).nullable().optional(),
});

/**
 * POST /api/code/devices/heartbeat
 * Présence throttlée (DEV-2) émise par le CLI / service local.
 */
export async function POST(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data;
    const parsed = heartbeatSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    const result = await recordDeviceHeartbeat({
      ...parsed.data,
      userId: auth.userId,
    });
    if (!result.ok) {
      return errorResponse("not_found", {
        message: result.message,
        status: 404,
      });
    }

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("POST /api/code/devices/heartbeat", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer la présence de l'appareil.",
    });
  }
}
