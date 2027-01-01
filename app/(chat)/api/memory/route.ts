import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { memoryLimitForTier } from "@/lib/auth/plan";
import { requireUser } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { MEMORY_CONTENT_MAX_LENGTH } from "@/lib/constants";
import {
  createMemoryWithinLimit,
  deleteAllMemoriesByUserId,
  deleteMemory,
  getAgentById,
  getAgentMemories,
  getGlobalMemories,
  getProjectById,
  getProjectMemories,
  getUserMemoriesWithScope,
  updateMemory,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";

const createSchema = z
  .object({
    agentId: z.string().uuid().nullable().optional(),
    content: z.string().min(1).max(MEMORY_CONTENT_MAX_LENGTH),
    isEnabled: z.boolean().optional(),
    isImportant: z.boolean().optional(),
    projectId: z.string().uuid().nullable().optional(),
    tags: z.array(z.string().max(30)).max(20).optional(),
  })
  .refine((data) => !(data.agentId && data.projectId), {
    message: "Un seul scope autorisé (agent ou projet)",
  });

const updateSchema = z.object({
  content: z.string().min(1).max(MEMORY_CONTENT_MAX_LENGTH).optional(),
  id: z.string().uuid(),
  isEnabled: z.boolean().optional(),
  isImportant: z.boolean().optional(),
  tags: z.array(z.string().max(30)).max(20).optional(),
});

async function resolveScope(
  userId: string,
  userEmail: string,
  agentId: string | null,
  projectId: string | null
) {
  if (agentId) {
    try {
      const agent = await getAgentById({ id: agentId, userId });
      if (!agent) {
        return null;
      }
      return { agentId, projectId: null } as const;
    } catch {
      return null;
    }
  }
  if (projectId) {
    try {
      const project = await getProjectById({
        id: projectId,
        userEmail,
        userId,
      });
      if (!project) {
        return null;
      }
      return { agentId: null, projectId } as const;
    } catch {
      return null;
    }
  }
  return { agentId: null, projectId: null } as const;
}

export async function GET(request: Request) {
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { user, userId } = session;
  const tierResult = await resolveEffectiveUserTier(user);
  if (!tierResult.ok) {
    return tierResult.response;
  }
  const effectiveTier = tierResult.tier;
  try {
    const { searchParams } = new URL(request.url);
    const agentId = searchParams.get("agentId");
    const projectId = searchParams.get("projectId");
    if (searchParams.get("scope") === "all") {
      const memories = await getUserMemoriesWithScope({ userId });
      return Response.json({
        limit: memoryLimitForTier(effectiveTier),
        memories,
      });
    }
    const resolvedScope = await resolveScope(
      userId,
      user.email,
      agentId,
      projectId
    );
    // Pour GET, si l'agent ou projet n'existe pas, repli sur le scope global pour ne pas bloquer le chat
    const scope = resolvedScope ?? { agentId: null, projectId: null };
    const memories = scope.agentId
      ? await getAgentMemories({ agentId: scope.agentId, userId })
      : scope.projectId
        ? await getProjectMemories({
            projectId: scope.projectId,
            userId,
          })
        : await getGlobalMemories({ userId });
    return Response.json({
      limit: memoryLimitForTier(effectiveTier),
      memories,
    });
  } catch (e) {
    console.error("Erreur GET mémoire", e);
    return new ChatbotError("bad_request:database").toResponse();
  }
}

export async function POST(request: Request) {
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { user, userId } = session;
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data;
    const parsed = createSchema.parse(body);
    const content = parsed.content
      .replace(new RegExp(String.fromCharCode(0), "g"), "")
      .trim();
    if (!content) {
      return new ChatbotError(
        "bad_request:api",
        "Contenu de mémoire vide"
      ).toResponse();
    }
    const scope = await resolveScope(
      userId,
      user.email,
      parsed.agentId ?? null,
      parsed.projectId ?? null
    );
    if (!scope) {
      return new ChatbotError("not_found:database").toResponse();
    }
    const tierResult = await resolveEffectiveUserTier(user);
    if (!tierResult.ok) {
      return tierResult.response;
    }
    const limit = memoryLimitForTier(tierResult.tier);
    // Comptage et insertion ATOMIQUES (verrou consultatif par portée) : deux
    // créations concurrentes avec une seule place ne peuvent plus la dépasser.
    const outcome = await createMemoryWithinLimit({
      agentId: scope.agentId,
      content,
      isEnabled: parsed.isEnabled ?? true,
      isImportant: parsed.isImportant ?? false,
      limit,
      projectId: scope.projectId,
      tags: parsed.tags ?? [],
      userId,
    });
    if (outcome.status === "limit_reached") {
      return new ChatbotError(
        "bad_request:api",
        `Limite de ${limit} mémoires atteinte pour ce scope`
      ).toResponse();
    }
    if (outcome.status === "empty_content") {
      return new ChatbotError(
        "bad_request:api",
        "Contenu de mémoire vide"
      ).toResponse();
    }
    return Response.json({ memory: outcome.memory });
  } catch (e) {
    console.error("Erreur POST mémoire", e);
    if (e instanceof z.ZodError) {
      return new ChatbotError("bad_request:api", e.message).toResponse();
    }
    return new ChatbotError("bad_request:database").toResponse();
  }
}

export async function DELETE(request: Request) {
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { userId } = session;
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    // `?scope=all` : purge totale de la mémoire (onglet Données). Le libellé
    // est explicite pour qu'un appel sans identifiant ne vide jamais tout par
    // simple oubli de paramètre.
    const purgeAll = searchParams.get("scope") === "all";

    if (!id && !purgeAll) {
      return new ChatbotError(
        "bad_request:api",
        "id ou scope=all requis"
      ).toResponse();
    }

    if (purgeAll && !id) {
      const deleted = await deleteAllMemoriesByUserId({ userId });
      return Response.json({ count: deleted, success: true });
    }

    const deleted = await deleteMemory({ id: id as string, userId });
    if (!deleted) {
      return new ChatbotError("not_found:database").toResponse();
    }
    return Response.json({ success: true });
  } catch (e) {
    console.error("Erreur DELETE mémoire", e);
    return new ChatbotError("bad_request:database").toResponse();
  }
}

export async function PATCH(request: Request) {
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { userId } = session;
  try {
    const bodyResult2 = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult2.ok) {
      return bodyResult2.response;
    }
    const body = bodyResult2.data;
    const parsed = updateSchema.parse(body);
    const updated = await updateMemory({
      content: parsed.content,
      id: parsed.id,
      isEnabled: parsed.isEnabled,
      isImportant: parsed.isImportant,
      tags: parsed.tags,
      userId,
    });
    if (!updated) {
      return new ChatbotError("not_found:database").toResponse();
    }
    return Response.json({ memory: updated });
  } catch (e) {
    console.error("Erreur PATCH mémoire", e);
    if (e instanceof z.ZodError) {
      return new ChatbotError("bad_request:api", e.message).toResponse();
    }
    return new ChatbotError("bad_request:database").toResponse();
  }
}
