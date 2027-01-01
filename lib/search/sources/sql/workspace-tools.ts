import "server-only";

import { and, desc, inArray, sql } from "drizzle-orm";
import {
  agent,
  agentRun,
  agentStep,
  cliDevice,
  customCommand,
  maiSearchAlert,
  mcpServer,
  scheduledMessage,
  skill,
  userMemory,
} from "@/lib/db/schema";
import {
  excerpt,
  matchAllTerms,
  relevance,
  type SourceResolver,
  toDate,
  toNumber,
  totalColumn,
} from "../helpers";
import { getSearchReadDb } from "./read-db";

// ── Skills ─────────────────────────────────────────────────────────────────

export const skillSource: SourceResolver = {
  key: "skill",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        description: skill.description,
        id: skill.id,
        instructions:
          sql<string>`left(COALESCE(${skill.instructions}, ''), 240)`.as(
            "instructions"
          ),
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

export const mcpSource: SourceResolver = {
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

export const botSource: SourceResolver = {
  key: "bot",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        description: agent.description,
        id: agent.id,
        instructions:
          sql<string>`left(COALESCE(${agent.instructions}, ''), 240)`.as(
            "instructions"
          ),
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

export const memorySource: SourceResolver = {
  key: "memory",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    // Aucune restriction de portée : `searchMemories` (lib/db/queries.ts) ne
    // lit que la mémoire globale, alors qu'un compte peut avoir des souvenirs
    // liés à un bot ou à un projet — qui sont les siens aussi.
    const rows = await database
      .select({
        content: sql<string>`left(COALESCE(${userMemory.content}, ''), 240)`.as(
          "content"
        ),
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

export const commandSource: SourceResolver = {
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

export const planningSource: SourceResolver = {
  key: "planning",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        id: scheduledMessage.id,
        prompt:
          sql<string>`left(COALESCE(${scheduledMessage.prompt}, ''), 240)`.as(
            "prompt"
          ),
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

export const runSource: SourceResolver = {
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

// ── Alertes de veille mAI Search ───────────────────────────────────────────

export const alertSource: SourceResolver = {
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

export const deviceSource: SourceResolver = {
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
