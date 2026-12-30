import { eq } from "drizzle-orm";
import { z } from "zod";
import { chatOwnerMatches } from "@/lib/agent/channel";
import { readBoundedJsonBody } from "@/lib/api/bounded-body";
import { isPaidTier } from "@/lib/auth/plan";
import { requireUser } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { getChatLockState, isChatUnlockedForUser } from "@/lib/chat/security";
import {
  deleteChatById,
  getChatById,
  updateChatArchivedById,
  updateChatCustomInstructionsById,
  updateChatPinnedById,
  updateChatProjectById,
  updateChatTagsById,
  updateChatTitleById,
  updateChatVisibilityById,
} from "@/lib/db/queries";
import { dbReady } from "@/lib/db/queries/connection";
import { chat as chatTable } from "@/lib/db/schema";
import { ChatbotError } from "@/lib/errors";
import { buildNullableCustomInstructionsSchema } from "@/lib/plans/custom-instructions";
import { getProjectAccess } from "@/lib/projects/access";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

// Lecture d'une conversation d'un espace projet partagé : le propriétaire du
// chat ET les membres du projet peuvent consulter. Les mutations (titre,
// visibilité, suppression…) restent réservées au propriétaire du chat.
async function canViewChat(params: {
  chat: { projectId: string | null; userId: string };
  email: string;
  userId: string;
}): Promise<boolean> {
  if (
    chatOwnerMatches({
      chatUserId: params.chat.userId,
      email: params.email,
      userId: params.userId,
    })
  ) {
    return true;
  }
  if (!params.chat.projectId) {
    return false;
  }
  const access = await getProjectAccess({
    projectId: params.chat.projectId,
    userEmail: params.email,
    userId: params.userId,
  });
  return Boolean(access);
}

// customInstructions est borné par le forfait de l'utilisateur : le schéma
// est construit après résolution de la session (voir PATCH).
const buildPatchSchema = (tier?: string | null) =>
  z.object({
    customInstructions: buildNullableCustomInstructionsSchema(tier),
    isArchived: z.boolean().optional(),
    mode: z.enum(["agent", "plan"]).optional(),
    pinned: z.boolean().optional(),
    projectId: z.string().uuid().nullable().optional(),
    tags: z.array(z.string().min(1).max(30)).max(10).optional(),
    temperatureOverride: z.number().min(0).max(2).nullable().optional(),
    title: z.string().min(1).max(100).optional(),
    visibility: z.enum(["public", "private"]).optional(),
  });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { user, userId } = session;
  const chat = await getChatById({ id });
  if (!chat || chat.mode === "may") {
    return new ChatbotError("not_found:database").toResponse();
  }
  if (
    !(await canViewChat({
      chat,
      email: user.email,
      userId,
    }))
  ) {
    return new ChatbotError("forbidden:chat").toResponse();
  }

  const lockState = await getChatLockState({
    chat,
    email: user.email,
    userId,
    username: user.username,
  });
  if (lockState.locked) {
    // Réponse minimale : ni instructions personnalisées, ni tags, ni contenu.
    return Response.json({
      id: chat.id,
      isOwner: lockState.isOwner,
      isSecure: true,
      locked: true,
      visibility: chat.visibility,
    });
  }

  // Projection EXPLICITE : un `{ ...chat }` renvoyait instructions
  // personnalisées, température, métadonnées internes et tout champ ajouté plus
  // tard au schéma, sans revue. Seuls les champs utiles au client sortent.
  return Response.json({
    createdAt: chat.createdAt,
    executionDeviceId: chat.executionDeviceId ?? null,
    executionDirectory: chat.executionDirectory ?? null,
    executionTarget: chat.executionTarget ?? "cloud",
    id: chat.id,
    isArchived: chat.isArchived,
    isOwner: lockState.isOwner,
    isSecure: lockState.isSecure,
    lastMessageAt: chat.lastMessageAt,
    locked: false,
    mode: chat.mode,
    pinned: chat.pinned,
    projectId: chat.projectId,
    tags: chat.tags,
    title: chat.title,
    userId: chat.userId,
    visibility: chat.visibility,
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const { id } = await params;
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { user, userId } = session;
  const chat = await getChatById({ id });
  if (!chat || chat.mode === "may") {
    return new ChatbotError("not_found:database").toResponse();
  }
  // Même juge que GET et DELETE : sans email ni username, une conversation
  // héritée restait inaccessible en écriture alors qu'elle est lisible et
  // supprimable, et l'écart entre les trois verbes n'était pas documenté.
  if (
    !chatOwnerMatches({
      chatUserId: chat.userId,
      email: user.email,
      userId,
      username: (user as { username?: string | null }).username ?? null,
    })
  ) {
    return new ChatbotError("forbidden:chat").toResponse();
  }

  try {
    const bodyResult = await readBoundedJsonBody(request, 512 * 1024);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data;
    const tierResult = await resolveEffectiveUserTier(user);
    if (!tierResult.ok) {
      return tierResult.response;
    }
    const parsed = buildPatchSchema(tierResult.tier).parse(body);

    // Retirer le PIN en repassant la conversation en privé est une mutation
    // protégée : sans cookie de déverrouillage, un navigateur laissé ouvert
    // pourrait annuler la protection sans connaître le code.
    if (parsed.visibility === "private") {
      const unlocked = await isChatUnlockedForUser({ chatId: id, userId });
      if (!unlocked) {
        return new ChatbotError("forbidden:chat", undefined, {
          messageOverride:
            "Déverrouillez la conversation avec son code PIN pour changer sa visibilité.",
        }).toResponse();
      }
    }

    if (parsed.title !== undefined) {
      await updateChatTitleById({ chatId: id, title: parsed.title });
    }
    if (parsed.mode !== undefined) {
      if (chat.executionTarget !== "device") {
        return new ChatbotError("bad_request:api", undefined, {
          messageOverride:
            "Le mode d'une conversation Cloud est fixe après sa création.",
        }).toResponse();
      }
      if (!isPaidTier(tierResult.tier)) {
        return new ChatbotError("forbidden:chat", undefined, {
          messageOverride:
            "Un forfait mAI Plus, Pro ou Max est requis pour basculer le mode d'une session appareil.",
        }).toResponse();
      }
      const db = await dbReady();
      await db
        .update(chatTable)
        .set({ mode: parsed.mode })
        .where(eq(chatTable.id, id));
    }
    if (parsed.visibility !== undefined) {
      await updateChatVisibilityById({
        chatId: id,
        visibility: parsed.visibility,
      });
    }
    if (parsed.projectId !== undefined) {
      await updateChatProjectById({
        chatId: id,
        email: user.email,
        projectId: parsed.projectId,
        userId,
      });
    }
    if (parsed.isArchived !== undefined) {
      await updateChatArchivedById({
        chatId: id,
        email: user.email,
        isArchived: parsed.isArchived,
        userId,
      });
    }
    if (parsed.pinned !== undefined) {
      await updateChatPinnedById({
        chatId: id,
        email: user.email,
        pinned: parsed.pinned,
        userId,
      });
    }
    if (parsed.tags !== undefined) {
      await updateChatTagsById({
        chatId: id,
        email: user.email,
        tags: parsed.tags,
        userId,
      });
    }
    if (
      parsed.customInstructions !== undefined ||
      parsed.temperatureOverride !== undefined
    ) {
      await updateChatCustomInstructionsById({
        chatId: id,
        customInstructions: parsed.customInstructions ?? undefined,
        email: user.email,
        temperatureOverride: parsed.temperatureOverride ?? undefined,
        userId,
      });
    }

    const updated = await getChatById({ id });
    return Response.json(updated);
  } catch (error) {
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    if (error instanceof z.ZodError) {
      return new ChatbotError("bad_request:api", error.message).toResponse();
    }
    console.error("Erreur de modification du chat :", error);
    return new ChatbotError("bad_request:database").toResponse();
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  try {
    const { id } = await params;
    if (!id) {
      return new ChatbotError("bad_request:api").toResponse();
    }

    const session = await requireUser();
    if (!session) {
      return new ChatbotError("unauthorized:chat").toResponse();
    }
    const { userId, user } = session;

    const chat = await getChatById({ id });
    if (!chat) {
      // Idempotence : si la conversation a déjà été supprimée, renvoyer 200
      return Response.json({ id, success: true }, { status: 200 });
    }
    if (chat.mode === "may") {
      return new ChatbotError("forbidden:chat").toResponse();
    }

    // Aucune clause hors helper : `chatOwnerMatches` porte seul le verrou
    // CHAT_OWNER_LEGACY_MATCH. Une comparaison e-mail ajoutée ici rouvrirait
    // la suppression d'une conversation héritée (BUG-H02).
    const isOwner = chatOwnerMatches({
      chatUserId: chat.userId,
      email: user.email,
      userId,
      username: (user as { username?: string | null }).username ?? null,
    });

    if (!isOwner) {
      return new ChatbotError("forbidden:chat").toResponse();
    }

    const deletedChat = await deleteChatById({ id });
    return Response.json(deletedChat ?? { id, success: true }, { status: 200 });
  } catch (error) {
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    console.error("Erreur de suppression du chat :", error);
    return new ChatbotError("offline:chat").toResponse();
  }
}
