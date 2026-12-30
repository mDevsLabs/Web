import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { deleteMaySchedule, updateMaySchedule } from "@/lib/may/tasks";
import {
  HOURLY_ONLY_ERROR_MESSAGE,
  isFullHourDate,
} from "@/lib/planning/hourly-policy";

const patchSchema = z.object({
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  hour: z.number().int().min(0).max(23).optional(),
  instructions: z.string().trim().min(1).max(4000).optional(),
  kind: z.enum(["reminder", "watch", "background_task"]).optional(),
  minute: z.literal(0, { message: HOURLY_ONLY_ERROR_MESSAGE }).optional(),
  nextDueAt: z.string().datetime().optional(),
  notifyUrgent: z.boolean().optional(),
  recurrence: z
    .enum(["once", "hourly", "daily", "weekly", "monthly"])
    .optional(),
  status: z.enum(["active", "paused"]).optional(),
  timezone: z.string().max(64).optional(),
  title: z.string().trim().min(1).max(120).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }
  const { id } = await params;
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
    const parsed = patchSchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const nextDueDate = parsed.data.nextDueAt
      ? new Date(parsed.data.nextDueAt)
      : undefined;
    if (nextDueDate && !isFullHourDate(nextDueDate, parsed.data.timezone)) {
      return errorResponse("invalid_request", {
        message: HOURLY_ONLY_ERROR_MESSAGE,
      });
    }
    const updated = await updateMaySchedule({
      dayOfMonth: parsed.data.dayOfMonth,
      hour: parsed.data.hour,
      id,
      instructions: parsed.data.instructions,
      kind: parsed.data.kind,
      minute: 0,
      nextDueAt: nextDueDate,
      notifyUrgent: parsed.data.notifyUrgent,
      recurrence: parsed.data.recurrence,
      status: parsed.data.status,
      timezone: parsed.data.timezone,
      title: parsed.data.title,
      userId: access.context.userId,
    });
    if (!updated) {
      return errorResponse("not_found", {
        message: "Tâche planifiée introuvable.",
      });
    }
    return Response.json({ schedule: updated });
  } catch (error) {
    logError("PATCH /api/may/schedules/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de modifier cette tâche planifiée.",
    });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }
  const { id } = await params;
  try {
    const ok = await deleteMaySchedule({ id, userId: access.context.userId });
    if (!ok) {
      return errorResponse("not_found", {
        message: "Tâche planifiée introuvable.",
      });
    }
    return Response.json({ deleted: true });
  } catch (error) {
    logError("DELETE /api/may/schedules/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de supprimer cette tâche planifiée.",
    });
  }
}
