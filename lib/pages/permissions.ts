// Matrice d'accès des pages — pure, sans base.
//
// Une page appartient à son auteur. Lorsqu'elle est rattachée à un projet
// partagé :
// - l'auteur conserve tous les droits (édition, suppression, partage public,
//   rattachement/détachement) ;
// - un propriétaire ou éditeur du projet reçoit le rôle "editor" : il peut
//   co-éditer le contenu et le titre (protégé par révision optimiste), consulter
//   et restaurer les versions, exporter et utiliser l'assistant IA de la page ;
// - un lecteur du projet reçoit le rôle "viewer" (lecture seule).

import {
  canEditProjectPages,
  normalizeProjectRole,
  type StoredProjectRole,
} from "@/lib/projects/permissions";

export type PageRole = "author" | "editor" | "viewer";

export function resolvePageRole(params: {
  isAuthor: boolean;
  projectRole: StoredProjectRole | null | undefined;
}): PageRole | null {
  if (params.isAuthor) {
    return "author";
  }
  const normalizedProjectRole = normalizeProjectRole(params.projectRole);
  if (normalizedProjectRole === "owner" || normalizedProjectRole === "editor") {
    return "editor";
  }
  if (normalizedProjectRole === "viewer") {
    return "viewer";
  }
  return null;
}

export function canViewPage(role: PageRole | null): boolean {
  return role === "author" || role === "editor" || role === "viewer";
}

export function canEditPage(role: PageRole | null): boolean {
  return role === "author" || role === "editor";
}

export function canDeletePage(role: PageRole | null): boolean {
  return role === "author";
}

export function canManagePageShare(role: PageRole | null): boolean {
  return role === "author";
}

export function canExportPage(role: PageRole | null): boolean {
  return role === "author" || role === "editor";
}

export function canUsePageAssistant(role: PageRole | null): boolean {
  return role === "author" || role === "editor";
}

export function canReadPagePrompt(role: PageRole | null): boolean {
  return role === "author" || role === "editor";
}

/** Détacher : l'auteur, ou le propriétaire du projet qui la contient. */
export function canDetachPage(params: {
  hasProject: boolean;
  pageRole: PageRole | null;
  projectRole: StoredProjectRole | null | undefined;
}): boolean {
  if (!params.hasProject) {
    return false;
  }
  if (params.pageRole === "author") {
    return true;
  }
  return normalizeProjectRole(params.projectRole) === "owner";
}

/** Rattacher : l'auteur, vers un projet où il peut déjà contribuer. */
export function canAttachPage(params: {
  isAuthor: boolean;
  projectRole: StoredProjectRole | null | undefined;
}): boolean {
  return params.isAuthor && canEditProjectPages(params.projectRole);
}
