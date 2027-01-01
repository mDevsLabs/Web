import type {
  SupportAttachment,
  SupportDashboardResult,
  SupportMessage,
  SupportStatsData,
  SupportStatsResult,
  SupportTicket,
  SupportTicketDetailsResult,
  SupportTicketsListResult,
} from "../types";
import {
  computeTicketAggregations,
  isTicketOwner,
  isValidSupportUuid,
  mapAttachmentRow,
  mapDashboardTicketRow,
  mapMessageRow,
  mapTicketRow,
  PRIORITY_COLORS,
  PRIORITY_LABELS,
  parseCount,
  type SupportServiceDeps,
  supportOwnerLegacyAllowed,
} from "./mappers";

export function createSupportReadActions(deps: SupportServiceDeps) {
  const { actor, sql } = deps;

  async function getSupportDashboardData(): Promise<SupportDashboardResult> {
    try {
      const allowLegacy = supportOwnerLegacyAllowed(actor);
      const [stats, activeRows, historyRows] = await Promise.all([
        computeTicketAggregations(sql, actor),
        actor.isAdmin
          ? sql`
              SELECT
                id, ticket_number, user_id, user_email, user_name, user_tier,
                title, category, project, priority, status, is_archived,
                created_at, updated_at, resolved_at, archived_at
              FROM support_tickets
              WHERE is_archived = FALSE
                AND status IN ('open', 'in_progress', 'waiting_user', 'reopened')
              ORDER BY updated_at DESC
              LIMIT 6
            `
          : sql`
              SELECT
                id, ticket_number, user_id, user_email, user_name, user_tier,
                title, category, project, priority, status, is_archived,
                created_at, updated_at, resolved_at, archived_at
              FROM support_tickets
              WHERE (
                user_id = ${actor.id}
                OR (
                  ${allowLegacy}::boolean
                  AND (user_id = ${actor.email} OR user_email = ${actor.email})
                )
              )
                AND is_archived = FALSE
                AND status IN ('open', 'in_progress', 'waiting_user', 'reopened')
              ORDER BY updated_at DESC
              LIMIT 6
            `,
        actor.isAdmin
          ? sql`
              SELECT
                id, ticket_number, user_id, user_email, user_name, user_tier,
                title, category, project, priority, status, is_archived,
                created_at, updated_at, resolved_at, archived_at
              FROM support_tickets
              WHERE is_archived = FALSE
                AND status NOT IN ('open', 'in_progress', 'waiting_user', 'reopened')
              ORDER BY updated_at DESC
              LIMIT 8
            `
          : sql`
              SELECT
                id, ticket_number, user_id, user_email, user_name, user_tier,
                title, category, project, priority, status, is_archived,
                created_at, updated_at, resolved_at, archived_at
              FROM support_tickets
              WHERE (
                user_id = ${actor.id}
                OR (
                  ${allowLegacy}::boolean
                  AND (user_id = ${actor.email} OR user_email = ${actor.email})
                )
              )
                AND is_archived = FALSE
                AND status NOT IN ('open', 'in_progress', 'waiting_user', 'reopened')
              ORDER BY updated_at DESC
              LIMIT 8
            `,
      ]);

      return {
        activeCount:
          stats.open + stats.inProgress + stats.reopened + stats.waiting,
        activeTickets: activeRows.map(mapDashboardTicketRow),
        authenticated: true,
        historyTickets: historyRows.map(mapDashboardTicketRow),
        isAdmin: actor.isAdmin,
        stats,
        success: true,
      };
    } catch (error: any) {
      console.error("Erreur lors du chargement du dashboard support:", error);
      return {
        activeCount: 0,
        activeTickets: [],
        authenticated: true,
        error: "Impossible de charger le centre de support pour le moment.",
        historyTickets: [],
        isAdmin: false,
        stats: null,
        success: false,
      };
    }
  }

  async function getTicketsList({
    status,
    project,
    priority,
    search,
  }: {
    status?: string;
    project?: string;
    priority?: string;
    search?: string;
  }): Promise<SupportTicketsListResult> {
    try {
      const isAdmin = actor.isAdmin;

      const effectiveStatus = status || "all";
      const isArchived = effectiveStatus === "archived";
      const hasStatus = !isArchived && effectiveStatus !== "all";
      const statusValue = hasStatus ? effectiveStatus : "";
      const hasProject = Boolean(project && project !== "all");
      const projectValue = hasProject && project ? project : "";
      const hasPriority = Boolean(priority && priority !== "all");
      const priorityValue = hasPriority && priority ? priority : "";
      const trimmedSearch = (search || "").trim();
      const hasSearch = trimmedSearch.length > 0;
      const searchLike = `%${trimmedSearch}%`;

      const allowLegacy = supportOwnerLegacyAllowed(actor);
      const rows = isAdmin
        ? await sql`
            SELECT
              t.*,
              COALESCE(mc.cnt, 0) AS message_count
            FROM support_tickets t
            LEFT JOIN LATERAL (
              SELECT COUNT(*)::int AS cnt
              FROM support_ticket_messages m
              WHERE m.ticket_id = t.id
            ) mc ON TRUE
            WHERE t.is_archived = ${isArchived}
              AND (${!hasStatus}::boolean OR t.status = ${statusValue})
              AND (${!hasProject}::boolean OR t.project = ${projectValue})
              AND (${!hasPriority}::boolean OR t.priority = ${priorityValue})
              AND (
                ${!hasSearch}::boolean
                OR t.title ILIKE ${searchLike}
                OR t.user_name ILIKE ${searchLike}
                OR t.user_email ILIKE ${searchLike}
                OR t.ticket_number::text = ${trimmedSearch}
              )
            ORDER BY t.updated_at DESC
          `
        : await sql`
            SELECT
              t.*,
              COALESCE(mc.cnt, 0) AS message_count
            FROM support_tickets t
            LEFT JOIN LATERAL (
              SELECT COUNT(*)::int AS cnt
              FROM support_ticket_messages m
              WHERE m.ticket_id = t.id
            ) mc ON TRUE
            WHERE (
              t.user_id = ${actor.id}
              OR (
                ${allowLegacy}::boolean
                AND (t.user_id = ${actor.email} OR t.user_email = ${actor.email})
              )
            )
              AND t.is_archived = ${isArchived}
              AND (${!hasStatus}::boolean OR t.status = ${statusValue})
              AND (${!hasProject}::boolean OR t.project = ${projectValue})
              AND (${!hasPriority}::boolean OR t.priority = ${priorityValue})
              AND (
                ${!hasSearch}::boolean
                OR t.title ILIKE ${searchLike}
                OR t.ticket_number::text = ${trimmedSearch}
              )
            ORDER BY t.updated_at DESC
          `;

      return {
        isAdmin,
        success: true,
        tickets: rows.map((r) => mapTicketRow(r)),
      };
    } catch (error: any) {
      console.error("Erreur lors de la récupération des tickets:", error);
      return {
        error: "Impossible de récupérer les tickets.",
        success: false,
        tickets: [],
      };
    }
  }

  async function getTicketDetails(
    ticketId: string
  ): Promise<SupportTicketDetailsResult> {
    try {
      if (!isValidSupportUuid(ticketId)) {
        return { error: "Ticket introuvable.", success: false };
      }
      const isAdmin = actor.isAdmin;

      const ticketRows = await sql`
        SELECT * FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1
      `;

      if (ticketRows.length === 0) {
        return { error: "Ticket introuvable.", success: false };
      }

      const r = ticketRows[0];

      // Vérif sécurité : seul admin ou owner (fail-closed)
      if (!isAdmin && !isTicketOwner(r, actor)) {
        return {
          error: "Vous n'avez pas l'autorisation d'accéder à ce ticket.",
          success: false,
        };
      }

      const [messagesRows, attachmentsRows] = await Promise.all([
        sql`
          SELECT * FROM support_ticket_messages
          WHERE ticket_id = ${ticketId}::uuid
          ORDER BY created_at ASC
        `,
        sql`
          SELECT * FROM support_ticket_attachments
          WHERE ticket_id = ${ticketId}::uuid
          ORDER BY created_at ASC
        `.catch(() => [] as Record<string, any>[]),
      ]);

      const ticket: SupportTicket = mapTicketRow(r);
      const messages: SupportMessage[] = messagesRows.map((m) =>
        mapMessageRow(m)
      );
      const attachments: SupportAttachment[] = attachmentsRows.map((a) =>
        mapAttachmentRow(a, deps.buildAttachmentUrl)
      );

      // Attacher les fichiers à leurs messages pour affichage timeline
      const attachmentsByMessage = new Map<string, SupportAttachment[]>();
      for (const a of attachments) {
        const mid = a.message_id || "__ticket__";
        const bucket = attachmentsByMessage.get(mid);
        if (bucket) {
          bucket.push(a);
        } else {
          attachmentsByMessage.set(mid, [a]);
        }
      }
      const messagesWithAttachments: SupportMessage[] = messages.map((m) => ({
        ...m,
        attachments: attachmentsByMessage.get(m.id) || [],
      }));

      return {
        attachments,
        isAdmin,
        messages: messagesWithAttachments,
        success: true,
        ticket,
      };
    } catch (error: any) {
      console.error("Erreur lors de la récupération du ticket:", error);
      return {
        error: "Impossible de charger le ticket.",
        success: false,
      };
    }
  }

  async function getSupportStats(): Promise<SupportStatsResult> {
    try {
      const isAdmin = actor.isAdmin;

      const allowLegacy = supportOwnerLegacyAllowed(actor);
      const [agg, breakdownRows, timelineRows] = await Promise.all([
        computeTicketAggregations(sql, actor),
        isAdmin
          ? sql`
              SELECT
                GROUPING(project)::int AS g_project,
                GROUPING(priority)::int AS g_priority,
                GROUPING(category)::int AS g_category,
                project,
                priority,
                category,
                COUNT(*)::int AS count
              FROM support_tickets
              WHERE is_archived = FALSE
              GROUP BY GROUPING SETS ((project), (priority), (category))
            `
          : sql`
              SELECT
                GROUPING(project)::int AS g_project,
                GROUPING(priority)::int AS g_priority,
                GROUPING(category)::int AS g_category,
                project,
                priority,
                category,
                COUNT(*)::int AS count
              FROM support_tickets
              WHERE (
                user_id = ${actor.id}
                OR (
                  ${allowLegacy}::boolean
                  AND (user_id = ${actor.email} OR user_email = ${actor.email})
                )
              )
                AND is_archived = FALSE
              GROUP BY GROUPING SETS ((project), (priority), (category))
            `,
        isAdmin
          ? sql`
              SELECT
                TO_CHAR(DATE(created_at), 'DD/MM') AS date_label,
                COUNT(*)::int AS total_created,
                COUNT(*) FILTER (WHERE status IN ('resolved', 'closed'))::int AS total_resolved
              FROM support_tickets
              WHERE created_at >= NOW() - INTERVAL '14 days'
              GROUP BY DATE(created_at), TO_CHAR(DATE(created_at), 'DD/MM')
              ORDER BY DATE(created_at) ASC
            `
          : sql`
              SELECT
                TO_CHAR(DATE(created_at), 'DD/MM') AS date_label,
                COUNT(*)::int AS total_created,
                COUNT(*) FILTER (WHERE status IN ('resolved', 'closed'))::int AS total_resolved
              FROM support_tickets
              WHERE (
                user_id = ${actor.id}
                OR (
                  ${allowLegacy}::boolean
                  AND (user_id = ${actor.email} OR user_email = ${actor.email})
                )
              )
                AND created_at >= NOW() - INTERVAL '14 days'
              GROUP BY DATE(created_at), TO_CHAR(DATE(created_at), 'DD/MM')
              ORDER BY DATE(created_at) ASC
            `,
      ]);

      const byProject: { name: string; value: number }[] = [];
      const byPriority: {
        color: string;
        key: string;
        name: string;
        value: number;
      }[] = [];
      const byCategory: { name: string; value: number }[] = [];

      for (const r of breakdownRows) {
        const value = parseCount(r.count);
        if (parseCount(r.g_project) === 0 && r.project !== null) {
          byProject.push({ name: String(r.project), value });
        } else if (parseCount(r.g_priority) === 0 && r.priority !== null) {
          const key = String(r.priority);
          byPriority.push({
            color: PRIORITY_COLORS[key] || "#8b5cf6",
            key,
            name: PRIORITY_LABELS[key] || key,
            value,
          });
        } else if (parseCount(r.g_category) === 0 && r.category !== null) {
          byCategory.push({ name: String(r.category), value });
        }
      }

      byProject.sort((a, b) => b.value - a.value);
      byCategory.sort((a, b) => b.value - a.value);

      const timeline = timelineRows.map((r) => ({
        crees: parseCount(r.total_created),
        date: String(r.date_label ?? ""),
        resolus: parseCount(r.total_resolved),
      }));

      const stats: SupportStatsData = {
        archived: agg.archived,
        avgResolutionHours: agg.avgResolutionHours,
        byCategory,
        byPriority,
        byProject,
        closed: agg.closed,
        inProgress: agg.inProgress,
        open: agg.open,
        reopened: agg.reopened,
        resolutionRate: agg.resolutionRate,
        resolved: agg.resolved,
        timeline,
        total: agg.total,
        totalWithArchived: agg.totalWithArchived,
        waiting: agg.waiting,
      };

      return { isAdmin, stats, success: true };
    } catch (error: any) {
      console.error("Erreur lors de la récupération des stats support:", error);
      return {
        error: "Impossible de charger les statistiques.",
        success: false,
      };
    }
  }

  async function getTicketAttachments(ticketId: string) {
    try {
      if (!isValidSupportUuid(ticketId)) {
        return {
          attachments: [],
          error: "Ticket introuvable.",
          success: false as const,
        };
      }
      const ticketRows =
        await sql`SELECT user_id, user_email FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1`;
      if (ticketRows.length === 0)
        return {
          attachments: [],
          error: "Ticket introuvable.",
          success: false as const,
        };
      if (!actor.isAdmin && !isTicketOwner(ticketRows[0], actor)) {
        return {
          attachments: [],
          error: "Non autorisé.",
          success: false as const,
        };
      }
      const rows =
        await sql`SELECT * FROM support_ticket_attachments WHERE ticket_id = ${ticketId}::uuid ORDER BY created_at ASC`;
      return {
        attachments: rows.map((r) =>
          mapAttachmentRow(r, deps.buildAttachmentUrl)
        ),
        success: true as const,
      };
    } catch (error: any) {
      console.error(
        "Erreur lors de la récupération des pièces jointes:",
        error
      );
      return {
        attachments: [],
        error: "Impossible de charger les pièces jointes.",
        success: false as const,
      };
    }
  }

  return {
    getSupportDashboardData,
    getSupportStats,
    getTicketAttachments,
    getTicketDetails,
    getTicketsList,
  };
}
