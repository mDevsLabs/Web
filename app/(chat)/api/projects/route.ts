import { z } from "zod";
import { readBoundedJsonBody } from "@/lib/api/bounded-body";
import { requireUser } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import {
  countProjectMembers,
  createProject,
  getProjectChatCounts,
  getProjectPageCounts,
  getProjectsByUserId,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { buildCustomInstructionsSchema } from "@/lib/plans/custom-instructions";

// customInstructions est borné par le forfait de l'utilisateur : le schéma
// est construit après résolution de la session (voir POST).
const buildCreateSchema = (tier?: string | null) =>
  z.object({
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    customInstructions: buildCustomInstructionsSchema(tier),
    defaultModel: z.string().max(100).optional(),
    description: z.string().max(500).optional(),
    icon: z.string().max(10).optional(),
    name: z.string().min(1).max(100),
  });

export async function GET(request: Request) {
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { userId } = session;
  const userEmail = session.user.email;
  const { searchParams } = new URL(request.url);
  const includeArchived = searchParams.get("includeArchived") === "true";
  const search = searchParams.get("search") ?? undefined;

  const [projects, counts] = await Promise.all([
    getProjectsByUserId({ includeArchived, search, userEmail, userId }),
    getProjectChatCounts({ includeArchived, userEmail, userId }),
  ]);

  const countMap = new Map(counts.map((c) => [c.projectId, c.count]));
  const projectIds = projects.map((p) => p.id);
  const [memberCounts, pageCountMap] = await Promise.all([
    Promise.all(
      projects.map(
        async (p) =>
          [p.id, await countProjectMembers({ projectId: p.id })] as const
      )
    ),
    getProjectPageCounts({ projectIds }),
  ]);
  const memberCountMap = new Map(memberCounts);
  const withCounts = projects.map((p) => ({
    ...p,
    // Compte TOUTES les conversations et pages du projet (partagé inclus).
    chatCount: p.id ? (countMap.get(p.id) ?? 0) : 0,
    memberCount: p.id ? (memberCountMap.get(p.id) ?? 0) + 1 : 1,
    pageCount: p.id ? (pageCountMap.get(p.id) ?? 0) : 0,
  }));

  // Also count unassigned chats
  const unassignedCount = counts.find((c) => c.projectId === null)?.count ?? 0;

  return Response.json({ projects: withCounts, unassignedCount });
}

export async function POST(request: Request) {
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { user, userId } = session;
  const userEmail = user.email;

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
    const parsed = buildCreateSchema(tierResult.tier).parse(body);

    // Limit projects per user
    const existing = await getProjectsByUserId({
      includeArchived: true,
      userEmail,
      userId,
    });
    if (existing.length >= 50) {
      return new ChatbotError(
        "bad_request:api",
        "Limite de 50 projets atteinte."
      ).toResponse();
    }

    const project = await createProject({
      color: parsed.color,
      customInstructions: parsed.customInstructions?.trim(),
      defaultModel: parsed.defaultModel?.trim(),
      description: parsed.description?.trim(),
      icon: parsed.icon,
      name: parsed.name.trim(),
      userId,
    });

    // Notification projet créé
    try {
      const { createNotification } = await import("@/lib/db/queries");
      createNotification({
        body: `Le dossier "${project.name}" a été créé.`,
        link: `/projects/${project.id}`,
        title: "Nouveau projet créé",
        type: "project_created",
        userId,
      }).catch(() => {});
    } catch {}

    return Response.json({ project, success: true });
  } catch (error) {
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    if (error instanceof z.ZodError) {
      return new ChatbotError("bad_request:api", error.message).toResponse();
    }
    console.error("Erreur de création du projet :", error);
    return new ChatbotError("bad_request:database").toResponse();
  }
}
