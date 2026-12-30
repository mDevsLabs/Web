import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { getProjectsByUserId, getUserPreferences } from "@/lib/db/queries";
import {
  countPagesByOwner,
  createPageWithinLimit,
  getPageById,
  listPages,
} from "@/lib/db/queries/pages";
import { resolveNewPageDefaults } from "@/lib/pages/defaults";
import { pageErrorResponse, requirePageSession } from "@/lib/pages/http";
import { isPageAuthor } from "@/lib/pages/identity";
import { PAGE_CONTENT_MAX, PAGE_TITLE_MAX } from "@/lib/pages/limits";
import {
  canAttachPage,
  canDetachPage,
  resolvePageRole,
} from "@/lib/pages/permissions";
import { presentSummary } from "@/lib/pages/present";
import {
  getTierPageLimit,
  isPageQuotaExceeded,
  pageQuotaMessage,
} from "@/lib/plans/tier-limits";
import { getProjectAccess } from "@/lib/projects/access";
import type { ProjectRole } from "@/lib/projects/permissions";

const createSchema = z.object({
  content: z.string().max(PAGE_CONTENT_MAX).optional(),
  duplicateOf: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
  title: z.string().max(PAGE_TITLE_MAX).optional(),
});

export async function GET(request: Request) {
  try {
    const auth = await requirePageSession();
    if ("error" in auth) {
      return auth.error;
    }
    const { searchParams } = new URL(request.url);
    const rawProject = searchParams.get("projectId");
    const query = searchParams.get("q") ?? undefined;
    let scope: "accessible" | "owned" | "project" | "unassigned" = "accessible";
    let projectId: string | undefined;
    const projectRoleById = new Map<string, ProjectRole>();

    if (rawProject === "none") {
      scope = "unassigned";
    } else if (rawProject) {
      if (!z.string().uuid().safeParse(rawProject).success) {
        return errorResponse("invalid_request", {
          message: "Identifiant de projet invalide.",
        });
      }
      const access = await getProjectAccess({
        projectId: rawProject,
        userEmail: auth.email,
        userId: auth.userId,
      });
      if (!access) {
        return errorResponse("not_found", { message: "Projet introuvable." });
      }
      scope = "project";
      projectId = rawProject;
      projectRoleById.set(rawProject, access.role);
    } else {
      // Vue globale unifiée : inclut les pages personnelles et les pages des
      // projets partagés accessibles (rôle résolu par projet).
      const accessibleProjects = await getProjectsByUserId({
        includeArchived: true,
        userEmail: auth.email ?? undefined,
        userId: auth.userId,
      }).catch(() => []);
      for (const proj of accessibleProjects) {
        projectRoleById.set(proj.id, proj.role);
      }
    }

    const [rows, used] = await Promise.all([
      listPages({
        accessibleProjectIds:
          scope === "accessible" ? Array.from(projectRoleById.keys()) : [],
        ownerIds: auth.ownerIds,
        projectId,
        query,
        scope,
      }),
      countPagesByOwner(auth.ownerIds),
    ]);

    return Response.json({
      limit: getTierPageLimit(auth.tier),
      pages: rows.map((row) => {
        const isAuthor = isPageAuthor(row.userId, auth.userId, auth.email);
        const rowProjectRole = row.projectId
          ? (projectRoleById.get(row.projectId) ?? null)
          : null;
        const pageRole =
          resolvePageRole({
            isAuthor,
            projectRole: rowProjectRole,
          }) ?? "viewer";
        return presentSummary(
          row,
          { email: auth.email, userId: auth.userId },
          {
            canDetach: canDetachPage({
              hasProject: Boolean(row.projectId),
              pageRole,
              projectRole: rowProjectRole,
            }),
            pageRole,
          }
        );
      }),
      used,
    });
  } catch (error) {
    return pageErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requirePageSession();
    if ("error" in auth) {
      return auth.error;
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
    const body = createSchema.parse(bodyResult.data);
    const used = await countPagesByOwner(auth.ownerIds);
    const limit = getTierPageLimit(auth.tier);
    if (isPageQuotaExceeded(auth.tier, used)) {
      return errorResponse("quota_exceeded", {
        details: { limit, used },
        message: pageQuotaMessage(limit ?? used),
      });
    }

    let content = body.content ?? "";
    let title = body.title?.trim() || "Sans titre";
    let projectId = body.projectId ?? null;
    let duplicate: {
      customPrompt: string | null;
      modelId: string | null;
    } | null = null;

    if (body.duplicateOf) {
      const source = await getPageById(body.duplicateOf);
      if (!source || !isPageAuthor(source.userId, auth.userId, auth.email)) {
        return errorResponse("not_found", { message: "Page introuvable." });
      }
      content = source.content;
      title = `Copie de ${source.title}`.slice(0, PAGE_TITLE_MAX);
      projectId = source.projectId;
      duplicate = {
        customPrompt: source.customPrompt,
        modelId: source.modelId,
      };
    }

    if (projectId) {
      const access = await getProjectAccess({
        projectId,
        userEmail: auth.email,
        userId: auth.userId,
      });
      if (
        !canAttachPage({
          isAuthor: true,
          projectRole: access?.role ?? null,
        })
      ) {
        return errorResponse("access_denied", {
          message: "Vous ne pouvez pas ajouter de page à ce projet.",
        });
      }
    }

    const preferences = await getUserPreferences(auth.userId);
    const defaults = resolveNewPageDefaults({
      duplicate,
      preferences,
    });
    // Le comptage et l'insertion sont désormais atomiques (verrou consultatif) :
    // le pré-contrôle ci-dessus reste un refus rapide, mais deux créations
    // concurrentes avec une seule place ne peuvent plus la dépasser.
    const outcome = await createPageWithinLimit({
      content,
      customPrompt: defaults.customPrompt,
      limit,
      modelId: defaults.modelId,
      ownerIds: auth.ownerIds,
      projectId,
      title,
      userId: auth.userId,
    });
    if (outcome.status === "limit_reached") {
      const current = await countPagesByOwner(auth.ownerIds);
      return errorResponse("quota_exceeded", {
        details: { limit: limit ?? current, used: current },
        message: pageQuotaMessage(limit ?? current),
      });
    }
    const created = outcome.page;
    return Response.json({
      limit,
      page: presentSummary(
        { ...created, contentPreview: created.content, projectName: null },
        { email: auth.email, userId: auth.userId },
        { canDetach: Boolean(created.projectId) }
      ),
      used: used + 1,
    });
  } catch (error) {
    return pageErrorResponse(error);
  }
}
