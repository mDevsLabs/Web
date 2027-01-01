import "server-only";

import { and, desc, inArray, ne, or, sql } from "drizzle-orm";
import {
  chat,
  page as maiPage,
  message,
  project,
  projectFile,
} from "@/lib/db/schema";
import { getAccessibleProjectIds } from "@/lib/projects/access";
import {
  EMPTY,
  excerpt,
  identityList,
  matchAllTerms,
  relevance,
  type SourceResolver,
  toDate,
  toNumber,
  totalColumn,
} from "../helpers";
import { getSearchReadDb } from "./read-db";

// ── Discussions ────────────────────────────────────────────────────────────

export const chatSource: SourceResolver = {
  key: "chat",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    // Les archives sont comprises, et signalées dans la ligne secondaire : les
    // cacher laisserait un trou muet dans l'historique, alors qu'une
    // conversation archivée reste une conversation.
    const rows = await database
      .select({
        createdAt: chat.createdAt,
        id: chat.id,
        isArchived: chat.isArchived,
        tags: chat.tags,
        title: chat.title,
        total: totalColumn(),
      })
      .from(chat)
      .where(
        and(
          inArray(chat.userId, ctx.userIds),
          // Le fil May possède sa propre recherche dédiée et n'apparaît jamais
          // dans la recherche globale des conversations.
          ne(chat.mode, "may"),
          // Une conversation sécurisée est exclue de la recherche globale tant
          // que le PIN existe : un extrait de message ne doit pas contourner
          // l'écran de déverrouillage.
          sql`NOT EXISTS (SELECT 1 FROM "ChatSecurity" cs WHERE cs."chatId" = ${chat.id})`,
          matchAllTerms(terms, (term) => [
            sql`${chat.title} ILIKE ${term.like}`,
            sql`EXISTS (SELECT 1 FROM unnest(${chat.tags}) tag WHERE tag ILIKE ${term.like})`,
          ])
        )
      )
      .orderBy(...relevance(sql`${chat.title}`, terms))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: `/chat/${row.id}`,
        id: row.id,
        meta: toDate(row.createdAt),
        source: "chat" as const,
        subtitle: row.isArchived
          ? "Archivée"
          : (row.tags ?? []).map((tag) => `#${tag}`).join(" "),
        title: row.title || "Sans titre",
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Messages ───────────────────────────────────────────────────────────────

export const messageSource: SourceResolver = {
  key: "message",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    // `Message_v2` ne porte aucun `userId` : le propriétaire passe par la
    // discussion. Extraction de l'aperçu textuel directement en SQL (240 car.)
    // afin de ne jamais rapatrier les blobs JSON complets `parts` en Node.js.
    const rows = await database
      .select({
        chatId: message.chatId,
        chatTitle: chat.title,
        createdAt: message.createdAt,
        id: message.id,
        preview: sql<string>`left(
          COALESCE(
            (
              SELECT elem->>'text'
              FROM jsonb_array_elements(
                CASE
                  WHEN jsonb_typeof(${message.parts}::jsonb) = 'array' THEN ${message.parts}::jsonb
                  ELSE '[]'::jsonb
                END
              ) elem
              WHERE elem ? 'text' AND length(elem->>'text') > 0
              LIMIT 1
            ),
            ''
          ),
          240
        )`.as("preview"),
        total: totalColumn(),
      })
      .from(message)
      .innerJoin(chat, sql`${message.chatId}::text = ${chat.id}::text`)
      .where(
        and(
          inArray(chat.userId, ctx.userIds),
          ne(chat.mode, "may"),
          sql`NOT EXISTS (SELECT 1 FROM "ChatSecurity" cs WHERE cs."chatId" = ${chat.id})`,
          matchAllTerms(terms, (term) => [
            sql`${message.parts}::text ILIKE ${term.like}`,
            sql`${chat.title} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(desc(message.createdAt))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: `/chat/${row.chatId}`,
        id: row.id,
        meta: toDate(row.createdAt),
        source: "message" as const,
        // Un message n'a pas de titre : on montre son extrait, puis la
        // discussion à laquelle il appartient.
        subtitle: excerpt(row.preview ?? ""),
        title: `Dans « ${row.chatTitle || "Sans titre"} »`,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Projets ────────────────────────────────────────────────────────────────

export const projectSource: SourceResolver = {
  key: "project",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const identity = identityList(ctx.userIds);
    // Possédé OU partagé : un projet partagé passe par `ProjectMember`, sinon la
    // recherche ne verrait que la moitié de ce que l'utilisateur voit dans la
    // barre latérale.
    const owned = sql`${project.userId}::text IN (${identity})`;
    const shared = sql`EXISTS (SELECT 1 FROM "ProjectMember" pm WHERE pm."projectId" = ${project.id} AND pm."userId"::text IN (${identity}))`;

    const rows = await database
      .select({
        description: project.description,
        id: project.id,
        name: project.name,
        total: totalColumn(),
        updatedAt: project.updatedAt,
      })
      .from(project)
      .where(
        and(
          sql`(${owned} OR ${shared})`,
          matchAllTerms(terms, (term) => [
            sql`${project.name} ILIKE ${term.like}`,
            sql`${project.description} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(...relevance(sql`${project.name}`, terms))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: `/projects/${row.id}`,
        id: row.id,
        meta: toDate(row.updatedAt),
        source: "project" as const,
        subtitle: excerpt(row.description ?? "") || "Projet",
        title: row.name,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

export const pageSource: SourceResolver = {
  key: "page",
  search: async (ctx, terms) => {
    const projectIds = await getAccessibleProjectIds({
      userEmail: ctx.user.email,
      userId: ctx.user.id ?? "",
    });
    const database = getSearchReadDb();
    const identity = identityList(ctx.userIds);
    const owned = sql`${maiPage.userId}::text IN (${identity})`;
    const shared =
      projectIds.length > 0
        ? inArray(maiPage.projectId, projectIds)
        : undefined;
    const visible = shared ? or(owned, shared) : owned;
    const rows = await database
      .select({
        content: sql<string>`left(${maiPage.content}, 240)`.as("content"),
        id: maiPage.id,
        title: maiPage.title,
        total: totalColumn(),
        updatedAt: maiPage.updatedAt,
      })
      .from(maiPage)
      .where(
        and(
          visible,
          matchAllTerms(terms, (term) => [
            sql`${maiPage.title} ILIKE ${term.like}`,
            sql`${maiPage.content} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(...relevance(sql`${maiPage.title}`, terms))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: `/pages/${row.id}`,
        id: row.id,
        meta: toDate(row.updatedAt),
        source: "page" as const,
        subtitle: excerpt(row.content ?? "") || "Page",
        title: row.title,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Fichiers de projet (texte extrait) ──────────────────────────────────────

export const docSource: SourceResolver = {
  key: "doc",
  search: async (ctx, terms) => {
    // `ProjectFile` n'a aucun `userId` : l'accès passe par les projets dont
    // l'utilisateur est propriétaire ou membre. Sans cette liste, un fichier
    // indexé serait visible par tout le monde.
    const projectIds = await getAccessibleProjectIds({
      userEmail: ctx.user.email,
      userId: ctx.user.id ?? "",
    });
    if (projectIds.length === 0) {
      return EMPTY;
    }

    const database = getSearchReadDb();
    const rows = await database
      .select({
        contentType: projectFile.contentType,
        extractedText:
          sql<string>`left(COALESCE(${projectFile.extractedText}, ''), 240)`.as(
            "extracted_text"
          ),
        fileName: projectFile.fileName,
        id: projectFile.id,
        projectId: projectFile.projectId,
        total: totalColumn(),
      })
      .from(projectFile)
      .where(
        and(
          inArray(projectFile.projectId, projectIds),
          matchAllTerms(terms, (term) => [
            sql`${projectFile.fileName} ILIKE ${term.like}`,
            sql`${projectFile.extractedText} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(...relevance(sql`${projectFile.fileName}`, terms))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        // Aucune route par fichier : on mène au projet, qui est la seule page
        // où le contenu extrait est consultable.
        href: `/projects/${row.projectId}`,
        id: row.id,
        source: "doc" as const,
        subtitle: excerpt(row.extractedText ?? "") || row.contentType,
        title: row.fileName,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};
