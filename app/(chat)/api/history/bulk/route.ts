import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { getMaiUser } from "@/lib/auth/session";
import { bulkUpdateChats, deleteAllChatsByUserId } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const bulkSchema = z.object({
  action: z.enum([
    "move",
    "archive",
    "unarchive",
    "pin",
    "unpin",
    "tag",
    "delete",
  ]),
  chatIds: z.array(z.string().uuid()).min(1).max(100),
  projectId: z.string().uuid().nullable().optional(),
  tags: z.array(z.string().min(1).max(30)).max(10).optional(),
});

export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  try {
    const user = await getMaiUser();
    if (!user) {
      return new ChatbotError("unauthorized:chat").toResponse();
    }
    const userId = user.id || user.email;

    // Archivage, épinglage et suppression en masse sur 100 conversations d'un
    // coup : borné en nombre d'appels, sinon la route est le chemin le plus
    // court pour vider un historique.
    const limited = await enforceApiRateLimit({
      action: "chat_bulk",
      request,
      userId,
    });
    if (limited) {
      return limited;
    }

    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data;
    const parsed = bulkSchema.parse(body);

    const result = await bulkUpdateChats({
      action: parsed.action,
      chatIds: parsed.chatIds,
      email: user.email,
      projectId: parsed.projectId ?? null,
      tags: parsed.tags,
      userId,
    });

    return Response.json({ success: true, ...result });
  } catch (error) {
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    if (error instanceof z.ZodError) {
      return new ChatbotError("bad_request:api", error.message).toResponse();
    }
    console.error("Erreur de traitement groupé de l'historique :", error);
    return new ChatbotError("bad_request:database").toResponse();
  }
}

// DELETE all with optional filters? Keep simple: delete all non-archived or all
export async function DELETE(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const user = await getMaiUser();
  if (!user) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const userId = user.id || user.email;

  // Même budget que le POST : la suppression est plus destructive que
  // l'archivage, elle partage donc la limite.
  const limited = await enforceApiRateLimit({
    action: "chat_bulk",
    request,
    userId,
  });
  if (limited) {
    return limited;
  }

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId");
  const isArchived = searchParams.get("isArchived");

  // For now, only support deleteAll (existing behavior) + project scoped delete via bulk
  if (projectId || isArchived) {
    // Use bulk delete with query. Espace projet : l'accès est vérifié, mais la
    // suppression en masse reste limitée aux PROPRES conversations de
    // l'utilisateur (chatUserFilter dans bulkUpdateChats).
    if (projectId) {
      const { getProjectAccess } = await import("@/lib/projects/access");
      const access = await getProjectAccess({
        projectId,
        userEmail: user.email,
        userId,
      });
      if (!access) {
        return new ChatbotError("not_found:database").toResponse();
      }
    }
    const { getChatsByUserId } = await import("@/lib/db/queries");
    const { chats } = await getChatsByUserId({
      endingBefore: null,
      id: userId,
      includeArchived: true,
      isArchived:
        isArchived === "true"
          ? true
          : isArchived === "false"
            ? false
            : undefined,
      limit: 100,
      projectId: projectId ?? undefined,
      startingAfter: null,
      userEmail: user.email,
    });
    const ids = chats.map((c) => c.id);
    if (ids.length === 0) {
      return Response.json({ deletedCount: 0 });
    }
    const { bulkUpdateChats } = await import("@/lib/db/queries");
    await bulkUpdateChats({
      action: "delete",
      chatIds: ids,
      email: user.email,
      userId,
    });
    return Response.json({ deletedCount: ids.length });
  }

  const result = await deleteAllChatsByUserId({ userId });
  return Response.json(result, { status: 200 });
}
