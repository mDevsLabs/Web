import { NextResponse } from "next/server";
import { z } from "zod";
import { chatOwnerMatches } from "@/lib/agent/channel";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/require-user";
import { isChatUnlockedForUser } from "@/lib/chat/security";
import {
  getChatById,
  getMessagesByChatId,
  saveChat,
  saveMessages,
} from "@/lib/db/queries";
import { getProjectAccess } from "@/lib/projects/access";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { generateUUID } from "@/lib/utils";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }
  const { id } = await params;
  const idParsed = z.string().uuid().safeParse(id);
  if (!idParsed.success) {
    return errorResponse("invalid_request", {
      message: "L'identifiant de la discussion est invalide.",
    });
  }
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }
  const { userId } = session;
  const limited = await enforceApiRateLimit({
    action: "chat_mutation",
    request,
    userId,
  });
  if (limited) {
    return limited;
  }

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
  const body = bodyResult.data;
  const bodySchema = z.object({
    upToMessageId: z.string().uuid().nullish(),
  });
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: "Le paramètre 'upToMessageId' est invalide.",
    });
  }
  const upToMessageId: string | null = parsed.data.upToMessageId ?? null;

  const chat = await getChatById({ id });
  if (!chat || chat.mode === "may") {
    return errorResponse("not_found", {
      message: "Discussion introuvable.",
    });
  }
  if (!chatOwnerMatches({ chatUserId: chat.userId, userId })) {
    return errorResponse("access_denied");
  }
  if (!(await isChatUnlockedForUser({ chatId: id, userId }))) {
    return errorResponse("access_denied", {
      message:
        "Déverrouillez la conversation avec son code PIN pour la dupliquer.",
    });
  }

  const messages = await getMessagesByChatId({ id });
  let toClone = messages;
  if (upToMessageId) {
    const idx = messages.findIndex((m) => m.id === upToMessageId);
    if (idx !== -1) {
      toClone = messages.slice(0, idx + 1);
    }
  }

  // R-04c : revalider l'accès au projet avant de rattacher la nouvelle branche
  // (évite d'injecter un chat dans un projet partagé après retrait d'accès).
  const sourceProjectId =
    (chat as { projectId?: string | null }).projectId ?? null;
  let effectiveProjectId: string | null = null;
  if (sourceProjectId) {
    const projectAccess = await getProjectAccess({
      projectId: sourceProjectId,
      userEmail: session.user.email,
      userId,
    });
    if (projectAccess) {
      effectiveProjectId = sourceProjectId;
    } else {
      console.warn(
        `[chats/fork] Accès au projet ${sourceProjectId} révoqué : détachement sur la branche.`
      );
    }
  }

  const newId = generateUUID();
  await saveChat({
    agentId: (chat as any).agentId ?? null,
    customInstructions: (chat as any).customInstructions ?? null,
    id: newId,
    mode: (chat as any).mode ?? "chat",
    projectId: effectiveProjectId,
    skillId: (chat as any).skillId ?? null,
    tags: (chat as any).tags ?? [],
    temperatureOverride: (chat as any).temperatureOverride ?? null,
    title: `${chat.title} (branche)`,
    userId,
    visibility: chat.visibility as any,
  });

  if (toClone.length > 0) {
    // Clone with new UUIDs to avoid PK collision, but keep chatId new
    const clonedMessages = toClone.map((m) => ({
      attachments: (m as any).attachments ?? [],
      chatId: newId,
      createdAt: new Date(),
      id: generateUUID(),
      parts: m.parts as any,
      role: m.role,
    }));
    await saveMessages({ messages: clonedMessages as any });
  }

  return NextResponse.json({ id: newId });
}
