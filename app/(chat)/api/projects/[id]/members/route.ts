import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  createNotification,
  findUserByEmailOrUsername,
  getProjectMembersWithProfiles,
  getProjectOwnerProfile,
  upsertProjectMemberDirect,
} from "@/lib/db/queries";
import {
  getProjectAccess,
  hasMemberManagementAccess,
} from "@/lib/projects/access";
import { PROJECT_ROLE_LABELS } from "@/lib/projects/permissions";

const inviteDirectSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(2, "Indiquez une adresse e-mail ou un pseudonyme.")
    .max(254),
  role: z.enum(["editor", "viewer"]).default("editor"),
});

/**
 * Liste les membres d'un projet (accessible à tous les membres du projet) et
 * permet au propriétaire d'inviter un collaborateur directement par e-mail ou
 * `@pseudo`.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const access = await getProjectAccess({
    projectId: id,
    userEmail: session.user.email,
    userId: session.userId,
  });
  if (!access) {
    return errorResponse("not_found", { message: "Projet introuvable." });
  }

  const [owner, members] = await Promise.all([
    getProjectOwnerProfile({ ownerId: access.project.ownerId }),
    getProjectMembersWithProfiles({ projectId: id }),
  ]);

  return Response.json({
    currentUserId: session.userId,
    members: members.map((m) => ({
      displayName: m.displayName,
      id: m.id,
      joinedAt: m.joinedAt.toISOString(),
      role: m.role,
      userId: m.userId,
      username: m.username,
    })),
    owner,
    role: access.role,
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const access = await getProjectAccess({
    projectId: id,
    userEmail: session.user.email,
    userId: session.userId,
  });
  if (!access) {
    return errorResponse("not_found", { message: "Projet introuvable." });
  }
  if (!hasMemberManagementAccess(access)) {
    return errorResponse("access_denied", {
      message: "Seul le propriétaire peut inviter des membres.",
    });
  }

  const bodyResult = await readBoundedJsonBody(
    request,
    BODY_LIMITS.SIMPLE_ACTION,
    { fallbackOnInvalidJson: {} }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const parsed = inviteDirectSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const target = await findUserByEmailOrUsername(parsed.data.identifier);
  if (!target) {
    return errorResponse("not_found", {
      message:
        "Aucun compte mAI trouvé pour cet e-mail ou pseudonyme. Vous pouvez aussi partager un lien d'invitation.",
    });
  }
  if (target.id === access.project.ownerId || target.id === session.userId) {
    return errorResponse("invalid_request", {
      message: "Vous êtes déjà propriétaire de ce projet.",
    });
  }

  const outcome = await upsertProjectMemberDirect({
    invitedBy: session.userId,
    projectId: id,
    role: parsed.data.role,
    userId: target.id,
  });

  if (!outcome.alreadyMember) {
    createNotification({
      body: `Vous avez été ajouté au projet « ${access.project.name} » en tant que ${PROJECT_ROLE_LABELS[parsed.data.role].toLowerCase()}.`,
      dedupeKey: `project:invite:${id}:${target.id}`,
      link: `/projects/${id}`,
      title: "Invitation à un projet partagé",
      type: "project_invited",
      userId: target.id,
    }).catch((err) => {
      console.warn("[projects/members] Notification invitation ignorée :", err);
    });
  }

  return Response.json(
    {
      alreadyMember: outcome.alreadyMember,
      member: {
        displayName: target.displayName,
        id: outcome.member?.id ?? target.id,
        joinedAt:
          outcome.member?.joinedAt?.toISOString() ?? new Date().toISOString(),
        role: parsed.data.role,
        userId: target.id,
        username: target.username,
      },
      success: true,
    },
    { status: outcome.alreadyMember ? 200 : 201 }
  );
}
