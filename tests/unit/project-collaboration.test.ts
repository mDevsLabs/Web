import { describe, expect, it } from "vitest";
import {
  canDeletePage,
  canDetachPage,
  canEditPage,
  canExportPage,
  canManagePageShare,
  canUsePageAssistant,
  canViewPage,
  resolvePageRole,
} from "@/lib/pages/permissions";
import {
  canAddChatToProject,
  canDeleteProject,
  canDeleteProjectFile,
  canEditProjectPages,
  canLeaveProject,
  canManageInvites,
  canManageMembers,
  canManageProjectSettings,
  canUploadProjectFile,
  canViewProject,
  checkInviteUsability,
  normalizeInviteRole,
  normalizeProjectRole,
  resolveProjectRole,
} from "@/lib/projects/permissions";

describe("Matrice des rôles collaboratifs de Projet", () => {
  it("normalise l'ancien rôle legacy member en editor sans rupture", () => {
    expect(normalizeProjectRole("owner")).toBe("owner");
    expect(normalizeProjectRole("editor")).toBe("editor");
    expect(normalizeProjectRole("member")).toBe("editor");
    expect(normalizeProjectRole("viewer")).toBe("viewer");
    expect(normalizeProjectRole("inconnu")).toBeNull();
    expect(normalizeInviteRole("viewer")).toBe("viewer");
    expect(normalizeInviteRole("editor")).toBe("editor");
    expect(normalizeInviteRole(undefined)).toBe("editor");
  });

  it("applique exactement les droits owner / editor / viewer", () => {
    expect(resolveProjectRole({ isOwner: true, membership: null })).toBe(
      "owner"
    );
    expect(
      resolveProjectRole({ isOwner: false, membership: { role: "member" } })
    ).toBe("editor");
    expect(
      resolveProjectRole({ isOwner: false, membership: { role: "viewer" } })
    ).toBe("viewer");

    // Lecture
    expect(canViewProject("owner")).toBe(true);
    expect(canViewProject("editor")).toBe(true);
    expect(canViewProject("viewer")).toBe(true);
    expect(canViewProject(null)).toBe(false);

    // Administration réservée au propriétaire
    expect(canManageProjectSettings("owner")).toBe(true);
    expect(canManageProjectSettings("editor")).toBe(false);
    expect(canManageMembers("owner")).toBe(true);
    expect(canManageMembers("editor")).toBe(false);
    expect(canManageInvites("owner")).toBe(true);
    expect(canManageInvites("viewer")).toBe(false);
    expect(canDeleteProject("owner")).toBe(true);
    expect(canDeleteProject("editor")).toBe(false);

    // Contributions (discussions, fichiers, co-édition pages)
    expect(canAddChatToProject("owner")).toBe(true);
    expect(canAddChatToProject("editor")).toBe(true);
    expect(canAddChatToProject("viewer")).toBe(false);
    expect(canUploadProjectFile("editor")).toBe(true);
    expect(canUploadProjectFile("viewer")).toBe(false);
    expect(canEditProjectPages("owner")).toBe(true);
    expect(canEditProjectPages("editor")).toBe(true);
    expect(canEditProjectPages("viewer")).toBe(false);

    // Départ volontaire
    expect(canLeaveProject("owner")).toBe(false);
    expect(canLeaveProject("editor")).toBe(true);
    expect(canLeaveProject("viewer")).toBe(true);
  });

  it("restreint la suppression de fichiers à l'auteur (éditeur) ou au propriétaire", () => {
    expect(
      canDeleteProjectFile({
        fileUploadedBy: "u-other",
        role: "owner",
        userId: "u-owner",
      })
    ).toBe(true);
    expect(
      canDeleteProjectFile({
        fileUploadedBy: "u-editor",
        role: "editor",
        userId: "u-editor",
      })
    ).toBe(true);
    expect(
      canDeleteProjectFile({
        fileUploadedBy: "u-other",
        role: "editor",
        userId: "u-editor",
      })
    ).toBe(false);
    expect(
      canDeleteProjectFile({
        fileUploadedBy: "u-viewer",
        role: "viewer",
        userId: "u-viewer",
      })
    ).toBe(false);
  });

  it("valide l'utilisabilité des invitations (révoquée, expirée, épuisée)", () => {
    const now = new Date("2026-10-01T12:00:00Z");
    expect(
      checkInviteUsability(
        {
          code: "abcdefgh",
          expiresAt: new Date("2026-10-08T12:00:00Z"),
          maxUses: 5,
          revokedAt: null,
          role: "viewer",
          useCount: 2,
        },
        now
      )
    ).toEqual({ ok: true });

    expect(
      checkInviteUsability(
        {
          code: "abcdefgh",
          expiresAt: new Date("2026-09-30T12:00:00Z"),
          maxUses: null,
          revokedAt: null,
          useCount: 0,
        },
        now
      )
    ).toEqual({ ok: false, reason: "expired" });

    expect(
      checkInviteUsability(
        {
          code: "abcdefgh",
          expiresAt: null,
          maxUses: 2,
          revokedAt: null,
          useCount: 2,
        },
        now
      )
    ).toEqual({ ok: false, reason: "exhausted" });
  });
});

describe("Co-édition collaborative des Pages d'un projet partagé", () => {
  it("accorde le rôle editor aux collaborateurs éditeurs/propriétaire et viewer aux lecteurs", () => {
    expect(resolvePageRole({ isAuthor: true, projectRole: "viewer" })).toBe(
      "author"
    );
    expect(resolvePageRole({ isAuthor: false, projectRole: "owner" })).toBe(
      "editor"
    );
    expect(resolvePageRole({ isAuthor: false, projectRole: "editor" })).toBe(
      "editor"
    );
    expect(resolvePageRole({ isAuthor: false, projectRole: "viewer" })).toBe(
      "viewer"
    );
    expect(resolvePageRole({ isAuthor: false, projectRole: null })).toBeNull();
  });

  it("laisse l'éditeur co-éditer/exporter/utiliser l'IA, mais réserve suppression et partage public à l'auteur", () => {
    expect(canViewPage("editor")).toBe(true);
    expect(canEditPage("editor")).toBe(true);
    expect(canExportPage("editor")).toBe(true);
    expect(canUsePageAssistant("editor")).toBe(true);

    expect(canDeletePage("editor")).toBe(false);
    expect(canManagePageShare("editor")).toBe(false);
    expect(canDeletePage("author")).toBe(true);
    expect(canManagePageShare("author")).toBe(true);

    expect(
      canDetachPage({
        hasProject: true,
        pageRole: "editor",
        projectRole: "owner",
      })
    ).toBe(true);
    expect(
      canDetachPage({
        hasProject: true,
        pageRole: "editor",
        projectRole: "editor",
      })
    ).toBe(false);
  });
});
