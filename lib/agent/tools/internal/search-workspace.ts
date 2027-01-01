import "server-only";

import { and, desc, eq, ilike, or } from "drizzle-orm";
import { z } from "zod";
import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import { toolSuccess } from "@/lib/agent/types";
import { dbReady } from "@/lib/db/queries/connection";
import { chat, document, project } from "@/lib/db/schema";

/**
 * Recherche unifiée en lecture seule dans l'espace mAI de l'utilisateur
 * (conversations, documents/pages, projets). Utilisable en Agent et Plan.
 */
export const searchWorkspaceTool = defineTool({
  ...requireAgentToolMetadata("search_workspace"),
  execute: async (input, context) => {
    const db = await dbReady();
    const q = input.query?.trim();
    const scope = input.scope ?? "all";
    const limit = Math.min(Math.max(input.limit ?? 10, 1), 20);

    const [chats, documents, projects] = await Promise.all([
      scope === "all" || scope === "chats"
        ? db
            .select({
              createdAt: chat.createdAt,
              id: chat.id,
              mode: chat.mode,
              title: chat.title,
            })
            .from(chat)
            .where(
              q
                ? and(
                    eq(chat.userId, context.userId),
                    ilike(chat.title, `%${q}%`)
                  )
                : eq(chat.userId, context.userId)
            )
            .orderBy(desc(chat.createdAt))
            .limit(limit)
        : Promise.resolve([]),
      scope === "all" || scope === "documents"
        ? db
            .select({
              createdAt: document.createdAt,
              id: document.id,
              title: document.title,
            })
            .from(document)
            .where(
              q
                ? and(
                    eq(document.userId, context.userId),
                    or(
                      ilike(document.title, `%${q}%`),
                      ilike(document.content, `%${q}%`)
                    )
                  )
                : eq(document.userId, context.userId)
            )
            .orderBy(desc(document.createdAt))
            .limit(limit)
        : Promise.resolve([]),
      scope === "all" || scope === "projects"
        ? db
            .select({
              description: project.description,
              id: project.id,
              isArchived: project.isArchived,
              name: project.name,
            })
            .from(project)
            .where(
              q
                ? and(
                    eq(project.userId, context.userId),
                    or(
                      ilike(project.name, `%${q}%`),
                      ilike(project.description, `%${q}%`)
                    )
                  )
                : eq(project.userId, context.userId)
            )
            .orderBy(desc(project.updatedAt))
            .limit(limit)
        : Promise.resolve([]),
    ]);

    return toolSuccess({
      chats: chats.map((c) => ({
        ...c,
        createdAt: c.createdAt.toISOString(),
      })),
      documents: documents.map((d) => ({
        ...d,
        createdAt: d.createdAt.toISOString(),
      })),
      projects,
    });
  },
  schema: z.object({
    limit: z.number().int().min(1).max(20).optional(),
    query: z.string().max(160).optional(),
    scope: z.enum(["all", "chats", "documents", "projects"]).optional(),
  }),
  summarize: (data) => {
    if (!data || typeof data !== "object") {
      return "Recherche terminée";
    }
    const d = data as {
      chats?: unknown[];
      documents?: unknown[];
      projects?: unknown[];
    };
    const total =
      (d.chats?.length ?? 0) +
      (d.documents?.length ?? 0) +
      (d.projects?.length ?? 0);
    return `${total} élément(s) trouvé(s)`;
  },
});
