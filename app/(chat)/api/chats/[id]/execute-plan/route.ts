import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { planGuardResponse, requirePaidPlan } from "@/lib/auth/plan-guard";
import { saveChat, saveMessages } from "@/lib/db/queries";
import { getDb } from "@/lib/db/queries/connection";
import { agentRun, chat, message } from "@/lib/db/schema";
import { getProjectAccess } from "@/lib/projects/access";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { generateUUID } from "@/lib/utils";

const executePlanBodySchema = z.object({
  planMarkdown: z.string().trim().max(40_000).optional(),
  runtime: z.enum(["cloud", "local"]).default("cloud"),
});

/**
 * POST /api/chats/[id]/execute-plan — Transition Plan → Agent (Q6).
 *
 * Ne modifie jamais `Chat.mode` du fil Plan existant : crée une nouvelle
 * conversation enfant en mode `agent` (`parentChatId = planChat.id`) avec le
 * plan Markdown structuré injecté comme contexte initial.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }

  const { id } = await params;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.RICH_CONTENT,
      {
        fallbackOnInvalidJson: {},
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = executePlanBodySchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    // Les modes Plan et Agent exigent un forfait payant (Plus, Pro ou Max),
    // en Cloud comme en local.
    const guard = await requirePaidPlan("plus");
    if (!guard.allowed) {
      return planGuardResponse(guard) as Response;
    }

    const userId = guard.user.id || guard.user.email;
    const limited = await enforceApiRateLimit({
      action: "chat_mutation",
      request,
      userId,
    });
    if (limited) {
      return limited;
    }
    const db = getDb();

    const [sourceChat] = await db
      .select()
      .from(chat)
      .where(eq(chat.id, id))
      .limit(1);

    if (!sourceChat || sourceChat.userId !== userId) {
      return errorResponse("not_found", {
        message: "Conversation Plan introuvable.",
      });
    }
    if (sourceChat.mode !== "plan") {
      return errorResponse("invalid_request", {
        message: "Cette conversation n'est pas en mode Plan.",
      });
    }

    let planMarkdown = parsed.data.planMarkdown?.trim() ?? "";
    if (!planMarkdown) {
      const latestMessages = await db
        .select()
        .from(message)
        .where(eq(message.chatId, sourceChat.id))
        .orderBy(desc(message.createdAt))
        .limit(10);
      const assistantMsg = latestMessages.find((m) => m.role === "assistant");
      if (assistantMsg && Array.isArray(assistantMsg.parts)) {
        planMarkdown = (
          assistantMsg.parts as Array<{ text?: string; type?: string }>
        )
          .filter((p) => p.type === "text" && typeof p.text === "string")
          .map((p) => p.text)
          .join("\n\n")
          .trim();
      }
      if (!planMarkdown) {
        const [latestRun] = await db
          .select({ plan: agentRun.plan })
          .from(agentRun)
          .where(eq(agentRun.chatId, sourceChat.id))
          .orderBy(desc(agentRun.startedAt))
          .limit(1);
        const steps = (
          latestRun?.plan as { steps?: Array<{ title?: string }> } | null
        )?.steps;
        if (Array.isArray(steps) && steps.length > 0) {
          planMarkdown = steps
            .map((step, index) => `${index + 1}. ${step.title ?? ""}`.trim())
            .filter(Boolean)
            .join("\n");
        }
      }
    }

    // R-04c : revalider l'accès au projet avant de créer la conversation enfant
    // (évite d'injecter un chat dans un projet partagé après révocation d'accès).
    let effectiveProjectId: string | null = null;
    if (sourceChat.projectId) {
      const projectAccess = await getProjectAccess({
        projectId: sourceChat.projectId,
        userEmail: guard.user.email,
        userId,
      });
      if (projectAccess) {
        effectiveProjectId = sourceChat.projectId;
      } else {
        console.warn(
          `[chats/execute-plan] Accès au projet ${sourceChat.projectId} révoqué : détachement sur le chat Agent.`
        );
      }
    }

    const agentChatId = generateUUID();
    const title = `Exécution : ${sourceChat.title}`.slice(0, 120);

    await saveChat({
      id: agentChatId,
      mode: "agent",
      projectId: effectiveProjectId,
      title,
      userId,
      visibility: "private",
    });

    const inheritDeviceExecution =
      sourceChat.executionTarget === "device" &&
      Boolean(sourceChat.executionDeviceId) &&
      Boolean(sourceChat.executionDirectory);

    await db
      .update(chat)
      .set({
        ...(inheritDeviceExecution
          ? {
              executionDeviceId: sourceChat.executionDeviceId,
              executionDirectory: sourceChat.executionDirectory,
              executionRootId: sourceChat.executionRootId ?? null,
              executionTarget: "device" as const,
            }
          : {}),
        parentChatId: sourceChat.id,
        planMeta: {
          summary: planMarkdown.slice(0, 400),
          title: sourceChat.title,
        },
      })
      .where(eq(chat.id, agentChatId));

    if (planMarkdown) {
      await saveMessages({
        messages: [
          {
            attachments: [],
            chatId: agentChatId,
            createdAt: new Date(),
            id: generateUUID(),
            parts: [
              {
                text: [
                  `Exécute réellement le plan d'action suivant issu de la conversation Plan "${sourceChat.title}".`,
                  "IMPORTANT : Tu es désormais en mode AGENT complet (lecture, écriture, exécution terminal et suppression avec approbation utilisateur autorisés selon ton forfait).",
                  "Les éventuelles mentions « lecture seule », « aucun droit d'écriture » ou « commande théorique » figurant dans le bloc d'archive ci-dessous proviennent uniquement de l'étape d'analyse Plan préalable et NE S'APPLIQUENT PLUS : exécute concrètement chaque étape avec tes outils disponibles.",
                  "",
                  "<plan_source>",
                  planMarkdown,
                  "</plan_source>",
                ].join("\n"),
                type: "text",
              },
            ],
            role: "user",
          },
        ],
      });
    }

    return Response.json(
      {
        agentChatId,
        executionTarget: inheritDeviceExecution ? "device" : "cloud",
        parentChatId: sourceChat.id,
        title,
      },
      { status: 201 }
    );
  } catch (error) {
    logError("POST /api/chats/[id]/execute-plan", error);
    return errorResponse("internal_error", {
      message: "Impossible de créer la conversation Agent depuis ce plan.",
    });
  }
}
