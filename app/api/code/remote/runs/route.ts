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

const startRunSchema = z
  .object({
    chatId: z.string().uuid(),
    command: z
      .object({
        name: z.string().trim().min(1).max(100),
        text: z.string().trim().max(10_000).default(""),
      })
      .optional(),
    modelId: z.string().trim().min(1).max(160).optional(),
    prompt: z.string().trim().max(20_000).optional(),
    reasoningLevel: z.enum(REASONING_LEVELS).nullable().optional(),
    skipPersistUserMessage: z.boolean().optional(),
  })
  .refine(
    (data) => Boolean(data.prompt?.trim() || data.command?.name?.trim()),
    { message: "Un message ou une commande est requis." }
  );

/**
 * POST /api/code/remote/runs
 * Démarre un run Agent ou Plan sur l'appareil figé de la conversation.
 * Protégé côté serveur : forfait payant Plus/Pro/Max, validation du modèle
 * contre le catalogue/forfait et persistance immédiate du message utilisateur.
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
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = startRunSchema.safeParse(bodyResult.data);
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

    let validatedModelId: string | undefined;
    let effectiveReasoningLevel: string | null | undefined =
      parsed.data.reasoningLevel;
    if (parsed.data.modelId) {
      const userModels = await fetchModelsForUser({
        apiKey: null,
        userId: auth.userId,
      });
      const cleanRequested = parsed.data.modelId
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
      validatedModelId = matched.id;
      // Recadrage serveur impératif sur les niveaux réellement acceptés par le
      // modèle : empêche d'envoyer un variant inexistant (ex. `max` sur un
      // modèle qui n'expose que `high/medium/low` ou aucun palier).
      const caps = getModelCapabilitiesFor(matched.id, userModels);
      const resolved = resolveReasoningEffort({
        capabilities: caps,
        preferred: parsed.data.reasoningLevel ?? undefined,
      });
      effectiveReasoningLevel = resolved.effort;
    }

    const effectivePrompt =
      parsed.data.prompt?.trim() ||
      (parsed.data.command
        ? `/${parsed.data.command.name}${parsed.data.command.text ? ` ${parsed.data.command.text}` : ""}`
        : "");

    const result = await remoteDeviceExecutor.startRun({
      chatId: conv.id,
      ...(parsed.data.command ? { command: parsed.data.command } : {}),
      deviceId: conv.executionDeviceId,
      directory: conv.executionDirectory,
      mode: conv.mode,
      ...(validatedModelId ? { modelId: validatedModelId } : {}),
      prompt: effectivePrompt,
      ...(effectiveReasoningLevel === undefined
        ? {}
        : { reasoningLevel: effectiveReasoningLevel }),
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

    // Persiste immédiatement le message utilisateur pour que l'historique Web
    // reflète la demande dès l'envoi et survive au rechargement (sauf relance
    // d'un message déjà persisté, par ex. exécution auto d'un Plan ou réessai).
    let userMessage:
      | {
          createdAt: string;
          id: string;
          parts: Array<{ text: string; type: "text" }>;
          role: "user";
        }
      | undefined;
    if (!parsed.data.skipPersistUserMessage) {
      userMessage = {
        createdAt: new Date().toISOString(),
        id: randomUUID(),
        parts: [{ text: effectivePrompt, type: "text" as const }],
        role: "user" as const,
      };
      await syncConversationEventsBatch({
        chatId: conv.id,
        deviceId: conv.executionDeviceId,
        messages: [userMessage],
        userId: auth.userId,
      }).catch(() => undefined);
    }

    return NextResponse.json(
      { ...result, ...(userMessage ? { userMessage } : {}) },
      {
        headers: { "Cache-Control": "no-store" },
        status: 201,
      }
    );
  } catch (error) {
    logError("POST /api/code/remote/runs", error);
    return errorResponse("internal_error", {
      message: "Impossible de démarrer le run sur l'appareil.",
    });
  }
}
