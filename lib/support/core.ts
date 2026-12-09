// Logique métier du support, PARTAGÉE par l'application hôte et `apps/site`.
//
// POURQUOI : `createSupportTicket`, `getTicketsList`, `addTicketResponse`,
// `archiveTicket`, `deleteTicket`, `getSupportStats`, etc. existaient en deux
// copies (≈2 400 lignes) qui avaient divergé : l'une vérifiait l'identité via
// `getMaiUserStrict`, l'autre via `getSessionIdentity`, et une correction de
// sécurité devait être appliquée deux fois — `BUG-H03` est apparu en double.
//
// Ce module ne connaît NI Next, NI la session, NI les helpers de stockage :
// l'appelant fournit la connexion SQL, l'acteur déjà authentifié et les
// adaptateurs (e-mail, URL de pièce jointe). Les fichiers `"use server"` ne
// font plus que résoudre la session locale puis déléguer ici.

import { legacyIdentityMatchEnabled } from "@/lib/auth/legacy-identity";
import {
  getAllowedStatusTransitions,
  SUPPORT_ATTACHMENT_LIMITS,
  type SupportAttachment,
  type SupportDashboardResult,
  type SupportDashboardStats,
  type SupportMessage,
  type SupportStatsData,
  type SupportStatsResult,
  type SupportTicket,
  type SupportTicketDetailsResult,
  type SupportTicketStatus,
  type SupportTicketsListResult,
} from "./types";

/** Connexion SQL minimale (tag de gabarit) : Neon, postgres.js ou un stub. */
export type SupportSql = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Record<string, any>[]>;

export type SupportActor = {
  email: string;
  id: string;
  isAdmin: boolean;
  name: string;
  tier: string;
};

export type SupportTicketEmailPayload = {
  category?: string;
  created_at?: string;
  description?: string;
  id: string;
  isAiGenerated?: boolean;
  priority?: string;
  project?: string;
  status?: string;
  ticket_number?: number;
  title?: string;
  user_email?: string;
  user_id?: string | number;
  user_name?: string;
  user_tier?: string;
};

export type SupportServiceDeps = {
  /** Adresse de la boîte d'administration, ou `null` si non configurée. */
  adminEmail: string | null;
  appUrl: string;
  /** Construit l'URL de téléchargement vérifiée d'une pièce jointe. */
  buildAttachmentUrl: (attachmentId: string) => string;
  sendCreatedEmail?: (params: {
    appUrl: string;
    ticket: SupportTicketEmailPayload;
  }) => Promise<unknown>;
  sendUpdateEmail?: (params: {
    appUrl: string;
    authorRole: "admin" | "user";
    isAiGenerated?: boolean;
    message: string;
    newStatus?: string;
    recipientEmail?: string;
    recipientName?: string;
    ticket: SupportTicketEmailPayload;
  }) => Promise<unknown>;
  actor: SupportActor;
  sql: SupportSql;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PRIORITY_LABELS: Record<string, string> = {
  high: "Haute",
  low: "Faible",
  medium: "Normale",
  urgent: "Critique / Urgent",
};

const PRIORITY_COLORS: Record<string, string> = {
  high: "#f97316",
  low: "#3b82f6",
  medium: "#10b981",
  urgent: "#ef4444",
};

export function parseCount(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const parsed = Number.parseInt(String(value ?? "0"), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function computeAvgResolutionHours(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number.parseFloat(String(value));
  if (!Number.isFinite(parsed)) return null;
  return Math.round(parsed * 10) / 10;
}

// Helpers mapping colonnes → objets
export function mapTicketRow(r: any): SupportTicket {
  return {
    archived_at: r.archived_at ? new Date(r.archived_at).toISOString() : null,
    category: r.category,
    created_at: new Date(r.created_at).toISOString(),
    description: r.description,
    id: r.id,
    is_archived: !!r.is_archived,
    message_count:
      r.message_count === undefined || r.message_count === null
        ? undefined
        : Number.parseInt(String(r.message_count), 10),
    metadata: r.metadata,
    priority: r.priority,
    project: r.project,
    resolved_at: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
    status: r.status,
    ticket_number: r.ticket_number,
    title: r.title,
    updated_at: new Date(r.updated_at).toISOString(),
    user_email: r.user_email,
    user_id: r.user_id,
    user_name: r.user_name,
    user_tier: r.user_tier || "Free",
  };
}

export function mapMessageRow(m: any): SupportMessage {
  return {
    action_type: m.action_type,
    created_at: new Date(m.created_at).toISOString(),
    id: m.id,
    is_ai_generated: !!m.is_ai_generated,
    is_edited: !!m.is_edited,
    message: m.message,
    sender_email: m.sender_email,
    sender_id: m.sender_id,
    sender_name: m.sender_name,
    sender_role: m.sender_role,
    ticket_id: m.ticket_id,
  };
}

export function mapAttachmentRow(
  a: any,
  buildAttachmentUrl: (attachmentId: string) => string
): SupportAttachment {
  return {
    created_at: new Date(a.created_at).toISOString(),
    file_key: a.file_key,
    file_name: a.file_name,
    file_size: Number.parseInt(a.file_size, 10),
    // Les objets sont privés : on renvoie un lien proxy vérifié côté serveur,
    // jamais l'URL de stockage brute enregistrée en base.
    file_url: a.id ? buildAttachmentUrl(String(a.id)) : a.file_url,
    id: a.id,
    message_id: a.message_id,
    mime_type: a.mime_type,
    ticket_id: a.ticket_id,
    uploader_email: a.uploader_email,
    uploader_id: a.uploader_id,
    uploader_role: a.uploader_role,
  };
}

function mapDashboardTicketRow(r: Record<string, any>): SupportTicket {
  return mapTicketRow({
    ...r,
    description: "",
    metadata: {},
  });
}

export function isTicketOwner(
  ticket: { user_id?: any; user_email?: any },
  actor: SupportActor
): boolean {
  const storedId = String(ticket.user_id || "");
  if (storedId === actor.id) {
    return true;
  }
  // Les colonnes historiques contiennent parfois l'e-mail. Cette tolérance
  // n'est active que sous drapeau : sinon une adresse réattribuée ouvrirait
  // les tickets de l'ancien titulaire.
  if (!legacyIdentityMatchEnabled()) {
    return false;
  }
  const storedEmail = String(ticket.user_email || "")
    .trim()
    .toLowerCase();
  return storedId === actor.email || storedEmail === actor.email;
}

async function computeTicketAggregations(
  sql: SupportSql,
  actor: SupportActor
): Promise<SupportDashboardStats> {
  const rows = actor.isAdmin
    ? await sql`
        SELECT
          COUNT(*) FILTER (WHERE is_archived = FALSE)::int AS total,
          COUNT(*)::int AS total_with_archived,
          COUNT(*) FILTER (WHERE is_archived = FALSE AND status = 'open')::int AS open_count,
          COUNT(*) FILTER (WHERE is_archived = FALSE AND status = 'in_progress')::int AS in_progress_count,
          COUNT(*) FILTER (WHERE is_archived = FALSE AND status = 'reopened')::int AS reopened_count,
          COUNT(*) FILTER (WHERE is_archived = FALSE AND status = 'waiting_user')::int AS waiting_count,
          COUNT(*) FILTER (WHERE is_archived = FALSE AND status = 'resolved')::int AS resolved_count,
          COUNT(*) FILTER (WHERE is_archived = FALSE AND status = 'closed')::int AS closed_count,
          COUNT(*) FILTER (WHERE is_archived = TRUE)::int AS archived_count,
          AVG(EXTRACT(EPOCH FROM (resolved_at - created_at)) / 3600)
            FILTER (WHERE resolved_at IS NOT NULL) AS avg_hours
        FROM support_tickets
      `
    : await sql`
        SELECT
          COUNT(*) FILTER (WHERE is_archived = FALSE)::int AS total,
          COUNT(*)::int AS total_with_archived,
          COUNT(*) FILTER (WHERE is_archived = FALSE AND status = 'open')::int AS open_count,
          COUNT(*) FILTER (WHERE is_archived = FALSE AND status = 'in_progress')::int AS in_progress_count,
          COUNT(*) FILTER (WHERE is_archived = FALSE AND status = 'reopened')::int AS reopened_count,
          COUNT(*) FILTER (WHERE is_archived = FALSE AND status = 'waiting_user')::int AS waiting_count,
          COUNT(*) FILTER (WHERE is_archived = FALSE AND status = 'resolved')::int AS resolved_count,
          COUNT(*) FILTER (WHERE is_archived = FALSE AND status = 'closed')::int AS closed_count,
          COUNT(*) FILTER (WHERE is_archived = TRUE)::int AS archived_count,
          AVG(EXTRACT(EPOCH FROM (resolved_at - created_at)) / 3600)
            FILTER (WHERE resolved_at IS NOT NULL) AS avg_hours
        FROM support_tickets
        WHERE (user_id = ${actor.id} OR user_id = ${actor.email} OR user_email = ${actor.email})
      `;

  const agg = rows[0] ?? {};
  const total = parseCount(agg.total);
  const totalWithArchived = parseCount(agg.total_with_archived);
  const open = parseCount(agg.open_count);
  const inProgress = parseCount(agg.in_progress_count);
  const reopened = parseCount(agg.reopened_count);
  const waiting = parseCount(agg.waiting_count);
  const resolved = parseCount(agg.resolved_count);
  const closed = parseCount(agg.closed_count);
  const archived = parseCount(agg.archived_count);
  const resolutionRate =
    total > 0 ? Math.round(((resolved + closed) / total) * 100) : null;
  const avgResolutionHours = computeAvgResolutionHours(agg.avg_hours);

  return {
    archived,
    avgResolutionHours,
    closed,
    inProgress,
    open,
    reopened,
    resolutionRate,
    resolved,
    total,
    totalWithArchived,
    waiting,
  };
}

export type CreateSupportTicketInput = {
  attachmentIds?: string[];
  category: string;
  description: string;
  metadata?: Record<string, any>;
  priority: "low" | "medium" | "high" | "urgent";
  project: string;
  title: string;
};

export type SupportService = ReturnType<typeof createSupportService>;

/**
 * Construit le service support lié à UN acteur authentifié et à UNE connexion.
 * Toutes les méthodes appliquent les contrôles de propriétaire/admin.
 */
export function createSupportService(deps: SupportServiceDeps) {
  const { actor, sql } = deps;

  async function createSupportTicket(data: CreateSupportTicketInput) {
    try {
      if (!data.title?.trim() || !data.description?.trim()) {
        return {
          error: "Le titre et la description sont requis.",
          success: false as const,
        };
      }
      if (data.title.trim().length < 3 || data.title.trim().length > 120) {
        return {
          error: "Le titre doit contenir entre 3 et 120 caractères.",
          success: false as const,
        };
      }

      // 1. Insertion du ticket
      const result = await sql`
        INSERT INTO support_tickets (
          user_id,
          user_email,
          user_name,
          user_tier,
          title,
          description,
          category,
          project,
          priority,
          status,
          metadata
        ) VALUES (
          ${actor.id},
          ${actor.email},
          ${actor.name},
          ${actor.tier},
          ${data.title.trim()},
          ${data.description.trim()},
          ${data.category || "Autre"},
          ${data.project || "mAI Web"},
          ${data.priority || "medium"},
          'open',
          ${JSON.stringify(data.metadata || {})}::jsonb
        )
        RETURNING *
      `;

      const ticket = result[0] as SupportTicket;

      // 2. Création du premier message d'historique
      const msgRes = await sql`
        INSERT INTO support_ticket_messages (
          ticket_id,
          sender_id,
          sender_email,
          sender_name,
          sender_role,
          message,
          action_type
        ) VALUES (
          ${ticket.id},
          ${actor.id},
          ${actor.email},
          ${actor.name},
          'user',
          ${data.description.trim()},
          'created'
        )
        RETURNING id
      `;
      const createdMsgId = msgRes[0]?.id;

      // 2b. Lier les attachments pré-uploadés (si fournis) au message créé
      if (data.attachmentIds && data.attachmentIds.length > 0 && createdMsgId) {
        for (const attId of data.attachmentIds.slice(
          0,
          SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET
        )) {
          try {
            await sql`
              UPDATE support_ticket_attachments
              SET message_id = ${createdMsgId}::uuid
              WHERE id = ${attId}::uuid AND ticket_id IS NULL
                AND (uploader_id = ${actor.id} OR uploader_id = ${actor.email} OR uploader_email = ${actor.email})
            `;
            // fallback si ticket_id était déjà set en attente (upload via /api/support/upload sans ticket)
            await sql`
              UPDATE support_ticket_attachments
              SET ticket_id = ${ticket.id}::uuid, message_id = ${createdMsgId}::uuid
              WHERE id = ${attId}::uuid AND (ticket_id = ${ticket.id}::uuid OR ticket_id IS NULL)
                AND (uploader_id = ${actor.id} OR uploader_id = ${actor.email} OR uploader_email = ${actor.email})
            `;
          } catch {}
        }
      }

      // 3. Envoi du mail admin
      try {
        await deps.sendCreatedEmail?.({
          appUrl: deps.appUrl,
          ticket: {
            category: ticket.category,
            created_at: ticket.created_at,
            description: ticket.description,
            id: ticket.id,
            priority: ticket.priority,
            project: ticket.project,
            status: ticket.status,
            ticket_number: ticket.ticket_number,
            title: ticket.title,
            user_email: ticket.user_email,
            user_id: ticket.user_id,
            user_name: ticket.user_name,
            user_tier: ticket.user_tier,
          },
        });
      } catch (mailErr) {
        console.error("[SUPPORT EMAIL ERROR]", mailErr);
      }

      return {
        success: true as const,
        ticket: mapTicketRow(ticket),
      };
    } catch (error: any) {
      console.error("Erreur lors de la création du ticket:", error);
      return {
        error:
          error?.message ||
          "Une erreur est survenue lors de la création du ticket.",
        success: false as const,
      };
    }
  }

  async function getSupportDashboardData(): Promise<SupportDashboardResult> {
    try {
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
              WHERE (user_id = ${actor.id} OR user_id = ${actor.email} OR user_email = ${actor.email})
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
              WHERE (user_id = ${actor.id} OR user_id = ${actor.email} OR user_email = ${actor.email})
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
        error:
          error?.message ||
          "Impossible de charger le centre de support pour le moment.",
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
            WHERE (t.user_id = ${actor.id} OR t.user_id = ${actor.email} OR t.user_email = ${actor.email})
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
        error: error?.message || "Impossible de récupérer les tickets.",
        success: false,
        tickets: [],
      };
    }
  }

  async function getTicketDetails(
    ticketId: string
  ): Promise<SupportTicketDetailsResult> {
    try {
      if (!UUID_REGEX.test(ticketId)) {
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
        error: error?.message || "Impossible de charger le ticket.",
        success: false,
      };
    }
  }

  async function addTicketResponse({
    ticketId,
    message,
    newStatus,
    isAiGenerated,
    attachmentIds,
  }: {
    ticketId: string;
    message: string;
    newStatus?: SupportTicketStatus;
    isAiGenerated?: boolean;
    attachmentIds?: string[];
  }) {
    try {
      const isAdmin = actor.isAdmin;
      const role = isAdmin ? "admin" : "user";

      // 1. Récupérer ticket actuel
      const ticketRows = await sql`
        SELECT * FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1
      `;
      if (ticketRows.length === 0) {
        return { error: "Ticket introuvable.", success: false as const };
      }
      const ticket = ticketRows[0] as SupportTicket;
      const currentStatus = ticket.status as SupportTicketStatus;

      // Vérif sécurité : seul admin ou owner (fail-closed)
      if (!isAdmin && !isTicketOwner(ticket, actor)) {
        return {
          error: "Vous n'avez pas l'autorisation d'intervenir sur ce ticket.",
          success: false as const,
        };
      }

      const trimmedMsg = message.trim();
      const hasAttachments = !!(attachmentIds && attachmentIds.length > 0);
      if (!trimmedMsg && !newStatus && !hasAttachments) {
        return {
          error:
            "Veuillez fournir un message, un fichier ou un nouveau statut.",
          success: false as const,
        };
      }

      // 2. Validation transition statut : si terminal, seul reopened autorisé
      if (newStatus && newStatus !== currentStatus) {
        const allowed = getAllowedStatusTransitions(currentStatus);
        if (!allowed.includes(newStatus as SupportTicketStatus)) {
          return {
            error:
              currentStatus === "resolved" || currentStatus === "closed"
                ? "Ce ticket est fermé. Seule l'option 'Réouvert' est disponible."
                : `Transition de statut non autorisée : ${currentStatus} → ${newStatus}`,
            success: false as const,
          };
        }
      }

      // 3. Vérif quota fichiers : 5 par rôle par ticket
      if (hasAttachments) {
        try {
          const countRows = await sql`
            SELECT COUNT(*) as cnt FROM support_ticket_attachments
            WHERE ticket_id = ${ticketId}::uuid AND uploader_role = ${role}
          `;
          const existingCount = Number.parseInt(countRows[0]?.cnt || "0", 10);
          if (
            existingCount + (attachmentIds?.length || 0) >
            SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET
          ) {
            return {
              error: `Limite atteinte : ${SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET} fichiers maximum par ${role === "admin" ? "administrateur" : "utilisateur"} pour cette conversation. Vous avez déjà ${existingCount} fichier(s).`,
              success: false as const,
            };
          }
        } catch {}
      }

      // 4. Insérer le message si présent (ou si attachments seuls, créer message vide avec attachments)
      let newMessageId: string | null = null;
      if (trimmedMsg || hasAttachments) {
        const isAi = !!(isAdmin && isAiGenerated);
        const msgText = trimmedMsg || (hasAttachments ? "Fichiers joints" : "");
        const inserted = await sql`
          INSERT INTO support_ticket_messages (
            ticket_id,
            sender_id,
            sender_email,
            sender_name,
            sender_role,
            message,
            action_type,
            is_ai_generated
          ) VALUES (
            ${ticketId}::uuid,
            ${actor.id},
            ${actor.email},
            ${actor.name},
            ${role},
            ${msgText},
            'message',
            ${isAi}
          )
          RETURNING id
        `;
        newMessageId = inserted[0]?.id || null;

        // Lier attachments au nouveau message
        if (newMessageId && attachmentIds && attachmentIds.length > 0) {
          for (const attId of attachmentIds) {
            try {
              await sql`
                UPDATE support_ticket_attachments
                SET message_id = ${newMessageId}::uuid, ticket_id = ${ticketId}::uuid
                WHERE id = ${attId}::uuid
                  AND (uploader_id = ${actor.id} OR uploader_id = ${actor.email} OR uploader_email = ${actor.email})
              `;
            } catch {}
          }
        }
      }

      // 5. Mettre à jour le statut si spécifié
      let statusToApply: SupportTicketStatus =
        (newStatus as SupportTicketStatus) ||
        (currentStatus as SupportTicketStatus);
      // Si admin répond sans changer statut et ticket est open → passe en in_progress
      if (!newStatus && trimmedMsg && isAdmin && currentStatus === "open") {
        statusToApply = "in_progress";
      }

      if (statusToApply !== currentStatus) {
        const isResolvedNow =
          statusToApply === "resolved" || statusToApply === "closed";
        const isReopenedNow = statusToApply === "reopened";
        const isArchivedNow = statusToApply === "archived";

        if (isReopenedNow) {
          await sql`
            UPDATE support_tickets
            SET
              status = ${statusToApply},
              updated_at = NOW(),
              resolved_at = NULL,
              is_archived = FALSE,
              archived_at = NULL
            WHERE id = ${ticketId}::uuid
          `;
        } else if (isArchivedNow) {
          await sql`
            UPDATE support_tickets
            SET
              status = 'archived',
              is_archived = TRUE,
              archived_at = NOW(),
              updated_at = NOW()
            WHERE id = ${ticketId}::uuid
          `;
        } else if (isResolvedNow) {
          await sql`
            UPDATE support_tickets
            SET
              status = ${statusToApply},
              updated_at = NOW(),
              resolved_at = NOW(),
              is_archived = FALSE
            WHERE id = ${ticketId}::uuid
          `;
        } else {
          await sql`
            UPDATE support_tickets
            SET
              status = ${statusToApply},
              updated_at = NOW(),
              is_archived = FALSE,
              archived_at = NULL
            WHERE id = ${ticketId}::uuid
          `;
        }

        // Message système status_change
        const statusLabels: Record<string, string> = {
          archived: "Archivé",
          closed: "Fermé",
          in_progress: "En cours de traitement",
          open: "Ouvert",
          reopened: "Réouvert",
          resolved: "Résolu",
          waiting_user: "En attente de l'utilisateur",
        };

        await sql`
          INSERT INTO support_ticket_messages (
            ticket_id,
            sender_id,
            sender_email,
            sender_name,
            sender_role,
            message,
            action_type
          ) VALUES (
            ${ticketId}::uuid,
            ${actor.id},
            ${actor.email},
            ${actor.name},
            'system',
            ${`Statut mis à jour : ${statusLabels[statusToApply] || statusToApply}`},
            'status_change'
          )
        `;
      } else if (trimmedMsg || hasAttachments) {
        // même si statut inchangé mais message envoyé, toucher updated_at
        await sql`UPDATE support_tickets SET updated_at = NOW() WHERE id = ${ticketId}::uuid`;
      }

      // 6. Emails
      try {
        const emailPayload: SupportTicketEmailPayload = {
          category: ticket.category,
          description: ticket.description,
          id: ticket.id,
          isAiGenerated: !!(isAdmin && isAiGenerated),
          priority: ticket.priority,
          project: ticket.project,
          status: statusToApply,
          ticket_number: ticket.ticket_number,
          title: ticket.title,
          user_email: ticket.user_email,
          user_id: ticket.user_id,
          user_name: ticket.user_name,
        };

        if (isAdmin) {
          await deps.sendUpdateEmail?.({
            appUrl: deps.appUrl,
            authorRole: "admin",
            isAiGenerated: !!isAiGenerated,
            message:
              trimmedMsg ||
              (hasAttachments
                ? "De nouveaux fichiers ont été joints à votre ticket."
                : `Le statut de votre demande est désormais : ${statusToApply}`),
            newStatus:
              statusToApply === currentStatus ? undefined : statusToApply,
            recipientEmail: ticket.user_email,
            recipientName: ticket.user_name,
            ticket: emailPayload,
          });
        } else if (deps.adminEmail) {
          await deps.sendUpdateEmail?.({
            appUrl: deps.appUrl,
            authorRole: "user",
            message:
              trimmedMsg ||
              (hasAttachments
                ? "L'utilisateur a joint de nouveaux fichiers."
                : `L'utilisateur a actualisé le statut en : ${statusToApply}`),
            newStatus:
              statusToApply === currentStatus ? undefined : statusToApply,
            recipientEmail: deps.adminEmail,
            recipientName: "mAI",
            ticket: emailPayload,
          });
        } else {
          // Fail-safe : sans boîte d'administration configurée (ni
          // `SUPPORT_ADMIN_EMAIL` ni allowlist), la copie est sautée.
          console.warn(
            "[SUPPORT] Aucune adresse d'administration configurée : notification utilisateur sautée."
          );
        }
      } catch (err) {
        console.error("[SUPPORT NOTIFICATION EMAIL ERROR]", err);
      }

      return { messageId: newMessageId, success: true as const };
    } catch (error: any) {
      console.error("Erreur lors de l'ajout de la réponse:", error);
      return {
        error:
          error?.message ||
          "Une erreur est survenue lors de l'envoi de la réponse.",
        success: false as const,
      };
    }
  }

  async function updateTicketTitle({
    ticketId,
    newTitle,
  }: {
    ticketId: string;
    newTitle: string;
  }) {
    try {
      const trimmed = newTitle.trim();
      if (trimmed.length < 3 || trimmed.length > 120) {
        return {
          error: "Le titre doit contenir entre 3 et 120 caractères.",
          success: false as const,
        };
      }
      const rows =
        await sql`SELECT * FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1`;
      if (rows.length === 0)
        return { error: "Ticket introuvable.", success: false as const };
      const ticket = rows[0];
      const isAdmin = actor.isAdmin;
      if (!isAdmin && !isTicketOwner(ticket, actor)) {
        return {
          error: "Non autorisé à renommer ce ticket.",
          success: false as const,
        };
      }
      if (ticket.title === trimmed) return { success: true as const };

      await sql`UPDATE support_tickets SET title = ${trimmed}, updated_at = NOW() WHERE id = ${ticketId}::uuid`;
      await sql`
        INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_email, sender_name, sender_role, message, action_type)
        VALUES (${ticketId}::uuid, ${actor.id}, ${actor.email}, ${actor.name}, ${isAdmin ? "admin" : "user"}, ${`Titre renommé : "${trimmed}"`}, 'title_change')
      `;
      return { success: true as const };
    } catch (error: any) {
      console.error("Erreur rename ticket:", error);
      return {
        error: error?.message || "Impossible de renommer le ticket.",
        success: false as const,
      };
    }
  }

  async function archiveTicket({
    ticketId,
    archive,
  }: {
    ticketId: string;
    archive: boolean;
  }) {
    try {
      const rows =
        await sql`SELECT * FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1`;
      if (rows.length === 0)
        return { error: "Ticket introuvable.", success: false as const };
      const ticket = rows[0];
      const isAdmin = actor.isAdmin;
      if (!isAdmin && !isTicketOwner(ticket, actor)) {
        return {
          error: "Non autorisé à archiver ce ticket.",
          success: false as const,
        };
      }

      if (archive) {
        await sql`
          UPDATE support_tickets
          SET status='archived', is_archived=TRUE, archived_at=NOW(), updated_at=NOW()
          WHERE id = ${ticketId}::uuid
        `;
        await sql`
          INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_email, sender_name, sender_role, message, action_type)
          VALUES (${ticketId}::uuid, ${actor.id}, ${actor.email}, ${actor.name}, ${isAdmin ? "admin" : "user"}, 'Ticket archivé', 'archived')
        `;
      } else {
        await sql`
          UPDATE support_tickets
          SET status='open', is_archived=FALSE, archived_at=NULL, updated_at=NOW()
          WHERE id = ${ticketId}::uuid
        `;
        await sql`
          INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_email, sender_name, sender_role, message, action_type)
          VALUES (${ticketId}::uuid, ${actor.id}, ${actor.email}, ${actor.name}, ${isAdmin ? "admin" : "user"}, 'Ticket désarchivé', 'unarchived')
        `;
      }
      return { success: true as const };
    } catch (error: any) {
      console.error("Erreur archive ticket:", error);
      return {
        error: error?.message || "Impossible d'archiver le ticket.",
        success: false as const,
      };
    }
  }

  async function deleteTicket({ ticketId }: { ticketId: string }) {
    try {
      const rows =
        await sql`SELECT * FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1`;
      if (rows.length === 0)
        return { error: "Ticket introuvable.", success: false as const };
      const ticket = rows[0];
      const isAdmin = actor.isAdmin;
      if (!isAdmin && !isTicketOwner(ticket, actor)) {
        return {
          error: "Non autorisé à supprimer ce ticket.",
          success: false as const,
        };
      }

      // Récupérer les clés Z1 pour éventuelle suppression côté API (le cron s'en chargera sinon)
      let fileKeys: string[] = [];
      try {
        const attRows =
          await sql`SELECT file_key, file_url FROM support_ticket_attachments WHERE ticket_id = ${ticketId}::uuid`;
        fileKeys = attRows
          .map((r: any) => r.file_key || r.file_url)
          .filter(Boolean);
      } catch {}

      await sql`DELETE FROM support_tickets WHERE id = ${ticketId}::uuid`;

      return { purgedFileKeys: fileKeys, success: true as const };
    } catch (error: any) {
      console.error("Erreur delete ticket:", error);
      return {
        error: error?.message || "Impossible de supprimer le ticket.",
        success: false as const,
      };
    }
  }

  async function getSupportStats(): Promise<SupportStatsResult> {
    try {
      const isAdmin = actor.isAdmin;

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
              WHERE (user_id = ${actor.id} OR user_id = ${actor.email} OR user_email = ${actor.email})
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
              WHERE (user_id = ${actor.id} OR user_id = ${actor.email} OR user_email = ${actor.email})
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
        error: error?.message || "Impossible de charger les statistiques.",
        success: false,
      };
    }
  }

  async function getTicketAttachments(ticketId: string) {
    try {
      if (!UUID_REGEX.test(ticketId)) {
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
    } catch (e: any) {
      return { attachments: [], error: e?.message, success: false as const };
    }
  }

  return {
    addTicketResponse,
    archiveTicket,
    createSupportTicket,
    deleteTicket,
    getSupportDashboardData,
    getSupportStats,
    getTicketAttachments,
    getTicketDetails,
    getTicketsList,
    updateTicketTitle,
  };
}
