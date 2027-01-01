import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { planifierReveil } from "@/lib/cron/schedule";
import {
  observeWakeScheduleResult,
  type WakeObservation,
} from "@/lib/cron/wake-observer";
import {
  deleteScheduledMessage,
  getAgentById,
  getScheduledMessageById,
  updateScheduledMessage,
} from "@/lib/db/queries";
import { requireOwnedPlanningChat } from "@/lib/planning/chat-access";
import {
  HOURLY_ONLY_ERROR_MESSAGE,
  isFullHourDate,
} from "@/lib/planning/hourly-policy";
import {
  isValidIANATimezone,
  type MonthlyPolicy,
} from "@/lib/planning/recurrence";
import { SCHEDULE_TOOL_MODES } from "@/lib/planning/tool-mode";
import { buildNullableCustomInstructionsSchema } from "@/lib/plans/custom-instructions";

// customInstructions est borné par le forfait de l'utilisateur : le schéma
// est construit après résolution de la session (voir PATCH).
const buildPatchSchema = (tier?: string | null) =>
  z.object({
    agentId: z.string().uuid().nullable().optional(),
    chatId: z.string().uuid().nullable().optional(),
    cloudFileUrls: z.array(z.string()).optional(),
    createMode: z.enum(["new_chat", "existing_chat"]).optional(),
    customInstructions: buildNullableCustomInstructionsSchema(tier),
    dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
    // Obsolète : accepté pour compat, plus lu par l'exécuteur.
    enabledTools: z.array(z.string()).optional(),
    hour: z.number().int().min(0).max(23).nullable().optional(),
    minute: z
      .literal(0, { message: HOURLY_ONLY_ERROR_MESSAGE })
      .nullable()
      .optional(),
    modelId: z.string().min(1).optional(),
    monthlyPolicy: z.enum(["clamp", "report", "skip"]).optional(),
    prompt: z.string().min(1).max(5000).optional(),
    recurrence: z
      .enum(["none", "hourly", "daily", "weekly", "monthly"])
      .optional(),
    scheduledAt: z.string().datetime().optional(),
    status: z
      .enum(["pending", "processing", "completed", "failed", "cancelled"])
      .optional(),
    temperature: z.number().min(0).max(2).nullable().optional(),
    // Récurrence calendaire (migration 0046), mêmes règles qu'à la création :
    // fuseau IANA contrôlé, jamais deviné.
    timezone: z
      .string()
      .max(64)
      .refine(isValidIANATimezone, {
        message:
          "Fuseau horaire invalide (nom IANA attendu, ex. Europe/Paris).",
      })
      .nullable()
      .optional(),
    title: z.string().min(1).max(100).optional(),
    toolMode: z.enum(SCHEDULE_TOOL_MODES).optional(),
  });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required", { message: "Non autorisé." });
  }

  const { id } = await params;
  const { userId } = session;
  const message = await getScheduledMessageById({ id, userId });

  if (!message) {
    return errorResponse("not_found", {
      message: "Message planifié introuvable.",
    });
  }

  return NextResponse.json(message);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required", { message: "Non autorisé." });
  }

  const { id } = await params;
  const { user, userId } = session;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.RICH_CONTENT
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const tierResult = await resolveEffectiveUserTier(user);
    if (!tierResult.ok) {
      return tierResult.response;
    }
    const parsed = buildPatchSchema(tierResult.tier).parse(json);

    const existing = await getScheduledMessageById({ id, userId });
    if (!existing) {
      return errorResponse("not_found", {
        message: "Message planifié introuvable.",
      });
    }

    if (
      (parsed.createMode === "existing_chat" ||
        existing.createMode === "existing_chat") &&
      !parsed.chatId &&
      !existing.chatId
    ) {
      return errorResponse("invalid_request", {
        message:
          "Une planification existante doit garder une conversation valide.",
      });
    }

    const targetChatIds = [existing.chatId, parsed.chatId].filter(
      (chatId): chatId is string =>
        typeof chatId === "string" && chatId.length > 0
    );
    for (const chatId of new Set(targetChatIds)) {
      const access = await requireOwnedPlanningChat({ chatId, user });
      if (access.response) {
        return access.response;
      }
    }

    if (parsed.agentId) {
      const ownedAgent = await getAgentById({
        id: parsed.agentId,
        userId,
      });
      if (!ownedAgent) {
        return errorResponse("not_found", {
          message: "Modèle d'agent introuvable.",
        });
      }
    }

    // Une planification terminée, échouée ou annulée qui est modifiée (ou
    // réactivée) doit repartir en "pending" pour être de nouveau exécutée.
    const terminalStatuses = ["cancelled", "completed", "failed"];
    const effectiveStatus =
      parsed.status ??
      (terminalStatuses.includes(existing.status) ? "pending" : undefined);
    const isReset =
      effectiveStatus === "pending" && existing.status !== "pending";

    const effectiveTimezone =
      parsed.timezone === undefined ? existing.timezone : parsed.timezone;
    if (parsed.scheduledAt) {
      const nextScheduled = new Date(parsed.scheduledAt);
      if (
        Number.isNaN(nextScheduled.getTime()) ||
        !isFullHourDate(nextScheduled, effectiveTimezone)
      ) {
        return errorResponse("invalid_request", {
          message: HOURLY_ONLY_ERROR_MESSAGE,
        });
      }
    }

    const updated = await updateScheduledMessage({
      agentId: parsed.agentId,
      chatId: parsed.chatId,
      cloudFileUrls: parsed.cloudFileUrls,
      createMode: parsed.createMode,
      customInstructions: parsed.customInstructions,
      enabledTools: parsed.enabledTools,
      id,
      // Réactivation : on efface la trace de l'exécution précédente
      ...(isReset
        ? { executedAt: null, lastError: null, resultChatId: null }
        : {}),
      dayOfMonth:
        parsed.dayOfMonth === undefined ? undefined : parsed.dayOfMonth,
      hour: parsed.hour === undefined ? undefined : parsed.hour,
      minute: parsed.minute === undefined ? undefined : parsed.minute,
      modelId: parsed.modelId,
      monthlyPolicy:
        (parsed.monthlyPolicy as MonthlyPolicy | undefined) ?? undefined,
      prompt: parsed.prompt,
      recurrence: parsed.recurrence,
      scheduledAt: parsed.scheduledAt
        ? new Date(parsed.scheduledAt)
        : undefined,
      status: effectiveStatus,
      temperature: parsed.temperature,
      timezone: parsed.timezone ?? undefined,
      title: parsed.title,
      toolMode: parsed.toolMode,
      userId,
    });

    if (!updated) {
      return errorResponse("not_found", {
        message: "Message planifié introuvable ou échec de la mise à jour.",
      });
    }

    let wake: WakeObservation = { wakeScheduled: false };
    if (updated.status === "pending" && updated.scheduledAt) {
      const nextDate = new Date(updated.scheduledAt);
      const wakeResult = await planifierReveil({
        deduplicationId: `planning-${updated.id}-${nextDate.getTime()}`,
        echeance: nextDate,
        payload: { scheduledMessageId: updated.id },
        route: "/api/cron/planning",
      });
      wake = observeWakeScheduleResult(wakeResult, {
        entityId: updated.id,
        kind: "planning",
        route: "/api/cron/planning",
      });
    }

    return NextResponse.json({ ...updated, ...wake });
  } catch (error: unknown) {
    if (error instanceof z.ZodError) {
      const issues = error.issues
        .map((e) => `${e.path.join(".") || "champ"}: ${e.message}`)
        .join(" • ");
      return errorResponse("invalid_request", {
        message: `Données invalides : ${issues}`,
      });
    }
    logError("Erreur mise à jour message planifié", error);
    return errorResponse("internal_error", {
      message: "Erreur lors de la mise à jour du message planifié.",
    });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required", { message: "Non autorisé." });
  }

  const { id } = await params;
  const success = await deleteScheduledMessage({ id, userId: session.userId });
  if (!success) {
    return errorResponse("not_found", { message: "Message introuvable." });
  }

  return NextResponse.json({ success: true });
}
