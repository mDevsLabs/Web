import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import {
  planGuardResponse,
  requireAuthenticatedTier,
} from "@/lib/auth/plan-guard";
import { planifierReveil } from "@/lib/cron/schedule";
import {
  deleteUserSearchAlert,
  getUserSearchAlertById,
  updateUserSearchAlert,
} from "@/lib/db/queries/search-alerts";
import { computeNextAlertRunAt } from "@/lib/search/alerts-logic";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const patchAlertSchema = z
  .object({
    enabled: z.boolean().optional(),
    frequency: z.enum(["daily", "weekly"]).optional(),
  })
  .strict();

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const userId = guard.user.id || guard.user.email;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return errorResponse("not_found", {
      message: "Veille introuvable.",
      status: 404,
    });
  }

  const existing = await getUserSearchAlertById(id, userId);
  if (!existing) {
    return errorResponse("not_found", {
      message: "Veille introuvable.",
      status: 404,
    });
  }

  const bodyResult = await readBoundedBody(request, 2048);
  if (!bodyResult.ok) {
    return errorResponse("invalid_request", {
      message: "Requête invalide.",
      status: 400,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("invalid_request", { message: "JSON invalide." });
  }

  const parsed = patchAlertSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const nextFrequency = parsed.data.frequency ?? existing.frequency;
  const nextEnabled = parsed.data.enabled ?? existing.enabled;
  const nextRunAt =
    nextEnabled && (!existing.enabled || parsed.data.frequency !== undefined)
      ? computeNextAlertRunAt({
          frequency: nextFrequency,
          timezone: existing.timezone,
        })
      : existing.nextRunAt;

  const updated = await updateUserSearchAlert({
    enabled: nextEnabled,
    frequency: nextFrequency,
    id,
    nextRunAt,
    pauseReason: nextEnabled ? null : existing.pauseReason,
    userId,
  });

  let scheduled = false;
  if (updated?.enabled) {
    const wake = await planifierReveil({
      deduplicationId: `mai-search-alert-${updated.id}-${nextRunAt.getTime()}`,
      echeance: nextRunAt,
      payload: { alertId: updated.id },
      route: "/api/cron/mai-search-alerts",
    });
    scheduled = wake.scheduled;
  }

  return NextResponse.json(
    { alert: updated, scheduled },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const userId = guard.user.id || guard.user.email;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return errorResponse("not_found", {
      message: "Veille introuvable.",
      status: 404,
    });
  }

  const deleted = await deleteUserSearchAlert(id, userId);
  if (!deleted) {
    return errorResponse("not_found", {
      message: "Veille introuvable.",
      status: 404,
    });
  }

  return NextResponse.json(
    { deleted: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}
