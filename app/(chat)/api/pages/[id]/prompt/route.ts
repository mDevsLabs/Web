import { errorResponse } from "@/lib/api/error-response";
import { buildProjectPagesPromptBlock } from "@/lib/chat/project-pages-context";
import { getProjectPagesForInjection } from "@/lib/db/queries/pages";
import { getUserPreferences } from "@/lib/db/queries/users";
import { getPageAccess } from "@/lib/pages/access";
import { pageErrorResponse, requirePageSession } from "@/lib/pages/http";
import { canReadPagePrompt } from "@/lib/pages/permissions";
import { memoryBlockForPage } from "@/lib/pages/personal";
import { normalizePageFont } from "@/lib/pages/style";
import { buildPageSystemPrompt } from "@/lib/prompts/pages";

type Params = { params: Promise<{ id: string }> };

/** Prompt stable du panneau : sans sélection, en mode proposition. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const auth = await requirePageSession();
    if ("error" in auth) {
      return auth.error;
    }
    const { id } = await params;
    const access = await getPageAccess({
      pageId: id,
      userEmail: auth.email,
      userId: auth.userId,
    });
    if (!access || !canReadPagePrompt(access.role)) {
      return errorResponse("not_found", { message: "Page introuvable." });
    }
    const [prefs, memoryBlock, projectPages] = await Promise.all([
      getUserPreferences(auth.userId),
      memoryBlockForPage({
        projectId: access.page.projectId ?? null,
        tier: auth.tier,
        userId: auth.userId,
      }),
      access.page.projectId
        ? getProjectPagesForInjection({
            projectId: access.page.projectId,
          }).catch(() => [])
        : Promise.resolve([]),
    ]);
    const projectPagesBlock = buildProjectPagesPromptBlock({
      excludePageId: access.page.id,
      pages: projectPages,
    });
    return Response.json({
      prompt: buildPageSystemPrompt({
        accountEnabled: Boolean(prefs.enabled),
        accountInstructions: prefs.customInstructions,
        defaultFont: normalizePageFont(prefs.pagesDefaultFont),
        intent: "propose",
        memoryBlock,
        pagePrompt: access.page.customPrompt,
        projectInstructions: access.projectInstructions,
        projectPagesBlock,
        selection: null,
      }),
    });
  } catch (error) {
    return pageErrorResponse(error);
  }
}
