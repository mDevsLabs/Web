import "server-only";

import { and, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import * as queries from "@/lib/db/queries";

function getSearchReadDb() {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (hasDbUrl && typeof queries.getHttpDb === "function") {
    return queries.getHttpDb();
  }
  return queries.getDb();
}

import {
  agent,
  agentRun,
  agentStep,
  chat,
  cliDevice,
  customCommand,
  page as maiPage,
  maiSearchAlert,
  mcpServer,
  message,
  mprojectsImageGenerations,
  mprojectsSpeechGenerations,
  musicPlaylist,
  musicTrack,
  project,
  projectFile,
  scheduledMessage,
  skill,
  usageEvent,
  userMemory,
} from "@/lib/db/schema";
import { trackMatchesSearchTerms } from "@/lib/music/catalog-merge";
import { listLocalMusicTracks } from "@/lib/music/local-catalog";
import { formatMusicDuration, labelForMood } from "@/lib/music/types";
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
} from "./helpers";

// ── Discussions ────────────────────────────────────────────────────────────

const chatSource: SourceResolver = {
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

/** Premier contenu textuel d'un message, sans supposer la forme du `json`. */
function messageText(parts: unknown): string {
  if (!Array.isArray(parts)) {
    return "";
  }
  for (const part of parts as Array<{ text?: unknown }>) {
    if (part && typeof part.text === "string" && part.text.length > 0) {
      return part.text;
    }
  }
  return "";
}

const messageSource: SourceResolver = {
  key: "message",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    // `Message_v2` ne porte aucun `userId` : le propriétaire passe par la
    // discussion. Sans cette jointure, la recherche lirait les conversations
    // d'autrui — le pire bug possible ici.
    const rows = await database
      .select({
        chatId: message.chatId,
        chatTitle: chat.title,
        createdAt: message.createdAt,
        id: message.id,
        parts: message.parts,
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
        subtitle: excerpt(messageText(row.parts)),
        title: `Dans « ${row.chatTitle || "Sans titre"} »`,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Projets ────────────────────────────────────────────────────────────────

const projectSource: SourceResolver = {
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

const pageSource: SourceResolver = {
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

const docSource: SourceResolver = {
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
        extractedText: projectFile.extractedText,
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

// ── Skills ─────────────────────────────────────────────────────────────────

const skillSource: SourceResolver = {
  key: "skill",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        description: skill.description,
        id: skill.id,
        instructions: skill.instructions,
        name: skill.name,
        total: totalColumn(),
        updatedAt: skill.updatedAt,
      })
      .from(skill)
      .where(
        and(
          inArray(skill.userId, ctx.userIds),
          matchAllTerms(terms, (term) => [
            sql`${skill.name} ILIKE ${term.like}`,
            sql`${skill.description} ILIKE ${term.like}`,
            sql`${skill.instructions} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(...relevance(sql`${skill.name}`, terms))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        // La page Skills vit sous Applications : c'est `/tools?tab=skills` qui
        // l'ouvre, et non l'ancienne route `/skills`. Le détail d'une skill a
        // sa propre route, `/tools/skills/[skillId]`.
        href: `/tools/skills/${row.id}`,
        id: row.id,
        meta: toDate(row.updatedAt),
        source: "skill" as const,
        // Les instructions sont ce que l'on cherche (« comment je génère le
        // rapport »), pas la description d'une ligne de catalogue.
        subtitle: excerpt(row.instructions) || row.description || "Skill",
        title: row.name,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Serveurs MCP ───────────────────────────────────────────────────────────

const mcpSource: SourceResolver = {
  key: "mcp",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        description: mcpServer.description,
        id: mcpServer.id,
        name: mcpServer.name,
        total: totalColumn(),
      })
      .from(mcpServer)
      .where(
        and(
          inArray(mcpServer.userId, ctx.userIds),
          matchAllTerms(terms, (term) => [
            sql`${mcpServer.name} ILIKE ${term.like}`,
            sql`${mcpServer.description} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(...relevance(sql`${mcpServer.name}`, terms))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: "/mcp",
        id: row.id,
        source: "mcp" as const,
        subtitle: row.description || "Serveur MCP",
        title: row.name,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Bots ───────────────────────────────────────────────────────────────────

const botSource: SourceResolver = {
  key: "bot",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        description: agent.description,
        id: agent.id,
        instructions: agent.instructions,
        name: agent.name,
        total: totalColumn(),
      })
      .from(agent)
      .where(
        and(
          inArray(agent.userId, ctx.userIds),
          matchAllTerms(terms, (term) => [
            sql`${agent.name} ILIKE ${term.like}`,
            sql`${agent.description} ILIKE ${term.like}`,
            sql`${agent.instructions} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(...relevance(sql`${agent.name}`, terms))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: "/agents",
        id: row.id,
        source: "bot" as const,
        subtitle:
          excerpt(row.instructions) || row.description || "Modèle d'agent",
        title: row.name,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Mémoire ────────────────────────────────────────────────────────────────

const memorySource: SourceResolver = {
  key: "memory",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    // Aucune restriction de portée : `searchMemories` (lib/db/queries.ts) ne
    // lit que la mémoire globale, alors qu'un compte peut avoir des souvenirs
    // liés à un bot ou à un projet — qui sont les siens aussi.
    const rows = await database
      .select({
        content: userMemory.content,
        createdAt: userMemory.createdAt,
        id: userMemory.id,
        isImportant: userMemory.isImportant,
        total: totalColumn(),
      })
      .from(userMemory)
      .where(
        and(
          inArray(userMemory.userId, ctx.userIds),
          matchAllTerms(terms, (term) => [
            sql`${userMemory.content} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(desc(userMemory.isImportant), desc(userMemory.createdAt))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: "/settings?tab=memory",
        id: row.id,
        meta: toDate(row.createdAt),
        source: "memory" as const,
        subtitle: "Mémoire",
        title: excerpt(row.content, 90),
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Commandes enregistrées ─────────────────────────────────────────────────

/** Texte lisible d'une commande, quel que soit son `actionType`. */
function commandBody(payload: unknown): string {
  if (!payload || typeof payload !== "object") {
    return "Commande";
  }
  const record = payload as Record<string, unknown>;
  for (const key of [
    "prompt",
    "text",
    "content",
    "url",
    "skillId",
    "agentId",
  ]) {
    const value = record[key];
    if (typeof value === "string" && value.length > 0) {
      return excerpt(value, 90);
    }
  }
  return "Commande";
}

const commandSource: SourceResolver = {
  key: "command",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        description: customCommand.description,
        id: customCommand.id,
        name: customCommand.name,
        payload: customCommand.payload,
        total: totalColumn(),
        trigger: customCommand.trigger,
        usageCount: customCommand.usageCount,
      })
      .from(customCommand)
      .where(
        and(
          inArray(customCommand.userId, ctx.userIds),
          matchAllTerms(terms, (term) => [
            sql`${customCommand.name} ILIKE ${term.like}`,
            sql`${customCommand.trigger} ILIKE ${term.like}`,
            sql`${customCommand.description} ILIKE ${term.like}`,
            // Le corps d'une commande de type `prompt` vit dans le `json` : sans
            // cette recherche, « synthèse du rapport » ne ramènerait que les
            // commandes dont le NOM contient le mot.
            sql`${customCommand.payload}::text ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(
        desc(customCommand.usageCount),
        ...relevance(sql`${customCommand.name}`, terms)
      )
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        // Une commande ne se visite pas : elle s'emploie. Le client laisse le
        // déclencheur dans la boîte de saisie du Chat et l'utilisateur
        // valide — rien n'est envoyé tout seul.
        href: "/",
        id: row.id,
        meta: `${row.usageCount} usage${row.usageCount > 1 ? "s" : ""}`,
        pendingPrompt: `/${row.trigger}`,
        source: "command" as const,
        subtitle: row.description || commandBody(row.payload),
        title: `/${row.trigger} — ${row.name}`,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Planification ───────────────────────────────────────────────────────────

const planningSource: SourceResolver = {
  key: "planning",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        id: scheduledMessage.id,
        prompt: scheduledMessage.prompt,
        recurrence: scheduledMessage.recurrence,
        status: scheduledMessage.status,
        title: scheduledMessage.title,
        total: totalColumn(),
      })
      .from(scheduledMessage)
      .where(
        and(
          inArray(scheduledMessage.userId, ctx.userIds),
          matchAllTerms(terms, (term) => [
            sql`${scheduledMessage.title} ILIKE ${term.like}`,
            sql`${scheduledMessage.prompt} ILIKE ${term.like}`,
            sql`${scheduledMessage.lastError} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(...relevance(sql`${scheduledMessage.title}`, terms))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: "/planning",
        id: row.id,
        meta: row.recurrence === "none" ? "Unique" : row.recurrence,
        source: "planning" as const,
        subtitle: excerpt(row.prompt),
        title: row.title,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Étapes d'agent ──────────────────────────────────────────────────────────

const runSource: SourceResolver = {
  key: "run",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    // `AgentStep` n'a pas de `userId` : on remonte au run, puis à son
    // propriétaire. `AgentRun.chatId` est une FK non nulle, donc chaque étape a
    // une conversation vers laquelle pointer.
    const rows = await database
      .select({
        chatId: agentRun.chatId,
        model: agentRun.model,
        runId: agentStep.runId,
        status: agentRun.status,
        summary: agentStep.summary,
        title: agentStep.title,
        total: totalColumn(),
      })
      .from(agentStep)
      .innerJoin(agentRun, sql`${agentStep.runId}::text = ${agentRun.id}::text`)
      .where(
        and(
          inArray(agentRun.userId, ctx.userIds),
          matchAllTerms(terms, (term) => [
            sql`${agentStep.title} ILIKE ${term.like}`,
            sql`${agentStep.summary} ILIKE ${term.like}`,
            sql`${agentRun.model} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(...relevance(sql`${agentStep.title}`, terms))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: `/chat/${row.chatId}`,
        id: `${row.runId}-${row.title}`,
        meta: row.status,
        source: "run" as const,
        subtitle: excerpt(row.summary ?? "") || row.model,
        title: row.title,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Modèles utilisés (statistiques) ─────────────────────────────────────────

const statsSource: SourceResolver = {
  key: "stats",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    // Agrégat : un modèle est un HIT, pas une ligne. `count(*) OVER ()` est donc
    // posé APRÈS le regroupement — il compte les groupes, c'est-à-dire les
    // modèles distincts qui correspondent.
    const rows = await database
      .select({
        model: usageEvent.model,
        tokens: sql<string>`sum(${usageEvent.totalTokens})::text`,
        total: totalColumn(),
      })
      .from(usageEvent)
      .where(
        and(
          inArray(usageEvent.userId, ctx.userIds),
          eq(usageEvent.isGhostMode, false),
          matchAllTerms(terms, (term) => [
            sql`${usageEvent.model} ILIKE ${term.like}`,
          ])
        )
      )
      .groupBy(usageEvent.model)
      .orderBy(sql`sum(${usageEvent.totalTokens}) DESC`)
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: "/settings/statistiques",
        id: row.model ?? "inconnu",
        meta: `${toNumber(row.tokens).toLocaleString("fr-FR")} tokens`,
        source: "stats" as const,
        subtitle: "Consommation cumulée",
        title: row.model ?? "inconnu",
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Générations d'images ───────────────────────────────────────────────────

const imageSource: SourceResolver = {
  key: "image",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        createdAt: mprojectsImageGenerations.createdAt,
        id: mprojectsImageGenerations.id,
        model: mprojectsImageGenerations.model,
        prompt: mprojectsImageGenerations.prompt,
        title: mprojectsImageGenerations.title,
        total: totalColumn(),
      })
      .from(mprojectsImageGenerations)
      .where(
        and(
          inArray(mprojectsImageGenerations.userId, ctx.userIds),
          matchAllTerms(terms, (term) => [
            sql`${mprojectsImageGenerations.prompt} ILIKE ${term.like}`,
            sql`${mprojectsImageGenerations.title} ILIKE ${term.like}`,
            sql`${mprojectsImageGenerations.model} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(desc(mprojectsImageGenerations.createdAt))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: "/images",
        id: row.id,
        meta: toDate(row.createdAt),
        source: "image" as const,
        subtitle: row.model,
        title: row.title || excerpt(row.prompt, 80),
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Générations audio ──────────────────────────────────────────────────────

const audioSource: SourceResolver = {
  key: "audio",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        createdAt: mprojectsSpeechGenerations.createdAt,
        id: mprojectsSpeechGenerations.id,
        inputText: mprojectsSpeechGenerations.inputText,
        model: mprojectsSpeechGenerations.model,
        title: mprojectsSpeechGenerations.title,
        total: totalColumn(),
        voice: mprojectsSpeechGenerations.voice,
      })
      .from(mprojectsSpeechGenerations)
      .where(
        and(
          inArray(mprojectsSpeechGenerations.userId, ctx.userIds),
          matchAllTerms(terms, (term) => [
            sql`${mprojectsSpeechGenerations.inputText} ILIKE ${term.like}`,
            sql`${mprojectsSpeechGenerations.title} ILIKE ${term.like}`,
            sql`${mprojectsSpeechGenerations.model} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(desc(mprojectsSpeechGenerations.createdAt))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: "/audio",
        id: String(row.id),
        meta: toDate(row.createdAt),
        source: "audio" as const,
        subtitle: [row.model, row.voice].filter(Boolean).join(" · "),
        title: row.title || excerpt(row.inputText, 80),
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── mAI Music (pistes publiées & playlists accessibles) ────────────────────

const musicSource: SourceResolver = {
  key: "music",
  search: async (ctx, terms) => {
    const rawTerms = terms.map((term) => term.raw);
    const localTracks = listLocalMusicTracks();
    const database = getSearchReadDb();

    const [dbTracks, playlists] = await Promise.all([
      database
        .select({
          album: musicTrack.album,
          description: musicTrack.description,
          durationSeconds: musicTrack.durationSeconds,
          genre: musicTrack.genre,
          id: musicTrack.id,
          mood: musicTrack.mood,
          slug: musicTrack.slug,
          tags: musicTrack.tags,
          title: musicTrack.title,
        })
        .from(musicTrack)
        .where(
          and(
            eq(musicTrack.isPublished, true),
            matchAllTerms(terms, (term) => [
              sql`${musicTrack.title} ILIKE ${term.like}`,
              sql`${musicTrack.album} ILIKE ${term.like}`,
              sql`${musicTrack.genre} ILIKE ${term.like}`,
              sql`${musicTrack.mood} ILIKE ${term.like}`,
              sql`${musicTrack.description} ILIKE ${term.like}`,
              sql`${musicTrack.tags}::text ILIKE ${term.like}`,
            ])
          )
        )
        .orderBy(...relevance(sql`${musicTrack.title}`, terms))
        .limit(200)
        .catch((error) => {
          console.error(
            "[mAI] Recherche interne : lecture MusicTrack impossible :",
            error instanceof Error ? error.message : error
          );
          return [] as Array<{
            album: string | null;
            description: string | null;
            durationSeconds: number;
            genre: string;
            id: string;
            mood: string;
            slug: string;
            tags: unknown;
            title: string;
          }>;
        }),
      database
        .select({
          description: musicPlaylist.description,
          id: musicPlaylist.id,
          isOfficial: musicPlaylist.isOfficial,
          title: musicPlaylist.title,
        })
        .from(musicPlaylist)
        .where(
          and(
            or(
              eq(musicPlaylist.isOfficial, true),
              inArray(musicPlaylist.userId, ctx.userIds)
            ),
            matchAllTerms(terms, (term) => [
              sql`${musicPlaylist.title} ILIKE ${term.like}`,
              sql`${musicPlaylist.description} ILIKE ${term.like}`,
            ])
          )
        )
        .orderBy(...relevance(sql`${musicPlaylist.title}`, terms))
        .limit(50)
        .catch((error) => {
          console.error(
            "[mAI] Recherche interne : lecture MusicPlaylist impossible :",
            error instanceof Error ? error.message : error
          );
          return [] as Array<{
            description: string | null;
            id: string;
            isOfficial: boolean;
            title: string;
          }>;
        }),
    ]);

    const dbBySlug = new Map<string, (typeof dbTracks)[number]>();
    for (const row of dbTracks) {
      dbBySlug.set(row.slug, row);
    }

    const localSlugs = new Set<string>();
    const trackHits: Array<{
      href: string;
      id: string;
      meta: string;
      source: "music";
      subtitle: string;
      title: string;
    }> = [];

    for (const local of localTracks) {
      localSlugs.add(local.slug);
      if (!trackMatchesSearchTerms(local, rawTerms)) {
        continue;
      }
      const existingDb = dbBySlug.get(local.slug);
      const effectiveId = existingDb?.id ?? local.id;
      trackHits.push({
        href: `/music/search?q=${encodeURIComponent(local.title)}`,
        id: `track:${effectiveId}`,
        meta: `${local.genre} · ${formatMusicDuration(local.durationSeconds)}`,
        source: "music" as const,
        subtitle: excerpt(local.description, 100),
        title: local.title,
      });
    }

    for (const row of dbTracks) {
      if (localSlugs.has(row.slug)) {
        continue;
      }
      trackHits.push({
        href: `/music/search?q=${encodeURIComponent(row.title)}`,
        id: `track:${row.id}`,
        meta: `${row.genre} · ${formatMusicDuration(row.durationSeconds)}`,
        source: "music" as const,
        subtitle: row.description
          ? excerpt(row.description, 100)
          : [row.album, labelForMood(row.mood)].filter(Boolean).join(" · "),
        title: row.title,
      });
    }

    const playlistHits = playlists.map((row) => ({
      href: `/music/playlists/${row.id}`,
      id: `playlist:${row.id}`,
      meta: row.isOfficial ? "Playlist officielle" : "Playlist",
      source: "music" as const,
      subtitle: row.description
        ? excerpt(row.description, 100)
        : "Playlist mAI Music",
      title: row.title,
    }));

    const allHits = [...trackHits, ...playlistHits];
    const total = allHits.length;
    const hits = allHits.slice(ctx.offset, ctx.offset + ctx.limit);
    return {
      capped: total > ctx.offset + hits.length,
      hits,
      total,
    };
  },
};

// ── Alertes de veille mAI Search ───────────────────────────────────────────

const alertSource: SourceResolver = {
  key: "alert",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        enabled: maiSearchAlert.enabled,
        frequency: maiSearchAlert.frequency,
        id: maiSearchAlert.id,
        query: maiSearchAlert.query,
        total: totalColumn(),
      })
      .from(maiSearchAlert)
      .where(
        and(
          inArray(maiSearchAlert.userId, ctx.userIds),
          matchAllTerms(terms, (term) => [
            sql`${maiSearchAlert.query} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(desc(maiSearchAlert.updatedAt))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: `/search?q=${encodeURIComponent(row.query)}`,
        id: row.id,
        meta: row.enabled
          ? row.frequency === "daily"
            ? "Quotidienne"
            : "Hebdomadaire"
          : "En pause",
        source: "alert" as const,
        subtitle: "Alerte de veille mAI Search",
        title: row.query,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Appareils CLI connectés ────────────────────────────────────────────────

const deviceSource: SourceResolver = {
  key: "device",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        cliVersion: cliDevice.cliVersion,
        id: cliDevice.id,
        name: cliDevice.name,
        platform: cliDevice.platform,
        status: cliDevice.status,
        total: totalColumn(),
      })
      .from(cliDevice)
      .where(
        and(
          inArray(cliDevice.userId, ctx.userIds),
          sql`${cliDevice.revokedAt} IS NULL`,
          matchAllTerms(terms, (term) => [
            sql`${cliDevice.name} ILIKE ${term.like}`,
            sql`${cliDevice.platform} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(desc(cliDevice.lastSeenAt))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: "/settings?tab=devices",
        id: row.id,
        meta: row.status === "online" ? "En ligne" : "Hors ligne",
        source: "device" as const,
        subtitle: `${row.platform} · CLI ${row.cliVersion}`,
        title: row.name,
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

/** Sources interrogées en base : une requête chacune, total compris. */
export const SQL_SOURCES: SourceResolver[] = [
  chatSource,
  messageSource,
  projectSource,
  pageSource,
  docSource,
  musicSource,
  skillSource,
  mcpSource,
  botSource,
  memorySource,
  commandSource,
  planningSource,
  alertSource,
  deviceSource,
  runSource,
  statsSource,
  imageSource,
  audioSource,
];
