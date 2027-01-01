import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { createMaySchedule, listMaySchedules } from "@/lib/may/tasks";
import {
  HOURLY_ONLY_ERROR_MESSAGE,
  isFullHourDate,
} from "@/lib/planning/hourly-policy";

const createSchema = z.object({
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  hour: z.number().int().min(0).max(23).default(9),
  instructions: z.string().trim().min(1).max(4000),
  kind: z.enum(["reminder", "watch", "background_task"]).default("watch"),
  minute: z
    .literal(0, { message: HOURLY_ONLY_ERROR_MESSAGE })
    .optional()
    .default(0),
  notifyUrgent: z.boolean().optional().default(false),
  recurrence: z
    .enum(["once", "hourly", "daily", "weekly", "monthly"])
    .default("daily"),
  runAt: z.string().datetime().optional(),
  timezone: z.string().max(64).optional(),
  title: z.string().trim().min(1).max(120),
});

export async function GET() {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }
  try {
    const schedules = await listMaySchedules(access.context.userId);
    return Response.json(
      { schedules },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/may/schedules", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger les tâches planifiées de May.",
    });
  }
}

export async function POST(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD,
      {
        fallbackOnInvalidJson: {},
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = createSchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const runAtDate = parsed.data.runAt ? new Date(parsed.data.runAt) : null;
    if (runAtDate && !isFullHourDate(runAtDate, parsed.data.timezone)) {
      return errorResponse("invalid_request", {
        message: HOURLY_ONLY_ERROR_MESSAGE,
      });
    }
    const created = await createMaySchedule({
      dayOfMonth: parsed.data.dayOfMonth ?? null,
      hour: parsed.data.hour,
      instructions: parsed.data.instructions,
      kind: parsed.data.kind,
      minute: 0,
      notifyUrgent: parsed.data.notifyUrgent,
      recurrence: parsed.data.recurrence,
      runAt: runAtDate,
      timezone: parsed.data.timezone,
      title: parsed.data.title,
      userId: access.context.userId,
    });
    return Response.json({ schedule: created }, { status: 201 });
  } catch (error) {
    logError("POST /api/may/schedules", error);
    return errorResponse("internal_error", {
      message: "Impossible de créer cette tâche planifiée.",
    });
  }
}
