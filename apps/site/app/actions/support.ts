"use server";

// Enveloppe fine de l'app Site : résolution de la session LOCALE puis
// délégation intégrale au module partagé `lib/support/core.ts`. Aucune requête
// SQL ni règle métier ne doit revenir ici — elle existerait en double avec
// `app/(chat)/site/actions/support.ts`.

import { neon } from "@neondatabase/serverless";
import {
  buildSupportDownloadUrl,
  getSupportAdminEmail,
  isAdminUser,
} from "@/app/actions/support-utils";
import {
  sendSupportTicketCreatedEmail,
  sendSupportTicketUpdateEmail,
  type SupportTicketEmailPayload as SiteSupportTicketEmailPayload,
} from "@/lib/email";
import { getSessionIdentity } from "@/lib/session-auth";
import {
  createSupportService,
  type SupportActor,
  type SupportService,
  type SupportSql,
} from "../../../../lib/support/core";
import type { SupportTicketStatus } from "../../../../lib/support/types";

const AUTH_REQUIRED = {
  error: "Authentification requise.",
  success: false as const,
};

function getSql(): SupportSql {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("La variable d'environnement DATABASE_URL est manquante.");
  }
  return neon(databaseUrl) as unknown as SupportSql;
}

function getAppUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return "https://m-ai.fr";
}

/**
 * Identité serveur : dérivée du JWT de session signé, jamais des paramètres
 * fournis par le client.
 */
async function resolveSupportUser(
  sql: SupportSql
): Promise<SupportActor | null> {
  const identity = await getSessionIdentity();
  if (!identity) return null;
  const rows = await sql`
    SELECT id, email, username, tier FROM users WHERE id::text = ${identity.userId}::text LIMIT 1
  `;
  if (rows.length === 0) return null;
  const r = rows[0];
  const email = String(r.email || "")
    .trim()
    .toLowerCase();
  return {
    email,
    id: String(r.id),
    isAdmin: isAdminUser(email),
    name: String(r.username || email || "Utilisateur"),
    tier: String(r.tier || "Free"),
  };
}

async function getService(): Promise<SupportService | null> {
  const sql = getSql();
  const actor = await resolveSupportUser(sql);
  if (!actor) return null;

  return createSupportService({
    actor,
    adminEmail: getSupportAdminEmail(),
    appUrl: getAppUrl(),
    buildAttachmentUrl: buildSupportDownloadUrl,
    sendCreatedEmail: (params) =>
      sendSupportTicketCreatedEmail({
        appUrl: params.appUrl,
        ticket: params.ticket as unknown as SiteSupportTicketEmailPayload,
      }),
    sendUpdateEmail: (params) =>
      sendSupportTicketUpdateEmail({
        appUrl: params.appUrl,
        authorRole: params.authorRole,
        isAiGenerated: params.isAiGenerated,
        message: params.message,
        newStatus: params.newStatus,
        recipientEmail: params.recipientEmail || "",
        recipientName: params.recipientName || "",
        ticket: params.ticket as unknown as SiteSupportTicketEmailPayload,
      }),
    sql,
  });
}

export async function createSupportTicket(data: {
  title: string;
  description: string;
  category: string;
  project: string;
  priority: "low" | "medium" | "high" | "urgent";
  metadata?: Record<string, any>;
  attachmentIds?: string[];
}) {
  const service = await getService();
  if (!service) return AUTH_REQUIRED;
  return service.createSupportTicket(data);
}

export async function getTicketsList(params: {
  status?: string;
  project?: string;
  priority?: string;
  search?: string;
}) {
  const service = await getService();
  if (!service) return { ...AUTH_REQUIRED, tickets: [] };
  return service.getTicketsList(params);
}

export async function getTicketDetails(ticketId: string) {
  const service = await getService();
  if (!service) return AUTH_REQUIRED;
  return service.getTicketDetails(ticketId);
}

export async function addTicketResponse(params: {
  ticketId: string;
  message: string;
  newStatus?: SupportTicketStatus;
  isAiGenerated?: boolean;
  attachmentIds?: string[];
}) {
  const service = await getService();
  if (!service) return AUTH_REQUIRED;
  return service.addTicketResponse(params);
}

export async function updateTicketTitle(params: {
  ticketId: string;
  newTitle: string;
}) {
  const service = await getService();
  if (!service) return AUTH_REQUIRED;
  return service.updateTicketTitle(params);
}

export async function archiveTicket(params: {
  ticketId: string;
  archive: boolean;
}) {
  const service = await getService();
  if (!service) return AUTH_REQUIRED;
  return service.archiveTicket(params);
}

export async function deleteTicket(params: { ticketId: string }) {
  const service = await getService();
  if (!service) return AUTH_REQUIRED;
  return service.deleteTicket(params);
}

export async function getSupportStats() {
  const service = await getService();
  if (!service) return AUTH_REQUIRED;
  return service.getSupportStats();
}

export async function getTicketAttachments(ticketId: string) {
  const service = await getService();
  if (!service) return { ...AUTH_REQUIRED, attachments: [] };
  return service.getTicketAttachments(ticketId);
}
