import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { deleteProjectMember, updateProjectMemberRole } from "@/lib/db/queries";
import {
  getProjectAccess,
  hasMemberManagementAccess,
} from "@/lib/projects/access";
import { canLeaveProject } from "@/lib/projects/permissions";

const patchRoleSchema = z.object({
  role: z.enum(["editor", "viewer"]),
});

/**
 * Mise à jour du rôle d'un membre (propriétaire uniquement) et retrait /
 * départ volontaire d'un projet partagé.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; memberId: string }> }
) {
  const { id, memberId } = await params;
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
      message: "Seul le propriétaire peut modifier les rôles des membres.",
    });
  }
  if (memberId === access.project.ownerId) {
    return errorResponse("invalid_request", {
      message: "Le rôle du propriétaire ne peut pas être modifié ici.",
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
  const parsed = patchRoleSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const updated = await updateProjectMemberRole({
    memberUserId: memberId,
    projectId: id,
    role: parsed.data.role,
  });
  if (!updated) {
    return errorResponse("not_found", { message: "Membre introuvable." });
  }
  return Response.json({
    member: {
      role: parsed.data.role,
      userId: memberId,
    },
    success: true,
  });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; memberId: string }> }
) {
  const { id, memberId } = await params;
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

  const isSelf = memberId === session.userId || memberId === "me";
  const targetUserId = memberId === "me" ? session.userId : memberId;

  if (isSelf) {
    if (!canLeaveProject(access.role)) {
      return errorResponse("invalid_request", {
        message:
          "Le propriétaire ne peut pas quitter son propre projet. Supprimez-le si vous ne le souhaitez plus.",
      });
    }
  } else if (!hasMemberManagementAccess(access)) {
    return errorResponse("access_denied", {
      message: "Seul le propriétaire peut retirer un membre.",
    });
  }

  const removed = await deleteProjectMember({
    projectId: id,
    userId: targetUserId,
  });
  if (!removed) {
    return errorResponse("not_found", { message: "Membre introuvable." });
  }

  return Response.json({ left: isSelf, success: true });
}
