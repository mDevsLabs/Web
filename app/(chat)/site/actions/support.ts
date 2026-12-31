"use server";

// Enveloppe fine : résolution de la session LOCALE puis délégation intégrale au
// module partagé `lib/support/core.ts`. Aucune requête SQL ni règle métier ne
// doit revenir ici — elle existerait alors en double avec `apps/site`.

import { neon } from "@neondatabase/serverless";
import { getSupportAdminEmail, isAdminUser } from "@/lib/auth/admin-policy";
import { isResolvedAdminUser } from "@/lib/auth/admin-policy.server";
import { getMaiUserStrict } from "@/lib/auth/session";
import { dbReady, getHttpSql, getRawClient } from "@/lib/db/queries/connection";
import { isCloudflareRuntime, isNetlifyRuntime } from "@/lib/runtime/platform";
import {
  type SupportTicketEmailPayload as SiteSupportTicketEmailPayload,
  sendSupportTicketCreatedEmail,
  sendSupportTicketUpdateEmail,
} from "@/lib/site/email";
import { getSessionIdentityStrict } from "@/lib/site/session-auth";
import { deleteStorageObject } from "@/lib/storage/private-files";
import { buildSupportAttachmentDownloadUrl } from "@/lib/storage/private-urls";
import {
  createSupportService,
  type SupportActor,
  type SupportService,
  type SupportSql,
} from "@/lib/support/core";
import type {
  SupportDashboardResult,
  SupportStatsResult,
  SupportTicketDetailsResult,
  SupportTicketStatus,
  SupportTicketsListResult,
} from "@/lib/support/types";

const AUTH_REQUIRED = {
  error: "Authentification requise.",
  success: false as const,
};

async function getSql(): Promise<SupportSql> {
  if (isCloudflareRuntime()) {
    try {
      return getHttpSql() as unknown as SupportSql;
    } catch {
      // Repli vers la connexion standard si la configuration HTTP échoue.
    }
  }
  await dbReady();
  const raw = getRawClient();
  if (raw) {
    return raw as unknown as SupportSql;
  }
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
  const netlifyUrl =
    process.env.DEPLOY_PRIME_URL?.trim() ||
    (isNetlifyRuntime() ? process.env.URL?.trim() : undefined);
  if (netlifyUrl) {
    return netlifyUrl.replace(/\/$/, "");
  }
  return "https://m-ai.fr";
}

/**
 * Identité serveur : cache de session `getMaiUser()` d'abord (aucun aller-retour
 * SQL), repli strict sur `users` si le profil n'est pas en cache.
 */
async function resolveSupportUserFast(): Promise<SupportActor | null> {
  const maiUser = await getMaiUserStrict();
  if (maiUser?.id && maiUser.email) {
    const email = maiUser.email.trim().toLowerCase();
    return {
      email,
      id: String(maiUser.id),
      isAdmin: await isResolvedAdminUser({
        email,
        userId: String(maiUser.id),
      }),
      name: String(maiUser.username || email || "Utilisateur"),
      tier: String(maiUser.tier || "Free"),
    };
  }
  const identity = await getSessionIdentityStrict();
  if (!identity) return null;
  const sql = await getSql();
  // `to_jsonb(users)->>'role'` lit la colonne si elle existe et renvoie NULL
  // sinon : un SELECT direct de `role` échouerait en 42703 sur une base qui ne
  // l'a pas encore (la table `users` n'est pas versionnée par Drizzle).
  const rows = await sql`
    SELECT id, email, username, tier, to_jsonb(users)->>'role' AS role
    FROM users WHERE id::text = ${identity.userId}::text LIMIT 1
  `;
  if (rows.length === 0) return null;
  const r = rows[0];
  const email = String(r.email || "")
    .trim()
    .toLowerCase();
  return {
    email,
    id: String(r.id),
    isAdmin: isAdminUser({
      email,
      role: r.role,
      userId: String(r.id),
    }),
    name: String(r.username || email || "Utilisateur"),
    tier: String(r.tier || "Free"),
  };
}

async function getService(): Promise<SupportService | null> {
  const actor = await resolveSupportUserFast();
  if (!actor) return null;

  return createSupportService({
    actor,
    adminEmail: getSupportAdminEmail(),
    appUrl: getAppUrl(),
    buildAttachmentUrl: buildSupportAttachmentDownloadUrl,
    deleteStorageObject: async ({ fileKey, fileUrl }) => {
      if (fileKey.startsWith("reserving:")) return true;
      const res = await deleteStorageObject({
        r2Key: fileKey,
        url: fileUrl ?? null,
      });
      return res.ok;
    },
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
    sql: await getSql(),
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

export async function getSupportDashboardData(): Promise<SupportDashboardResult> {
  // Garde : `getService()` résout l'identité via getMaiUserStrict puis
  // getSessionIdentityStrict ; sans acteur, aucun ticket n'est lu.
  const service = await getService();
  if (!service) {
    return {
      activeCount: 0,
      activeTickets: [],
      authenticated: false,
      historyTickets: [],
      isAdmin: false,
      stats: null,
      success: true,
    };
  }
  return service.getSupportDashboardData();
}

export async function getTicketsList(params: {
  status?: string;
  project?: string;
  priority?: string;
  search?: string;
}): Promise<SupportTicketsListResult> {
  const service = await getService();
  if (!service) return { ...AUTH_REQUIRED, tickets: [] };
  return service.getTicketsList(params);
}

export async function getTicketDetails(
  ticketId: string
): Promise<SupportTicketDetailsResult> {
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

export async function getSupportStats(): Promise<SupportStatsResult> {
  const service = await getService();
  if (!service) return AUTH_REQUIRED;
  return service.getSupportStats();
}

export async function getTicketAttachments(ticketId: string) {
  const service = await getService();
  if (!service) return { ...AUTH_REQUIRED, attachments: [] };
  return service.getTicketAttachments(ticketId);
}
