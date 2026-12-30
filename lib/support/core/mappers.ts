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

import { legacyIdentityMatchEnabled } from "../../auth/legacy-identity";
import type {
  SupportAttachment,
  SupportDashboardStats,
  SupportMessage,
  SupportTicket,
} from "../types";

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
  /** Suppression best-effort immédiate d'un objet (doublée par l'outbox durable). */
  deleteStorageObject?: (params: {
    fileKey: string;
    fileUrl?: string;
  }) => Promise<boolean>;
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

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validation centralisée des identifiants UUID du service support. */
export function isValidSupportUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

export const PRIORITY_LABELS: Record<string, string> = {
  high: "Haute",
  low: "Faible",
  medium: "Normale",
  urgent: "Critique / Urgent",
};

export const PRIORITY_COLORS: Record<string, string> = {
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

export function mapDashboardTicketRow(r: Record<string, any>): SupportTicket {
  return mapTicketRow({
    ...r,
    description: "",
    metadata: {},
  });
}

/**
 * Indique si la correspondance héritée par adresse e-mail est autorisée pour
 * les requêtes SQL de propriété des tickets support. Par défaut `false` :
 * seul `actor.id` est accepté tant que `CHAT_OWNER_LEGACY_MATCH` n'est pas
 * explicitement activé.
 */
export function supportOwnerLegacyAllowed(actor: SupportActor): boolean {
  return legacyIdentityMatchEnabled() && Boolean(actor.email?.trim());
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
  if (!supportOwnerLegacyAllowed(actor)) {
    return false;
  }
  const normalizedActorEmail = actor.email.trim().toLowerCase();
  const storedEmail = String(ticket.user_email || "")
    .trim()
    .toLowerCase();
  return (
    storedId.trim().toLowerCase() === normalizedActorEmail ||
    storedEmail === normalizedActorEmail
  );
}

export async function computeTicketAggregations(
  sql: SupportSql,
  actor: SupportActor
): Promise<SupportDashboardStats> {
  const allowLegacy = supportOwnerLegacyAllowed(actor);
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
        WHERE (
          user_id = ${actor.id}
          OR (
            ${allowLegacy}::boolean
            AND (user_id = ${actor.email} OR user_email = ${actor.email})
          )
        )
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
