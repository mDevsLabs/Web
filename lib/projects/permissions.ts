// Logique de permissions des Projets partagés — PURE, sans accès base.
// Toute la matrice de rôles (owner / editor / viewer / extérieur) et la
// validation des invitations vivent ici pour être testables unitairement.
// La couche d'accès aux données (lib/projects/access.ts) résout le rôle puis
// délègue les décisions à ces fonctions : masquer un bouton côté client n'est
// jamais un contrôle d'accès.

export type ProjectRole = "owner" | "editor" | "viewer";

export type ProjectInviteRole = "editor" | "viewer";

/** Compatibilité ascendante : l'ancien rôle persisté "member" équivaut à "editor". */
export type StoredProjectRole = ProjectRole | "member";

export type ProjectMembership = {
  role: StoredProjectRole | string;
} | null;

export const PROJECT_ROLE_LABELS: Record<ProjectRole, string> = {
  editor: "Éditeur",
  owner: "Propriétaire",
  viewer: "Lecteur",
};

export function normalizeProjectRole(
  role: string | null | undefined
): ProjectRole | null {
  if (role === "owner") {
    return "owner";
  }
  if (role === "editor" || role === "member") {
    return "editor";
  }
  if (role === "viewer") {
    return "viewer";
  }
  return null;
}

export function normalizeInviteRole(
  role: string | null | undefined
): ProjectInviteRole {
  return role === "viewer" ? "viewer" : "editor";
}

export function resolveProjectRole(params: {
  isOwner: boolean;
  membership: ProjectMembership;
}): ProjectRole | null {
  if (params.isOwner) {
    return "owner";
  }
  return normalizeProjectRole(params.membership?.role);
}

export function canViewProject(
  role: StoredProjectRole | null | undefined
): boolean {
  const normalized = normalizeProjectRole(role);
  return (
    normalized === "owner" || normalized === "editor" || normalized === "viewer"
  );
}

// Réglages (nom, description, instructions, modèle par défaut, icône, couleur,
// archive) : propriétaire uniquement. Les éditeurs contribuent (pages,
// conversations, fichiers) mais ne réécrivent pas le cadre de travail.
export function canManageProjectSettings(
  role: StoredProjectRole | null | undefined
): boolean {
  return normalizeProjectRole(role) === "owner";
}

export function canDeleteProject(
  role: StoredProjectRole | null | undefined
): boolean {
  return normalizeProjectRole(role) === "owner";
}

export function canManageMembers(
  role: StoredProjectRole | null | undefined
): boolean {
  return normalizeProjectRole(role) === "owner";
}

export function canManageInvites(
  role: StoredProjectRole | null | undefined
): boolean {
  return normalizeProjectRole(role) === "owner";
}

export function canLeaveProject(
  role: StoredProjectRole | null | undefined
): boolean {
  const normalized = normalizeProjectRole(role);
  return normalized === "editor" || normalized === "viewer";
}

// Un propriétaire ou un éditeur peut ajouter ses propres conversations au projet.
export function canAddChatToProject(
  role: StoredProjectRole | null | undefined
): boolean {
  const normalized = normalizeProjectRole(role);
  return normalized === "owner" || normalized === "editor";
}

export function canUploadProjectFile(
  role: StoredProjectRole | null | undefined
): boolean {
  const normalized = normalizeProjectRole(role);
  return normalized === "owner" || normalized === "editor";
}

// Co-édition des Pages rattachées à un projet partagé : propriétaire et éditeurs.
export function canEditProjectPages(
  role: StoredProjectRole | null | undefined
): boolean {
  const normalized = normalizeProjectRole(role);
  return normalized === "owner" || normalized === "editor";
}

// Un fichier projet peut être supprimé par son auteur (éditeur) ou par le propriétaire.
export function canDeleteProjectFile(params: {
  role: StoredProjectRole | null | undefined;
  fileUploadedBy: string | null | undefined;
  userId: string;
}): boolean {
  const normalized = normalizeProjectRole(params.role);
  if (normalized === "owner") {
    return true;
  }
  if (normalized === "editor") {
    return (
      Boolean(params.fileUploadedBy) && params.fileUploadedBy === params.userId
    );
  }
  return false;
}

export type InviteLike = {
  code: string;
  expiresAt: Date | null | undefined;
  maxUses: number | null | undefined;
  revokedAt: Date | null | undefined;
  role?: string | null;
  useCount: number | null | undefined;
};

export type InviteCheckResult =
  | { ok: true }
  | {
      ok: false;
      reason: "revoked" | "expired" | "exhausted";
    };

// Validation d'une invitation : révoquée > expirée > quota épuisé. Une
// invitation invalide, expirée ou révoquée ne doit jamais rejoindre un projet.
export function checkInviteUsability(
  invite: InviteLike | null | undefined,
  now: Date = new Date()
): InviteCheckResult {
  if (!invite) {
    return { ok: false, reason: "revoked" };
  }
  if (invite.revokedAt) {
    return { ok: false, reason: "revoked" };
  }
  if (invite.expiresAt && invite.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: "expired" };
  }
  if (
    typeof invite.maxUses === "number" &&
    invite.maxUses > 0 &&
    (invite.useCount ?? 0) >= invite.maxUses
  ) {
    return { ok: false, reason: "exhausted" };
  }
  return { ok: true };
}
