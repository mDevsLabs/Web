import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  mayComputerIncident,
  mayComputerQueueEntry,
  mayComputerSession,
  mayComputerWorkspace,
} from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import type { MayComputerOwnerScope } from "@/lib/may/computer/constants";
import type { VmTelemetrySnapshot } from "@/lib/may/computer/health";
import { readVmTelemetry } from "@/lib/may/computer/health";
import {
  createInstaboxVmClient,
  type InstaboxVmClient,
  resolveSharedMayVmId,
} from "@/lib/may/computer/instabox-client";
import {
  getActiveOrQueuedSessionForUser,
  startIsolatedUserContainer,
  stopUserComputerContainer,
} from "@/lib/may/computer/sessions";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";

/**
 * File d'attente équitable, concurrence dynamique et anti-abus pour l'ordinateur de May.
 *
 * Règles impératives :
 * - Une seule session par utilisateur ; les tâches May sans ordinateur ne sont
 *   jamais bloquées par cette file.
 * - Concurrence dynamique calculée selon CPU, RAM et disque réels de la VM.
 * - File équitable : ordre d'arrivée corrigé par l'usage récent.
 * - Estimation honnête et révisée (jamais de promesse précise).
 * - Ralentissement progressif en cas d'abus (délais croissants entre sessions),
 *   sans aucun quota produit annoncé.
 */

const AVG_SESSION_TURN_SECONDS = 45;
const CONTAINER_RAM_MB = 768;
const HOST_RAM_RESERVE_MB = 512;
const DISK_SAFETY_RESERVE_BYTES = 2 * 1024 * 1024 * 1024;
const CONTAINER_EPHEMERAL_HEADROOM_BYTES = 256 * 1024 * 1024;

export function computeDynamicConcurrencyLimit(
  telemetry: VmTelemetrySnapshot | null
): number {
  if (!telemetry) {
    // Valeur prudente en l'absence de télémétrie fraîche
    return 2;
  }
  const freeDiskAfterReserve =
    telemetry.diskFreeBytes - DISK_SAFETY_RESERVE_BYTES;
  if (freeDiskAfterReserve < CONTAINER_EPHEMERAL_HEADROOM_BYTES) {
    return 0;
  }

  const byDisk = Math.floor(
    freeDiskAfterReserve / CONTAINER_EPHEMERAL_HEADROOM_BYTES
  );
  const ramFreeMb = telemetry.ramFreeBytes / (1024 * 1024);
  const byRam = Math.floor(
    Math.max(0, ramFreeMb - HOST_RAM_RESERVE_MB) / CONTAINER_RAM_MB
  );
  // 2 conteneurs par cœur CPU max tant que la charge 1m reste modérée
  const byCpu =
    telemetry.load1m > telemetry.cpuCores * 2
      ? 1
      : Math.max(1, telemetry.cpuCores * 2);

  return Math.max(
    0,
    Math.min(byDisk, byRam + telemetry.activeContainers, byCpu, 6)
  );
}

export function computeFairnessScore(params: {
  arrivalMs: number;
  recentUsageSeconds: number;
}): number {
  // Pénalité progressive sur l'usage récent (0.5s de score par seconde récente)
  // pour éviter qu'un utilisateur intensif monopolise la file.
  return params.arrivalMs / 1000 + Math.max(0, params.recentUsageSeconds) * 0.5;
}

export function estimateWaitSeconds(params: {
  concurrencyLimit: number;
  position: number;
}): number {
  if (params.position <= 0) return 0;
  const effectiveSlots = Math.max(1, params.concurrencyLimit);
  const waves = Math.ceil(params.position / effectiveSlots);
  // Arrondi honnête par tranches de 15 s
  return Math.max(15, Math.ceil((waves * AVG_SESSION_TURN_SECONDS) / 15) * 15);
}

export async function recordAbuseAndApplySlowdown(params: {
  client?: InstaboxVmClient;
  reason: string;
  severity?: "warning" | "critical";
  userId: string;
}): Promise<{ cooldownSeconds: number; penaltyLevel: number }> {
  const db = await dbReady();
  const now = new Date();

  const [ws] = await db
    .select()
    .from(mayComputerWorkspace)
    .where(eq(mayComputerWorkspace.userId, params.userId))
    .limit(1);

  const nextLevel = Math.min((ws?.abusePenaltyLevel ?? 0) + 1, 6);
  const cooldownSeconds = Math.min(60 * 2 ** (nextLevel - 1), 3600);
  const cooldownUntil = new Date(now.getTime() + cooldownSeconds * 1000);

  if (ws) {
    await db
      .update(mayComputerWorkspace)
      .set({
        abuseCooldownUntil: cooldownUntil,
        abusePenaltyLevel: nextLevel,
        updatedAt: now,
      })
      .where(eq(mayComputerWorkspace.id, ws.id));
  } else {
    await db
      .insert(mayComputerWorkspace)
      .values({
        abuseCooldownUntil: cooldownUntil,
        abusePenaltyLevel: nextLevel,
        status: "active",
        usedBytes: 0,
        userId: params.userId,
      })
      .onConflictDoNothing();
  }

  // Stoppe immédiatement la session en cours
  await stopUserComputerContainer({
    client: params.client,
    endReason: "abuse_stopped",
    finalStatus: "failed",
    userId: params.userId,
  }).catch(() => {});

  await db
    .update(mayComputerQueueEntry)
    .set({ status: "cancelled", updatedAt: now })
    .where(
      and(
        eq(mayComputerQueueEntry.userId, params.userId),
        eq(mayComputerQueueEntry.status, "waiting")
      )
    )
    .catch(() => {});

  await recordMayAuditEvent({
    action: "computer_abuse_detected",
    detail: {
      cooldownSeconds,
      penaltyLevel: nextLevel,
      reason: params.reason,
    },
    status: "denied",
    userId: params.userId,
  });

  // Trace côté admin (sans exposer d'info d'un utilisateur à un autre)
  await db
    .insert(mayComputerIncident)
    .values({
      adminDetail: {
        cooldownSeconds,
        penaltyLevel: nextLevel,
        reason: params.reason,
        userId: params.userId,
      },
      kind: "abuse_detected",
      publicMessage:
        "Une session a été arrêtée par mesure de sécurité suite à une activité anormale.",
      severity: params.severity ?? "warning",
      status: "resolved",
      resolvedAt: now,
      resolvedBy: "auto-security",
    })
    .catch(() => {});

  return { cooldownSeconds, penaltyLevel: nextLevel };
}

export async function recordSessionUsageSeconds(params: {
  seconds: number;
  userId: string;
}): Promise<void> {
  const db = await dbReady();
  const add = Math.max(0, Math.round(params.seconds));
  if (add === 0) return;
  await db
    .update(mayComputerWorkspace)
    .set({
      recentUsageSeconds: sql`${mayComputerWorkspace.recentUsageSeconds} + ${add}`,
      updatedAt: new Date(),
    })
    .where(eq(mayComputerWorkspace.userId, params.userId))
    .catch(() => {});
}

export type QueueAdmissionResult =
  | {
      admitted: true;
      session: typeof mayComputerSession.$inferSelect;
    }
  | {
      admitted: false;
      estimatedWaitSeconds: number;
      message: string;
      position: number;
      reason: "cooldown" | "queued";
    };

/**
 * Demande une session ordinateur pour un utilisateur via la file équitable :
 * - Vérifie le ralentissement progressif anti-abus éventuel.
 * - Réutilise la session active unique si elle existe déjà.
 * - Sinon compare l'occupation réelle de la VM à la concurrence dynamique et
 *   admet ou place en file d'attente équitable avec position et estimation.
 */
export async function acquireComputerSessionThroughQueue(params: {
  chatId?: string | null;
  client?: InstaboxVmClient;
  ownerScope?: MayComputerOwnerScope;
  runId?: string | null;
  userId: string;
}): Promise<QueueAdmissionResult> {
  const ownerScope: MayComputerOwnerScope = params.ownerScope ?? "may";
  const db = await dbReady();
  const now = new Date();

  const [ws] = await db
    .select()
    .from(mayComputerWorkspace)
    .where(eq(mayComputerWorkspace.userId, params.userId))
    .limit(1);

  if (
    ws?.abuseCooldownUntil &&
    ws.abuseCooldownUntil.getTime() > now.getTime()
  ) {
    const waitSec = Math.ceil(
      (ws.abuseCooldownUntil.getTime() - now.getTime()) / 1000
    );
    return {
      admitted: false,
      estimatedWaitSeconds: waitSec,
      message: `L'ordinateur de May applique un délai temporaire avant la prochaine session (environ ${Math.max(1, Math.ceil(waitSec / 60))} minute(s)).`,
      position: 0,
      reason: "cooldown",
    };
  }

  const existing = await getActiveOrQueuedSessionForUser(
    params.userId,
    ownerScope
  );
  if (existing && existing.status === "active") {
    return { admitted: true, session: existing };
  }

  const client = params.client ?? createInstaboxVmClient();
  const vmId = await resolveSharedMayVmId(client);
  const machine = await client.getMachine(vmId);
  const telemetry =
    machine.status === "running"
      ? await readVmTelemetry(client, vmId).catch(() => null)
      : null;

  const limit = computeDynamicConcurrencyLimit(telemetry);
  const activeCountRows = await db
    .select({ id: mayComputerSession.id })
    .from(mayComputerSession)
    .where(eq(mayComputerSession.status, "active"));
  const activeCount = activeCountRows.length;

  const waitingRows = await db
    .select()
    .from(mayComputerQueueEntry)
    .where(eq(mayComputerQueueEntry.status, "waiting"));

  const recentUsage = ws?.recentUsageSeconds ?? 0;

  if (activeCount < limit && waitingRows.length === 0) {
    const session = await startIsolatedUserContainer({
      chatId: params.chatId ?? null,
      client,
      ownerScope,
      runId: params.runId ?? null,
      sessionId: existing?.id,
      userId: params.userId,
    });
    return { admitted: true, session };
  }

  // Place ou met à jour l'entrée en file équitable
  let sessionId = existing?.id;
  if (!sessionId) {
    const [queuedSess] = await db
      .insert(mayComputerSession)
      .values({
        chatId: params.chatId ?? null,
        ownerScope,
        runId: params.runId ?? null,
        status: "queued",
        userId: params.userId,
      })
      .returning({ id: mayComputerSession.id });
    sessionId = queuedSess.id;
  }

  const score = computeFairnessScore({
    arrivalMs: now.getTime(),
    recentUsageSeconds: recentUsage,
  });

  await db
    .insert(mayComputerQueueEntry)
    .values({
      computedPosition: waitingRows.length + 1,
      estimatedWaitSeconds: estimateWaitSeconds({
        concurrencyLimit: limit,
        position: waitingRows.length + 1,
      }),
      fairnessScore: score,
      recentUsageSeconds: recentUsage,
      runId: params.runId ?? null,
      sessionId,
      status: "waiting",
      userId: params.userId,
    })
    .onConflictDoUpdate({
      set: {
        updatedAt: now,
      },
      target: mayComputerQueueEntry.sessionId,
    });

  // Recalcule les positions équitables pour tous les éléments en attente
  const refreshed = await db
    .select()
    .from(mayComputerQueueEntry)
    .where(eq(mayComputerQueueEntry.status, "waiting"));
  refreshed.sort((a, b) => a.fairnessScore - b.fairnessScore);

  let userPos = refreshed.length;
  let userEst = estimateWaitSeconds({
    concurrencyLimit: limit,
    position: userPos,
  });

  for (let i = 0; i < refreshed.length; i += 1) {
    const pos = i + 1;
    const est = estimateWaitSeconds({ concurrencyLimit: limit, position: pos });
    const entry = refreshed[i];
    await db
      .update(mayComputerQueueEntry)
      .set({
        computedPosition: pos,
        estimatedWaitSeconds: est,
        updatedAt: now,
      })
      .where(eq(mayComputerQueueEntry.id, entry.id));

    if (entry.userId === params.userId) {
      userPos = pos;
      userEst = est;
    }
  }

  // Si une place s'est libérée et que l'utilisateur est en tête de file, on admet tout de suite
  if (activeCount < limit && refreshed[0]?.userId === params.userId) {
    await db
      .update(mayComputerQueueEntry)
      .set({
        computedPosition: 0,
        estimatedWaitSeconds: 0,
        status: "admitted",
        updatedAt: now,
      })
      .where(eq(mayComputerQueueEntry.id, refreshed[0].id));

    const session = await startIsolatedUserContainer({
      chatId: params.chatId ?? null,
      client,
      ownerScope,
      runId: params.runId ?? null,
      sessionId,
      userId: params.userId,
    });
    return { admitted: true, session };
  }

  await recordMayAuditEvent({
    action: "computer_session_queued",
    detail: { estimatedWaitSeconds: userEst, position: userPos },
    runId: params.runId ?? null,
    userId: params.userId,
  });

  await publishMayRealtimeEvent(params.userId, {
    payload: {
      estimatedWaitSeconds: userEst,
      position: userPos,
      status: "waiting",
    },
    type: "computer_queue",
  }).catch(() => {});

  return {
    admitted: false,
    estimatedWaitSeconds: userEst,
    message: `L'ordinateur est actuellement occupé (position ${userPos}, attente estimée environ ${Math.max(1, Math.ceil(userEst / 60))} minute(s)).`,
    position: userPos,
    reason: "queued",
  };
}
