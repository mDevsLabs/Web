import { z } from "zod";
import { scheduleMutationSchema } from "@/lib/agent/contracts";
import { nextOccurrenceFromRule } from "@/lib/agent/scheduler/occurrence";
import { resolveOnceDueAt } from "@/lib/agent/scheduler/once";
import {
  BODY_LIMITS,
  payloadTooLargeResponse,
  readBoundedJson,
} from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";
import { enforceChatRateLimit } from "@/lib/chat/auth";
import { planifierReveil } from "@/lib/cron/schedule";
import {
  observeWakeScheduleResult,
  type WakeObservation,
} from "@/lib/cron/wake-observer";
import {
  getAgentScheduleById,
  listOccurrencesByScheduleId,
  mutateAgentSchedule,
} from "@/lib/db/agent-foundation-queries";
import { getProjectAccess } from "@/lib/projects/access";

// Mutation d'une tâche planifiée : pause, reprise, modification, suppression
// logique — toutes protégées par la révision optimiste. Une modification de
// la règle ou du fuseau recalcule la prochaine échéance depuis la règle et le
// fuseau. Les runs passés restent consultables même après suppression.

const patchSchema = z.object({
  expectedRevision: z.number().int().min(0),
  mutation: scheduleMutationSchema,
});

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required");
  }
  const userId = user.id || user.email;

  const schedule = await getAgentScheduleById({ id, userId });
  if (!schedule || schedule.status === "deleted") {
    return errorResponse("not_found", {
      message: "Tâche planifiée introuvable.",
    });
  }

  const occurrences = await listOccurrencesByScheduleId({ scheduleId: id });
  return Response.json(
    { occurrences, schedule },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required");
  }
  const userId = user.id || user.email;
  await enforceChatRateLimit(request, userId);

  let body: unknown;
  try {
    const bodyResult = await readBoundedJson(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      if (bodyResult.reason === "too_large") {
        return payloadTooLargeResponse();
      }
      throw new SyntaxError("Corps JSON invalide.");
    }
    body = bodyResult.data;
  } catch {
    return errorResponse("invalid_request", { message: "Requête invalide." });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const existing = await getAgentScheduleById({ id, userId });
  if (!existing || existing.status === "deleted") {
    return errorResponse("not_found", {
      message: "Tâche planifiée introuvable.",
    });
  }

  const { expectedRevision, mutation } = parsed.data;

  // Modification : validation d'accès au projet (R-04a, fail-closed, même
  // réponse que la création pour éviter tout oracle d'existence) puis recalcul
  // de la prochaine échéance si la règle change.
  let patch: Record<string, unknown> = {};
  if (mutation.action === "update") {
    if (mutation.patch.projectId) {
      const projectAccess = await getProjectAccess({
        projectId: mutation.patch.projectId,
        userEmail: user.email,
        userId,
      });
      if (!projectAccess) {
        return errorResponse("not_found", { message: "Projet introuvable." });
      }
    }
    patch = { ...mutation.patch };
    if (mutation.patch.rule || mutation.patch.timezone) {
      const rule = mutation.patch.rule ?? existing.rule;
      const timezone = mutation.patch.timezone ?? existing.timezone;
      const once =
        rule.kind === "once" ? resolveOnceDueAt({ rule, timezone }) : null;
      const nextDue =
        rule.kind === "once"
          ? once?.ok
            ? once.dueAt
            : null
          : nextOccurrenceFromRule(rule, timezone, new Date());
      if (once && !once.ok) {
        return errorResponse("invalid_request", {
          message: once.error,
        });
      }
      if (nextDue) {
        patch.nextDueAt = nextDue;
      }
    }
  }

  const applied = await mutateAgentSchedule({
    expectedRevision,
    id,
    mutation:
      mutation.action === "update"
        ? { action: "update", patch: patch as typeof mutation.patch }
        : mutation,
    userId,
  });

  if (!applied) {
    return errorResponse("conflict", {
      message: "La tâche a été modifiée entre-temps. Rechargez et réessayez.",
    });
  }

  const updated = await getAgentScheduleById({ id, userId });
  let wake: WakeObservation = { wakeScheduled: false };
  if (updated && updated.status === "active" && updated.nextDueAt) {
    const dueDate = new Date(updated.nextDueAt);
    const wakeResult = await planifierReveil({
      deduplicationId: `agent-${updated.id}-${dueDate.getTime()}`,
      echeance: dueDate,
      payload: { scheduleId: updated.id },
      route: "/api/cron/agent",
    });
    wake = observeWakeScheduleResult(wakeResult, {
      entityId: updated.id,
      kind: "agent_schedule",
      route: "/api/cron/agent",
    });
  }
  return Response.json({ schedule: updated, ...wake });
}
