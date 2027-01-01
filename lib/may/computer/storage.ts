import "server-only";

import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  mayComputerFile,
  mayComputerSession,
  mayComputerWorkspace,
} from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import {
  MAY_COMPUTER_VM_CLEANUP_TRIGGER_BYTES,
  MAY_COMPUTER_VM_SAFETY_RESERVE_BYTES,
  MAY_COMPUTER_VM_TOTAL_BYTES,
} from "@/lib/may/computer/constants";
import { readVmTelemetry } from "@/lib/may/computer/health";
import {
  createInstaboxVmClient,
  type InstaboxVmClient,
  resolveSharedMayVmId,
} from "@/lib/may/computer/instabox-client";
import {
  buildHostPrivilegePrelude,
  hostWorkspacePathForUser,
  wrapHostCommandWithPrivilege,
} from "@/lib/may/computer/sessions";
import { shellQuote } from "@/lib/may/computer/shell";

/**
 * Gestion du budget disque strict de 20 Go sur l'unique VM Instabox.
 *
 * Règles impératives :
 * - Toujours conserver au moins 2 Go libres (`MAY_COMPUTER_VM_SAFETY_RESERVE_BYTES`).
 * - À l'approche du seuil : nettoyage agressif des caches (conteneurs arrêtés,
 *   build cache, journaux système, caches tmp), puis éviction des espaces
 *   inactifs les plus anciens.
 * - Jamais d'écriture autorisée si la marge de 2 Go ne peut pas être garantie.
 */

export async function runAggressiveCacheCleanup(params?: {
  client?: InstaboxVmClient;
  vmId?: string;
}): Promise<void> {
  const client = params?.client ?? createInstaboxVmClient();
  const vmId = params?.vmId ?? (await resolveSharedMayVmId(client));

  const cleanupCmd = [
    buildHostPrivilegePrelude(),
    "$DOCKER container prune -f >/dev/null 2>&1 || true",
    "$DOCKER builder prune -af >/dev/null 2>&1 || true",
    "$DOCKER volume prune -f >/dev/null 2>&1 || true",
    "$PRIV rm -rf /tmp/may-* /var/tmp/may-* /var/cache/apt/archives/*.deb 2>/dev/null || rm -rf /tmp/may-* /var/tmp/may-* 2>/dev/null || true",
    "$PRIV journalctl --vacuum-size=50M >/dev/null 2>&1 || true",
  ].join(" ; ");

  await client.exec(vmId, { cmd: cleanupCmd }, { timeoutMs: 30_000 });
}

export async function evictOldestInactiveWorkspaces(params: {
  client?: InstaboxVmClient;
  maxToEvict?: number;
  vmId?: string;
}): Promise<{ evictedCount: number; freedBytes: number }> {
  const db = await dbReady();
  const client = params.client ?? createInstaboxVmClient();
  const vmId = params.vmId ?? (await resolveSharedMayVmId(client));

  // Liste des utilisateurs ayant une session active/en file : jamais évincés en plein usage
  const activeSessionRows = await db
    .select({ userId: mayComputerSession.userId })
    .from(mayComputerSession)
    .where(
      inArray(mayComputerSession.status, ["queued", "starting", "active"])
    );
  const busyUsers = new Set(activeSessionRows.map((r) => r.userId));

  const candidates = await db
    .select()
    .from(mayComputerWorkspace)
    .where(eq(mayComputerWorkspace.status, "active"))
    .orderBy(asc(mayComputerWorkspace.lastActivityAt))
    .limit(30);

  let evictedCount = 0;
  let freedBytes = 0;
  const maxToEvict = params.maxToEvict ?? 10;

  for (const ws of candidates) {
    if (evictedCount >= maxToEvict) break;
    if (busyUsers.has(ws.userId)) continue;

    const hostDir = hostWorkspacePathForUser(ws.userId);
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

    const now = new Date();
    await db
      .update(mayComputerFile)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        and(
          eq(mayComputerFile.workspaceId, ws.id),
          isNull(mayComputerFile.deletedAt)
        )
      );

    await db
      .update(mayComputerWorkspace)
      .set({
        evictedAt: now,
        status: "evicted",
        updatedAt: now,
        usedBytes: 0,
      })
      .where(eq(mayComputerWorkspace.id, ws.id));

    await recordMayAuditEvent({
      action: "computer_workspace_evicted",
      detail: { freedBytes: ws.usedBytes },
      userId: ws.userId,
    });

    freedBytes += ws.usedBytes;
    evictedCount += 1;
  }

  return { evictedCount, freedBytes };
}

/**
 * Vérifie avant toute écriture ou création de fichier qu'il reste au moins
 * 2 Go libres sur les 20 Go partagés. Déclenche nettoyage puis éviction si besoin.
 */
export async function ensureDiskHeadroomForWrite(params: {
  client?: InstaboxVmClient;
  neededBytes: number;
  vmId?: string;
}): Promise<{
  allowed: boolean;
  diskFreeBytes: number | null;
  reason?: string;
}> {
  const client = params.client ?? createInstaboxVmClient();
  const vmId = params.vmId ?? (await resolveSharedMayVmId(client));

  const telemetry = await readVmTelemetry(client, vmId).catch(() => null);
  if (!telemetry) {
    // Si la télémétrie est temporairement indisponible mais la VM répond, on reste conservateur
    return {
      allowed: false,
      diskFreeBytes: null,
      reason: "Impossible de vérifier l'espace disponible de l'ordinateur.",
    };
  }

  const effectiveTotal = Math.min(
    telemetry.diskTotalBytes,
    MAY_COMPUTER_VM_TOTAL_BYTES
  );
  const projectedUsed = telemetry.diskUsedBytes + params.neededBytes;
  const projectedFree = telemetry.diskFreeBytes - params.neededBytes;

  if (
    projectedFree >= MAY_COMPUTER_VM_SAFETY_RESERVE_BYTES &&
    projectedUsed <= effectiveTotal - MAY_COMPUTER_VM_SAFETY_RESERVE_BYTES
  ) {
    if (projectedUsed >= MAY_COMPUTER_VM_CLEANUP_TRIGGER_BYTES) {
      // Nettoyage préventif non bloquant à l'approche du seuil
      void runAggressiveCacheCleanup({ client, vmId }).catch(() => {});
    }
    return { allowed: true, diskFreeBytes: telemetry.diskFreeBytes };
  }

  // Sous le seuil critique : nettoyage agressif puis éviction des espaces inactifs
  await runAggressiveCacheCleanup({ client, vmId }).catch(() => {});
  let refreshed = await readVmTelemetry(client, vmId).catch(() => null);

  if (
    refreshed &&
    refreshed.diskFreeBytes - params.neededBytes >=
      MAY_COMPUTER_VM_SAFETY_RESERVE_BYTES
  ) {
    return { allowed: true, diskFreeBytes: refreshed.diskFreeBytes };
  }

  await evictOldestInactiveWorkspaces({ client, maxToEvict: 8, vmId }).catch(
    () => ({ evictedCount: 0, freedBytes: 0 })
  );
  refreshed = await readVmTelemetry(client, vmId).catch(() => null);

  if (
    refreshed &&
    refreshed.diskFreeBytes - params.neededBytes >=
      MAY_COMPUTER_VM_SAFETY_RESERVE_BYTES
  ) {
    return { allowed: true, diskFreeBytes: refreshed.diskFreeBytes };
  }

  return {
    allowed: false,
    diskFreeBytes: refreshed?.diskFreeBytes ?? telemetry.diskFreeBytes,
    reason:
      "L'ordinateur est temporairement saturé : espace libre insuffisant pour enregistrer ce fichier.",
  };
}
