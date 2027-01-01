import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { remoteDeviceExecutor } from "@/lib/agent/remote-device-executor";
import { fetchModelsForUser } from "@/lib/ai/models.server";
import { getModelCapabilitiesFor } from "@/lib/ai/registry";
import { resolveReasoningEffort } from "@/lib/ai/registry/capabilities";
import { REASONING_LEVELS } from "@/lib/ai/registry/reasoning";
import { isModelAllowedForTier } from "@/lib/ai/registry/tiers";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { syncConversationEventsBatch } from "@/lib/code/conversation-sync";
import { requireRemoteControlAccess } from "@/lib/code/remote-gate";
import { dbReady } from "@/lib/db/queries/connection";
import { chat } from "@/lib/db/schema";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const formAnswerValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.array(z.string()),
]);

const actionSchema = z.object({
  action: z.discriminatedUnion("type", [
    z.object({
      modelId: z.string().trim().min(1).max(160).optional(),
      reasoningLevel: z.enum(REASONING_LEVELS).nullable().optional(),
      text: z.string().trim().min(1).max(20_000),
      type: z.literal("message"),
    }),
    z.object({
      modelId: z.string().trim().min(1).max(160).optional(),
      name: z.string().trim().min(1).max(100),
      reasoningLevel: z.enum(REASONING_LEVELS).nullable().optional(),
      text: z.string().trim().max(10_000).default(""),
      type: z.literal("command"),
    }),
    z.object({
      modelId: z.string().trim().min(1).max(160),
      reasoningLevel: z.enum(REASONING_LEVELS).nullable().optional(),
      type: z.literal("switch_model"),
    }),
    z.object({
      mode: z.enum(["agent", "plan"]),
      type: z.literal("switch_mode"),
    }),
    z.object({
      approvalId: z.string().trim().min(1).max(128),
      scope: z.enum(["once", "session_tool_type"]).optional(),
      type: z.literal("approve"),
    }),
    z.object({
      approvalId: z.string().trim().min(1).max(128),
      reason: z.string().trim().max(400).optional(),
      type: z.literal("deny"),
    }),
    z.object({
      answer: z.record(z.string(), formAnswerValueSchema),
      formId: z.string().trim().min(1).max(128),
      type: z.literal("form_reply"),
    }),
    z.object({
      formId: z.string().trim().min(1).max(128),
      message: z.string().trim().max(400).optional(),
      type: z.literal("form_cancel"),
    }),
    z.object({ type: z.literal("stop") }),
    z.object({
      forceOnConflict: z.boolean().optional(),
      type: z.literal("revert_last_run"),
    }),
  ]),
  chatId: z.string().uuid(),
  skipPersistUserMessage: z.boolean().optional(),
});

/**
 * POST /api/code/remote/runs/[id]/action
 * Contrôle distant autorisé : envoyer un message de suivi, exécuter une
 * commande slash CLI, changer le modèle/effort, approuver/refuser une
 * permission, répondre à un formulaire interactif, arrêter le run ou annuler
 * le dernier run entier depuis son checkpoint.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id: runId } = await context.params;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = actionSchema.safeParse(bodyResult.data);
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

    if (conv?.executionTarget !== "device" || !conv.executionDeviceId) {
      return errorResponse("not_found", {
        message: "Conversation distante introuvable.",
        status: 404,
      });
    }

    let action = parsed.data.action;

    // Validation serveur du modèle sur toute action susceptible de le modifier.
    if (
      (action.type === "switch_model" ||
        action.type === "message" ||
        action.type === "command") &&
      action.modelId
    ) {
      const userModels = await fetchModelsForUser({
        apiKey: null,
        userId: auth.userId,
      });
      const cleanRequested = action.modelId
        .replace(/^mai\//i, "")
        .toLowerCase();
      const matched = userModels.find(
        (m) => m.id.toLowerCase() === cleanRequested
      );
      if (
        !matched ||
        !isModelAllowedForTier(matched.id, gate.tier, {
          fournisseur: matched.fournisseur,
          isFree: matched.isFree,
        })
      ) {
        return errorResponse("invalid_request", {
          message:
            "Ce modèle n'est pas autorisé ou indisponible pour votre forfait.",
          status: 403,
        });
      }
      const caps = getModelCapabilitiesFor(matched.id, userModels);
      const resolved = resolveReasoningEffort({
        capabilities: caps,
        preferred: action.reasoningLevel ?? undefined,
      });
      action = {
        ...action,
        modelId: matched.id,
        reasoningLevel: resolved.effort,
      };
    }

    const result = await remoteDeviceExecutor.performAction({
      action,
      chatId: conv.id,
      deviceId: conv.executionDeviceId,
      runId,
      userId: auth.userId,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          code: result.errorCode,
          conflictFiles: result.conflictFiles,
          message: result.message,
          ok: false,
        },
        {
          headers: { "Cache-Control": "no-store" },
          status:
            result.errorCode === "device_offline" ||
            result.errorCode === "tunnel_unavailable"
              ? 503
              : 400,
        }
      );
    }

    // Persiste les messages et commandes de suivi dans la conversation Web.
    let userMessage:
      | {
          createdAt: string;
          id: string;
          parts: Array<{ text: string; type: "text" }>;
          role: "user";
        }
      | undefined;
    if (
      !parsed.data.skipPersistUserMessage &&
      (action.type === "message" || action.type === "command")
    ) {
      const userText =
        action.type === "message"
          ? action.text
          : `/${action.name}${action.text ? ` ${action.text}` : ""}`;
      userMessage = {
        createdAt: new Date().toISOString(),
        id: randomUUID(),
        parts: [{ text: userText, type: "text" }],
        role: "user",
      };
      await syncConversationEventsBatch({
        chatId: conv.id,
        deviceId: conv.executionDeviceId,
        messages: [userMessage],
        userId: auth.userId,
      }).catch(() => undefined);
    }

    if (action.type === "switch_mode") {
      await db
        .update(chat)
        .set({ mode: action.mode })
        .where(and(eq(chat.id, conv.id), eq(chat.userId, auth.userId)))
        .catch(() => undefined);
    }

    return NextResponse.json(
      { ...result, ...(userMessage ? { userMessage } : {}) },
      {
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    logError("POST /api/code/remote/runs/[id]/action", error);
    return errorResponse("internal_error", {
      message: "Impossible d'exécuter l'action distante demandée.",
    });
  }
}
