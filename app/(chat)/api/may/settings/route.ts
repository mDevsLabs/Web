import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { recordMayAuditEvent } from "@/lib/may/audit";
import {
  MAY_DISPLAY_NAME_MAX_LENGTH,
  MAY_EMOJI_LEVELS,
  MAY_PROACTIVITY_LEVELS,
  MAY_REACTIONS_MODES,
  MAY_RESPONSE_LENGTHS,
  MAY_TONES,
} from "@/lib/may/contracts";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";
import {
  getOrCreateMaySettings,
  serializeMaySettings,
  updateMaySettings,
} from "@/lib/may/settings";

const putSettingsSchema = z.object({
  connectorAlertPrefs: z
    .object({
      calendar_conflict: z.boolean().optional(),
      github_pr_review_requested: z.boolean().optional(),
      github_workflow_failed: z.boolean().optional(),
      vercel_deploy_failed: z.boolean().optional(),
    })
    .optional(),
  connectorWriteCategories: z
    .object({
      github: z.boolean().optional(),
      google_calendar: z.boolean().optional(),
      google_drive: z.boolean().optional(),
      google_gmail: z.boolean().optional(),
      notion: z.boolean().optional(),
      vercel: z.boolean().optional(),
    })
    .optional(),
  displayName: z
    .string()
    .trim()
    .max(MAY_DISPLAY_NAME_MAX_LENGTH)
    .nullable()
    .optional(),
  emojiLevel: z.enum(MAY_EMOJI_LEVELS).optional(),
  mayReactionsMode: z.enum(MAY_REACTIONS_MODES).optional(),
  proactivityLevel: z.enum(MAY_PROACTIVITY_LEVELS).optional(),
  quotaAlertPercent: z.number().int().min(50).max(99).optional(),
  responseLength: z.enum(MAY_RESPONSE_LENGTHS).optional(),
  timezone: z.string().max(64).optional(),
  tone: z.enum(MAY_TONES).optional(),
  writeCategories: z
    .object({
      computer: z.boolean().optional(),
      documents: z.boolean().optional(),
      mcp: z.boolean().optional(),
      memory: z.boolean().optional(),
      plugins: z.boolean().optional(),
      reminders: z.boolean().optional(),
      skills: z.boolean().optional(),
    })
    .optional(),
});

export async function GET() {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const row = await getOrCreateMaySettings(access.context.userId);
    return Response.json(
      { settings: serializeMaySettings(row) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/may/settings", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger les réglages May.",
    });
  }
}

export async function PUT(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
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
    const parsed = putSettingsSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Réglages May invalides.",
      });
    }

    const updated = await updateMaySettings(access.context.userId, parsed.data);
    const dto = serializeMaySettings(updated);

    await recordMayAuditEvent({
      action: "settings_updated",
      detail: { keys: Object.keys(parsed.data) },
      userId: access.context.userId,
    });

    await publishMayRealtimeEvent(access.context.userId, {
      payload: { updatedAt: new Date().toISOString() },
      type: "settings_updated",
    });

    return Response.json({ ok: true, settings: dto });
  } catch (error) {
    logError("PUT /api/may/settings", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer les réglages May.",
    });
  }
}
