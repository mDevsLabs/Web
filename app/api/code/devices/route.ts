import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { requireCodeOrWebUser } from "@/lib/code/auth-dual";
import { MAX_DEVICES_PER_ACCOUNT } from "@/lib/code/bridge-config";
import { issueCliDeviceSession } from "@/lib/code/cli-session-service";
import {
  listUserCliDevices,
  registerOrUpdateCliDevice,
} from "@/lib/code/device-registry";
import { getCliBridgeFlags } from "@/lib/features/cli-bridge-flags";

const registerSchema = z.object({
  arch: z.string().trim().max(32).optional(),
  autoApproveMode: z.enum(["off", "auto", "yolo"]).optional(),
  availabilityMode: z.enum(["background_service", "cli_open_only"]).optional(),
  cliVersion: z.string().trim().min(1).max(32),
  cpuCount: z.number().int().min(1).max(256).optional(),
  name: z.string().trim().min(1).max(80),
  platform: z.string().trim().min(1).max(32),
  protocolVersion: z.number().int().min(1).max(100).optional(),
  publicKeyPem: z.string().trim().min(32).max(4096),
  serviceInstalled: z.boolean().optional(),
  totalRamMb: z.number().int().min(256).max(4_194_304).optional(),
  tunnelUrl: z.string().trim().url().max(512).nullable().optional(),
});

/**
 * GET /api/code/devices — Liste les appareils enregistrés du compte (Web ou CLI).
 */
export async function GET(request: Request) {
  const flags = getCliBridgeFlags();
  if (!flags["cli.devices"]) {
    return errorResponse("access_denied", {
      message: "Le registre d'appareils CLI est désactivé sur cette instance.",
      status: 403,
    });
  }

  const auth = await requireCodeOrWebUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const devices = await listUserCliDevices(auth.userId);
    return NextResponse.json(
      {
        devices,
        limit: MAX_DEVICES_PER_ACCOUNT,
        remoteControlEnabled: flags["cli.remoteControl"],
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/code/devices", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger la liste de vos appareils.",
    });
  }
}

/**
 * POST /api/code/devices — Enregistre ou rapproche un appareil au login CLI (CLI-D5, D24, D25).
 */
export async function POST(request: Request) {
  const flags = getCliBridgeFlags();
  if (!flags["cli.devices"]) {
    return errorResponse("access_denied", {
      message: "Le registre d'appareils CLI est désactivé sur cette instance.",
      status: 403,
    });
  }

  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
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
    const parsed = registerSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    const result = await registerOrUpdateCliDevice({
      ...parsed.data,
      userId: auth.userId,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          activeCount: result.activeCount,
          code: result.code,
          limit: result.limit,
          localModeAllowed: true,
          message: result.message,
          ok: false,
        },
        { headers: { "Cache-Control": "no-store" }, status: 409 }
      );
    }

    const session = await issueCliDeviceSession({
      deviceId: result.device.id,
      userId: auth.userId,
    });

    return NextResponse.json(
      {
        device: result.device,
        ok: true,
        reassociated: result.reassociated,
        ...(result.relaySecret ? { relaySecret: result.relaySecret } : {}),
        session: {
          expiresAt: session.expiresAt,
          refreshToken: session.refreshToken,
        },
      },
      { headers: { "Cache-Control": "no-store" }, status: 201 }
    );
  } catch (error) {
    logError("POST /api/code/devices", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer cet appareil.",
    });
  }
}
