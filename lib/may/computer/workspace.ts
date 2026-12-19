import "server-only";

import { and, desc, eq, gt, isNull, lte } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  mayComputerFile,
  mayComputerJournalEntry,
  mayComputerQueueEntry,
  mayComputerSession,
  mayComputerWorkspace,
} from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import {
  MAY_COMPUTER_EXPIRY_WARNING_HOURS,
  MAY_COMPUTER_WORKSPACE_QUOTA_BYTES,
  type MayComputerPublicStatusDTO,
  type MayComputerQueueStatus,
  type MayComputerSessionStatus,
  type MayComputerWorkspaceStatus,
  mayIdempotencyKeyForExpiryWarning,
} from "@/lib/may/computer/constants";
import { listUserWorkspaceFiles } from "@/lib/may/computer/files";
import {
  checkComputerVmHealth,
  getOpenComputerIncident,
} from "@/lib/may/computer/health";
import {
  createInstaboxVmClient,
  type InstaboxVmClient,
  resolveSharedMayVmId,
} from "@/lib/may/computer/instabox-client";
import {
  listUserComputerJournal,
  purgeExpiredComputerJournalEntries,
} from "@/lib/may/computer/journal";
import {
  cancelUserComputerSession,
  hostWorkspacePathForUser,
  wrapHostCommandWithPrivilege,
} from "@/lib/may/computer/sessions";
import { shellQuote } from "@/lib/may/computer/shell";
import { getMayChat, insertIdempotentMayMessage } from "@/lib/may/thread";

/**
 * Orchestration de l'espace personnel 1 Go, des avertissements avant
 * expiration (J+7), de l'effacement et de la suppression immédiate au downgrade.
 */

export async function getComputerWorkspaceOverview(
  userId: string
): Promise<MayComputerPublicStatusDTO> {
  const db = await dbReady();
  const [ws, files, sessionRows, queueRows, incident, health] =
    await Promise.all([
      db
        .select()
        .from(mayComputerWorkspace)
        .where(eq(mayComputerWorkspace.userId, userId))
        .limit(1)
        .then((r) => r[0] ?? null),
      listUserWorkspaceFiles(userId),
      db
        .select()
        .from(mayComputerSession)
        .where(eq(mayComputerSession.userId, userId))
        .orderBy(desc(mayComputerSession.createdAt))
        .limit(1)
        .then((r) => r[0] ?? null),
      db
        .select()
        .from(mayComputerQueueEntry)
        .where(
          and(
            eq(mayComputerQueueEntry.userId, userId),
            eq(mayComputerQueueEntry.status, "waiting")
          )
        )
        .orderBy(desc(mayComputerQueueEntry.createdAt))
        .limit(1)
        .then((r) => r[0] ?? null),
      getOpenComputerIncident(),
      checkComputerVmHealth({ probeTelemetry: false }).catch(() => null),
    ]);

  const unavailable =
    (incident &&
      (incident.kind === "vm_unreachable" || incident.kind === "vm_deleted")) ||
    (health !== null && !health.available);

  return {
    available: !unavailable,
    incidentMessage: incident?.publicMessage ?? health?.incidentMessage ?? null,
    queue: queueRows
      ? {
          estimatedWaitSeconds: queueRows.estimatedWaitSeconds,
          position: queueRows.computedPosition,
          status: queueRows.status as MayComputerQueueStatus,
        }
      : null,
    session: sessionRows
      ? {
          startedAt: sessionRows.startedAt?.toISOString() ?? null,
          status: sessionRows.status as MayComputerSessionStatus,
        }
      : null,
    vmStatus: health?.machineStatus ?? null,
    workspace: {
      fileCount: files.length,
      lastActivityAt: ws?.lastActivityAt?.toISOString() ?? null,
      quotaBytes: ws?.quotaBytes ?? MAY_COMPUTER_WORKSPACE_QUOTA_BYTES,
      status: (ws?.status as MayComputerWorkspaceStatus) ?? "active",
      usedBytes: ws?.usedBytes ?? 0,
    },
  };
}

/**
 * Efface complètement l'espace ordinateur d'un utilisateur :
 * - annule la session et la file active,
 * - supprime le dossier `/var/lib/may-computer/workspaces/<slug>` sur la VM,
 * - marque les fichiers supprimés et remet `usedBytes` à 0,
 * - supprime aussi le journal lors d'un downgrade Free ou d'un reset complet May.
 */
export async function eraseUserComputerWorkspace(params: {
  client?: InstaboxVmClient;
  purgeJournal?: boolean;
  reason: "user_erase" | "user_reset" | "downgrade_free";
  userId: string;
}): Promise<{ erasedFiles: number }> {
  await cancelUserComputerSession({
    client: params.client,
    reason: params.reason,
    userId: params.userId,
  }).catch(() => {});

  // Suppression physique du dossier sur la VM si accessible
  try {
    const client = params.client ?? createInstaboxVmClient();
    const vmId = await resolveSharedMayVmId(client);
    const hostDir = hostWorkspacePathForUser(params.userId);
    await client
      .exec(
        vmId,
        {
          cmd: wrapHostCommandWithPrivilege(
            `($PRIV rm -rf ${shellQuote(hostDir)} 2>/dev/null || rm -rf ${shellQuote(hostDir)})`
          ),
        },
        { timeoutMs: 20_000 }
      )
      .catch(() => {});
  } catch {
    // La purge DB doit aboutir même si la VM est temporairement injoignable
  }

  const db = await dbReady();
  const now = new Date();

  const updatedFiles = await db
    .update(mayComputerFile)
    .set({ deletedAt: now, updatedAt: now })
    .where(
      and(
        eq(mayComputerFile.userId, params.userId),
        isNull(mayComputerFile.deletedAt)
      )
    )
    .returning({ id: mayComputerFile.id });

  await db
    .update(mayComputerWorkspace)
    .set({
      erasedAt: now,
      status: "erased",
      updatedAt: now,
      usedBytes: 0,
    })
    .where(eq(mayComputerWorkspace.userId, params.userId));

  if (params.purgeJournal) {
    await db
      .delete(mayComputerJournalEntry)
      .where(eq(mayComputerJournalEntry.userId, params.userId));
  }

  await recordMayAuditEvent({
    action:
      params.reason === "downgrade_free"
        ? "computer_downgrade_purged"
        : "computer_workspace_erased",
    detail: {
      erasedFiles: updatedFiles.length,
      purgeJournal: Boolean(params.purgeJournal),
      reason: params.reason,
    },
    userId: params.userId,
  });

  return { erasedFiles: updatedFiles.length };
}

/**
 * Exécuté par `/api/cron/may` :
 * 1. Envoie un message May discret avertissant des fichiers expirant sous 24 h
 *    et proposant de les sauvegarder dans mAI (Bibliothèque).
 * 2. Supprime physiquement et en base les fichiers expirés (> 7 jours).
 * 3. Purge les entrées de journal expirées (> 7 jours).
 */
export async function processComputerExpirations(options?: {
  client?: InstaboxVmClient;
}): Promise<{
  expiredFiles: number;
  expiredJournal: number;
  warnedUsers: number;
}> {
  const db = await dbReady();
  const now = new Date();
  const warnCutoff = new Date(
    now.getTime() + MAY_COMPUTER_EXPIRY_WARNING_HOURS * 60 * 60 * 1000
  );

  // 1. Avertissements J-1 regroupés par utilisateur
  const expiringSoon = await db
    .select()
    .from(mayComputerFile)
    .where(
      and(
        isNull(mayComputerFile.deletedAt),
        isNull(mayComputerFile.warningSentAt),
        lte(mayComputerFile.expiresAt, warnCutoff),
        gt(mayComputerFile.expiresAt, now)
      )
    )
    .limit(100);

  const byUser = new Map<string, typeof expiringSoon>();
  for (const file of expiringSoon) {
    const arr = byUser.get(file.userId) ?? [];
    arr.push(file);
    byUser.set(file.userId, arr);
  }

  let warnedUsers = 0;
  for (const [userId, files] of byUser.entries()) {
    const chatRow = await getMayChat(userId);
    if (chatRow) {
      const listNames = files
        .slice(0, 6)
        .map((f) => `• ${f.path}`)
        .join("\n");
      const extra =
        files.length > 6
          ? `\n… et ${files.length - 6} autre(s) fichier(s).`
          : "";
      const dayKey = now.toISOString().slice(0, 10);

      await insertIdempotentMayMessage({
        chatId: chatRow.id,
        idempotencyKey: mayIdempotencyKeyForExpiryWarning(userId, dayKey),
        parts: [
          {
            text: `Petit rappel discret : ${files.length > 1 ? "ces fichiers temporaires de mon ordinateur expirent" : "ce fichier temporaire de mon ordinateur expire"} dans moins de 24 heures :\n${listNames}${extra}\n\nSi vous souhaitez en conserver, dites-le-moi pour que je les enregistre dans votre Bibliothèque mAI (ou téléchargez-les depuis Paramètres → May).`,
            type: "text",
          },
        ],
        role: "assistant",
        userId,
      });
    }

    for (const file of files) {
      await db
        .update(mayComputerFile)
        .set({ updatedAt: now, warningSentAt: now })
        .where(eq(mayComputerFile.id, file.id));
    }
    warnedUsers += 1;
  }

  // 2. Suppression des fichiers expirés (> 7 jours)
  const expiredRows = await db
    .select()
    .from(mayComputerFile)
    .where(
      and(
        isNull(mayComputerFile.deletedAt),
        lte(mayComputerFile.expiresAt, now)
      )
    )
    .limit(150);

  let expiredFiles = 0;
  if (expiredRows.length > 0) {
    let client: InstaboxVmClient | null = null;
    let vmId: string | null = null;
    try {
      client = options?.client ?? createInstaboxVmClient();
      vmId = await resolveSharedMayVmId(client);
    } catch {
      client = null;
    }

    const touchedWorkspaces = new Set<string>();
    for (const row of expiredRows) {
      if (client && vmId) {
        const remote = `${hostWorkspacePathForUser(row.userId)}/${row.path}`;
        await client
          .exec(
            vmId,
            {
              cmd: wrapHostCommandWithPrivilege(
                `($PRIV rm -f ${shellQuote(remote)} 2>/dev/null || rm -f ${shellQuote(remote)})`
              ),
            },
            { timeoutMs: 10_000 }
          )
          .catch(() => {});
      }
      await db
        .update(mayComputerFile)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(mayComputerFile.id, row.id));
      touchedWorkspaces.add(row.workspaceId);
      await recordMayAuditEvent({
        action: "computer_file_expired",
        detail: { path: row.path },
        userId: row.userId,
      });
      expiredFiles += 1;
    }

    for (const wsId of touchedWorkspaces) {
      const remaining = await db
        .select({ sizeBytes: mayComputerFile.sizeBytes })
        .from(mayComputerFile)
        .where(
          and(
            eq(mayComputerFile.workspaceId, wsId),
            isNull(mayComputerFile.deletedAt)
          )
        );
      const total = remaining.reduce((s, r) => s + Math.max(0, r.sizeBytes), 0);
      await db
        .update(mayComputerWorkspace)
        .set({ updatedAt: now, usedBytes: total })
        .where(eq(mayComputerWorkspace.id, wsId));
    }
  }

  // 3. Purge journal > 7 jours
  const expiredJournal = await purgeExpiredComputerJournalEntries();

  return { expiredFiles, expiredJournal, warnedUsers };
}

/**
 * Données ordinateur à inclure dans l'export complet May (`exportMayAccountData`).
 */
export async function exportComputerAccountMetadata(userId: string) {
  const [overview, files, journal] = await Promise.all([
    getComputerWorkspaceOverview(userId),
    listUserWorkspaceFiles(userId),
    listUserComputerJournal({ limit: 250, userId }),
  ]);
  return {
    files,
    journal,
    workspace: overview.workspace,
  };
}
