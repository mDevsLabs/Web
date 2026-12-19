import "server-only";

import { and, desc, eq, inArray } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  mayComputerIncident,
  mayComputerSession,
  maySettings,
  notification,
} from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import {
  MAY_COMPUTER_VM_SAFETY_RESERVE_BYTES,
  MAY_COMPUTER_VM_TOTAL_BYTES,
  type MayComputerIncidentKind,
} from "@/lib/may/computer/constants";
import {
  createInstaboxVmClient,
  hasInstaboxVmCredentials,
  InstaboxClientError,
  type InstaboxMachineStatus,
  type InstaboxVmClient,
  resolveSharedMayVmId,
} from "@/lib/may/computer/instabox-client";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";

/**
 * Surveillance de santé et détection de panne de l'unique VM Instabox (20 Go).
 *
 * Règles impératives :
 * - Aucune recréation automatique silencieuse en cas de panne ou suppression :
 *   ouverture d'un incident, notification aux utilisateurs actifs concernés,
 *   et intervention humaine documentée dans `scripts/may-computer/RUNBOOK.md`.
 * - Aucun identifiant de machine Instabox n'est jamais exposé au client ni au modèle.
 */

export type VmTelemetrySnapshot = {
  activeContainers: number;
  cpuCores: number;
  diskFreeBytes: number;
  diskTotalBytes: number;
  diskUsedBytes: number;
  load1m: number;
  ramFreeBytes: number;
  ramTotalBytes: number;
};

export type VmHealthStatus = {
  available: boolean;
  configured: boolean;
  incidentMessage: string | null;
  machineStatus: InstaboxMachineStatus | "missing" | "unconfigured";
  telemetry: VmTelemetrySnapshot | null;
};

const PUBLIC_INCIDENT_MESSAGES: Record<MayComputerIncidentKind, string> = {
  abuse_detected:
    "L'ordinateur de May applique un ralentissement temporaire suite à une anomalie de sécurité.",
  disk_pressure:
    "L'ordinateur de May libère de l'espace temporaire avant de reprendre de nouvelles tâches.",
  vm_deleted:
    "L'ordinateur de May est actuellement indisponible suite à un incident d'infrastructure. Je peux continuer sans ordinateur lorsque c'est possible.",
  vm_unreachable:
    "L'ordinateur de May est momentanément indisponible. Je continue sans ordinateur dès que possible.",
};

export async function getOpenComputerIncident(): Promise<
  typeof mayComputerIncident.$inferSelect | null
> {
  try {
    const db = await dbReady();
    const [row] = await db
      .select()
      .from(mayComputerIncident)
      .where(eq(mayComputerIncident.status, "open"))
      .orderBy(desc(mayComputerIncident.detectedAt))
      .limit(1);
    return row ?? null;
  } catch {
    return null;
  }
}

export async function openComputerIncident(params: {
  adminDetail?: Record<string, unknown>;
  kind: MayComputerIncidentKind;
  publicMessage?: string;
  severity?: "warning" | "critical";
}): Promise<typeof mayComputerIncident.$inferSelect | null> {
  const db = await dbReady();
  const existing = await getOpenComputerIncident();
  if (existing && existing.kind === params.kind) {
    return existing;
  }

  const publicMessage =
    params.publicMessage ?? PUBLIC_INCIDENT_MESSAGES[params.kind];

  const [created] = await db
    .insert(mayComputerIncident)
    .values({
      adminDetail: params.adminDetail ?? {},
      kind: params.kind,
      publicMessage,
      severity: params.severity ?? "critical",
      status: "open",
    })
    .returning();

  if (!created) return null;

  // Prévenir une fois les utilisateurs ayant une session ou un usage May actif
  await notifyAffectedUsersOfIncident(created).catch(() => {});

  return created;
}

async function notifyAffectedUsersOfIncident(
  incident: typeof mayComputerIncident.$inferSelect
): Promise<void> {
  if (incident.usersNotifiedAt) return;
  const db = await dbReady();

  const [activeSessions, activeMayUsers] = await Promise.all([
    db
      .select({ userId: mayComputerSession.userId })
      .from(mayComputerSession)
      .where(
        inArray(mayComputerSession.status, ["queued", "starting", "active"])
      )
      .limit(200),
    db
      .select({ userId: maySettings.userId })
      .from(maySettings)
      .where(eq(maySettings.lifecycleState, "active"))
      .limit(500),
  ]);

  const userIds = new Set<string>([
    ...activeSessions.map((r) => r.userId),
    ...activeMayUsers.map((r) => r.userId),
  ]);

  const now = new Date();
  for (const userId of userIds) {
    await db
      .insert(notification)
      .values({
        body: incident.publicMessage,
        dedupeKey: `may:computer-incident:${incident.id}:${userId}`,
        link: "/may",
        origin: "mai",
        title: "May — Ordinateur temporairement indisponible",
        type: "may_urgent_alert",
        userId,
      })
      .onConflictDoNothing()
      .catch(() => {});

    await publishMayRealtimeEvent(userId, {
      payload: {
        kind: incident.kind,
        message: incident.publicMessage,
        status: "open",
      },
      type: "computer_incident",
    }).catch(() => {});

    await recordMayAuditEvent({
      action: "computer_incident_opened",
      detail: { incidentId: incident.id, kind: incident.kind },
      status: "failed",
      userId,
    }).catch(() => {});
  }

  await db
    .update(mayComputerIncident)
    .set({ updatedAt: now, usersNotifiedAt: now })
    .where(eq(mayComputerIncident.id, incident.id))
    .catch(() => {});
}

export async function resolveComputerIncident(params: {
  incidentId?: string;
  resolvedBy: string;
}): Promise<number> {
  const db = await dbReady();
  const now = new Date();
  const rows = await db
    .update(mayComputerIncident)
    .set({
      resolvedAt: now,
      resolvedBy: params.resolvedBy,
      status: "resolved",
      updatedAt: now,
    })
    .where(
      params.incidentId
        ? and(
            eq(mayComputerIncident.id, params.incidentId),
            eq(mayComputerIncident.status, "open")
          )
        : eq(mayComputerIncident.status, "open")
    )
    .returning({ id: mayComputerIncident.id });

  return rows.length;
}

/**
 * Parse une sortie compacte émise sur la VM par la commande de télémétrie.
 */
export function parseVmTelemetryOutput(
  stdout: string
): VmTelemetrySnapshot | null {
  const lines = stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const map = new Map<string, string>();
  for (const line of lines) {
    const eqIdx = line.indexOf("=");
    if (eqIdx > 0) {
      map.set(line.slice(0, eqIdx).trim(), line.slice(eqIdx + 1).trim());
    }
  }
  const diskTotal = Number(map.get("DISK_TOTAL") ?? 0);
  const diskUsed = Number(map.get("DISK_USED") ?? 0);
  const diskFree = Number(map.get("DISK_FREE") ?? 0);
  const ramTotal = Number(map.get("RAM_TOTAL") ?? 0);
  const ramFree = Number(map.get("RAM_FREE") ?? 0);
  const cpuCores = Number(map.get("CPU_CORES") ?? 1);
  const load1m = Number(map.get("LOAD_1M") ?? 0);
  const activeContainers = Number(map.get("CONTAINERS") ?? 0);

  if (!Number.isFinite(diskTotal) || diskTotal <= 0) {
    return null;
  }
  return {
    activeContainers: Number.isFinite(activeContainers) ? activeContainers : 0,
    cpuCores: Number.isFinite(cpuCores) && cpuCores > 0 ? cpuCores : 1,
    diskFreeBytes: Number.isFinite(diskFree) ? diskFree : 0,
    diskTotalBytes: Math.min(diskTotal, MAY_COMPUTER_VM_TOTAL_BYTES),
    diskUsedBytes: Number.isFinite(diskUsed) ? diskUsed : 0,
    load1m: Number.isFinite(load1m) ? load1m : 0,
    ramFreeBytes: Number.isFinite(ramFree) ? ramFree : 0,
    ramTotalBytes: Number.isFinite(ramTotal) ? ramTotal : 0,
  };
}

const VM_UNREACHABLE_FAILURE_THRESHOLD = 3;
let consecutiveUnreachableFailures = 0;

export function resetVmHealthFailureCounter(): void {
  consecutiveUnreachableFailures = 0;
}

export async function resolveOpenComputerIncidentsByKind(
  kind: MayComputerIncidentKind
): Promise<void> {
  try {
    const db = await dbReady();
    await db
      .update(mayComputerIncident)
      .set({ resolvedAt: new Date(), status: "resolved" })
      .where(
        and(
          eq(mayComputerIncident.status, "open"),
          eq(mayComputerIncident.kind, kind)
        )
      );
  } catch {
    // Non bloquant
  }
}

export async function readVmTelemetry(
  client: InstaboxVmClient,
  machineId: string
): Promise<VmTelemetrySnapshot | null> {
  const workspacesRoot =
    process.env.MAY_COMPUTER_WORKSPACES_ROOT?.trim() ||
    "/data/may-computer/workspaces";
  const diskTarget = workspacesRoot.startsWith("/data") ? "/data" : "/";
  const probeCmd = [
    'PRIV=""',
    'if [ "$(id -u 2>/dev/null || echo 1000)" != "0" ] && command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then PRIV="sudo -n"; fi',
    'DOCKER="docker"',
    'if ! docker info >/dev/null 2>&1 && [ -n "$PRIV" ]; then DOCKER="$PRIV docker"; fi',
    `df -B1 --output=size,used,avail $( [ -d ${diskTarget} ] && echo ${diskTarget} || echo / ) | tail -n 1 | awk '{print "DISK_TOTAL="$1"\\nDISK_USED="$2"\\nDISK_FREE="$3}'`,
    'free -b | awk \'/^Mem:/ {print "RAM_TOTAL="$2"\\nRAM_FREE="$7}\'',
    'echo "CPU_CORES=$(nproc 2>/dev/null || echo 1)"',
    'awk \'{print "LOAD_1M="$1}\' /proc/loadavg 2>/dev/null || echo "LOAD_1M=0"',
    "echo \"CONTAINERS=$($DOCKER ps -q --filter 'name=may-u-' 2>/dev/null | wc -l)\"",
  ].join(" ; ");

  const res = await client.exec(
    machineId,
    { cmd: probeCmd },
    { timeoutMs: 12_000 }
  );
  if (res.exitCode !== 0) {
    return null;
  }
  return parseVmTelemetryOutput(res.stdout);
}

/**
 * Vérifie la disponibilité de l'ordinateur de May (sans exposer d'ID Instabox).
 * Ne réveille pas une VM en pause lors d'une simple lecture d'état UI :
 * une VM `suspended` ou `stopped` reste disponible à la demande.
 */
export async function checkComputerVmHealth(options?: {
  client?: InstaboxVmClient;
  probeTelemetry?: boolean;
}): Promise<VmHealthStatus> {
  const openIncident = await getOpenComputerIncident();

  if (!hasInstaboxVmCredentials() && !options?.client) {
    return {
      available: false,
      configured: false,
      incidentMessage:
        openIncident?.publicMessage ??
        "L'ordinateur de May est en cours de raccordement côté serveur.",
      machineStatus: "unconfigured",
      telemetry: null,
    };
  }

  const client = options?.client ?? createInstaboxVmClient();

  try {
    const vmId = await resolveSharedMayVmId(client);
    const machine = await client.getMachine(vmId);

    if (machine.status === "error") {
      consecutiveUnreachableFailures += 1;
      if (consecutiveUnreachableFailures >= VM_UNREACHABLE_FAILURE_THRESHOLD) {
        await openComputerIncident({
          adminDetail: { machineStatus: machine.status },
          kind: "vm_unreachable",
        });
      }
      return {
        available: false,
        configured: true,
        incidentMessage: PUBLIC_INCIDENT_MESSAGES.vm_unreachable,
        machineStatus: machine.status,
        telemetry: null,
      };
    }

    consecutiveUnreachableFailures = 0;

    let telemetry: VmTelemetrySnapshot | null = null;
    if (options?.probeTelemetry && machine.status === "running") {
      telemetry = await readVmTelemetry(client, vmId).catch(() => null);
      if (
        telemetry &&
        telemetry.diskFreeBytes < MAY_COMPUTER_VM_SAFETY_RESERVE_BYTES
      ) {
        await openComputerIncident({
          adminDetail: { diskFreeBytes: telemetry.diskFreeBytes },
          kind: "disk_pressure",
          severity: "warning",
        });
      }
    }

    const healthyStatus =
      machine.status === "running" ||
      machine.status === "suspended" ||
      machine.status === "stopped";

    if (healthyStatus && openIncident?.kind === "vm_unreachable") {
      await resolveOpenComputerIncidentsByKind("vm_unreachable");
      return {
        available: true,
        configured: true,
        incidentMessage: null,
        machineStatus: machine.status,
        telemetry,
      };
    }

    if (openIncident?.kind === "vm_deleted" && healthyStatus) {
      // Un incident `vm_deleted` reste ouvert jusqu'à vérification manuelle.
      return {
        available: false,
        configured: true,
        incidentMessage: openIncident.publicMessage,
        machineStatus: machine.status,
        telemetry,
      };
    }

    return {
      available: true,
      configured: true,
      incidentMessage:
        openIncident?.kind === "disk_pressure"
          ? openIncident.publicMessage
          : null,
      machineStatus: machine.status,
      telemetry,
    };
  } catch (error) {
    if (error instanceof InstaboxClientError && error.code === "not_found") {
      await openComputerIncident({
        adminDetail: { reason: "vm_not_found" },
        kind: "vm_deleted",
      });
      return {
        available: false,
        configured: true,
        incidentMessage: PUBLIC_INCIDENT_MESSAGES.vm_deleted,
        machineStatus: "missing",
        telemetry: null,
      };
    }

    consecutiveUnreachableFailures += 1;
    if (consecutiveUnreachableFailures >= VM_UNREACHABLE_FAILURE_THRESHOLD) {
      await openComputerIncident({
        adminDetail: {
          errorCode:
            error instanceof InstaboxClientError ? error.code : "unknown",
        },
        kind: "vm_unreachable",
      });
    }
    return {
      available: false,
      configured: true,
      incidentMessage: PUBLIC_INCIDENT_MESSAGES.vm_unreachable,
      machineStatus: "error",
      telemetry: null,
    };
  }
}
