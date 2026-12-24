import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, lte } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  mayComputerQueueEntry,
  mayComputerSession,
  mayComputerWorkspace,
} from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import {
  MAY_COMPUTER_BASE_IMAGE,
  MAY_COMPUTER_DEFAULT_IDLE_MINUTES,
  MAY_COMPUTER_WORKSPACE_QUOTA_BYTES,
  type MayComputerOwnerScope,
} from "@/lib/may/computer/constants";
import {
  createInstaboxVmClient,
  type InstaboxVmClient,
  resolveSharedMayVmId,
} from "@/lib/may/computer/instabox-client";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";

/**
 * Gestion du cycle de vie des conteneurs isolés et des sessions utilisateur.
 *
 * Règles d'architecture et d'isolation :
 * - Une seule session active ou en file à la fois par utilisateur.
 * - Démarrage à la demande (réveil VM Instabox si en pause/arrêtée).
 * - Arrêt automatique après quelques minutes d'inactivité.
 * - Conteneur Docker durci : non-root (1000:1000), racine en lecture seule,
 *   seul `/workspace` modifiable, `--cap-drop=ALL`, `no-new-privileges`,
 *   limites CPU/RAM/PIDs, aucun socket Docker, aucun montage hôte, aucun secret.
 */

export const MAY_WORKSPACES_ROOT =
  process.env.MAY_COMPUTER_WORKSPACES_ROOT?.trim() ||
  "/data/may-computer/workspaces";
export const MAY_PUBLIC_DOCKER_NETWORK = "may-computer-public";

const containerStartLocks = new Map<string, Promise<unknown>>();

export function getMayComputerIdleMinutes(): number {
  const raw = Number(
    process.env.MAY_COMPUTER_IDLE_MINUTES ?? MAY_COMPUTER_DEFAULT_IDLE_MINUTES
  );
  if (!Number.isFinite(raw) || raw < 1) {
    return MAY_COMPUTER_DEFAULT_IDLE_MINUTES;
  }
  return Math.min(Math.floor(raw), 30);
}

/** Identifiant déterministe et opaque de conteneur/dossier pour un userId. */
export function userComputerSlug(userId: string): string {
  return createHash("sha256").update(userId).digest("hex").slice(0, 16);
}

export function containerNameForUser(userId: string): string {
  return `may-u-${userComputerSlug(userId)}`;
}

export function hostWorkspacePathForUser(userId: string): string {
  return `${MAY_WORKSPACES_ROOT}/${userComputerSlug(userId)}`;
}

/**
 * Construit les arguments stricts de lancement Docker pour un conteneur isolé.
 * Exposé et testé unitairement pour garantir le durcissement permanent.
 */
export function buildIsolatedContainerRunArgs(params: {
  containerName: string;
  hostWorkspaceDir: string;
  image?: string;
}): string[] {
  const image = params.image ?? MAY_COMPUTER_BASE_IMAGE;
  return [
    "run",
    "-d",
    "--rm",
    "--name",
    params.containerName,
    "--user",
    "1000:1000",
    "--read-only",
    "--cap-drop=ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--pids-limit=128",
    "--memory=768m",
    "--memory-swap=768m",
    "--cpus=1.0",
    "--network",
    MAY_PUBLIC_DOCKER_NETWORK,
    // Résolveurs DNS publics explicites (R-09a) : empêche les conteneurs de
    // dépendre du résolveur local de la VM hôte et bloque toute résolution interne.
    "--dns",
    "1.1.1.1",
    "--dns",
    "9.9.9.9",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,nodev,size=128m",
    "--tmpfs",
    "/run:rw,noexec,nosuid,nodev,size=16m",
    "-v",
    `${params.hostWorkspaceDir}:/workspace:rw`,
    "-w",
    "/workspace",
    "-e",
    "HOME=/tmp/home",
    "-e",
    "TMPDIR=/tmp",
    "-e",
    "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    image,
    "sleep",
    "infinity",
  ];
}

function shellQuote(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

/**
 * Prépare un préambule shell idempotent pour les opérations hôtes sur la VM :
 * - `$PRIV` vaut `""` si l'utilisateur `exec` est déjà root (`id -u = 0`),
 *   `"sudo -n"` si `sudo` sans mot de passe est disponible, sinon `""`.
 * - `$DOCKER` utilise `docker` directement s'il répond, sinon `sudo -n docker`.
 *
 * Cela évite les refus de permission lorsque le démon `exec` Instabox ne
 * tourne pas en root alors que `/data/may-computer/workspaces` est `700 root`.
 */
export function buildHostPrivilegePrelude(): string {
  return [
    'PRIV=""',
    'if [ "$(id -u 2>/dev/null || echo 1000)" != "0" ] && command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then PRIV="sudo -n"; fi',
    'DOCKER="docker"',
    'if ! docker info >/dev/null 2>&1 && [ -n "$PRIV" ]; then DOCKER="$PRIV docker"; fi',
  ].join(" ; ");
}

/** Enveloppe une commande hôte unique avec la détection automatique `root` / `sudo -n`. */
export function wrapHostCommandWithPrivilege(command: string): string {
  return `${buildHostPrivilegePrelude()} ; ${command}`;
}

export async function getActiveOrQueuedSessionForUser(
  userId: string,
  ownerScope: MayComputerOwnerScope = "may"
): Promise<typeof mayComputerSession.$inferSelect | null> {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(mayComputerSession)
    .where(
      and(
        eq(mayComputerSession.userId, userId),
        eq(mayComputerSession.ownerScope, ownerScope),
        inArray(mayComputerSession.status, ["queued", "starting", "active"])
      )
    )
    .orderBy(desc(mayComputerSession.createdAt))
    .limit(1);
  return row ?? null;
}

export async function ensureVmAwake(params: {
  client: InstaboxVmClient;
  vmId: string;
}): Promise<void> {
  const machine = await params.client.getMachine(params.vmId);
  if (machine.status === "suspended" || machine.status === "stopped") {
    await params.client.resumeMachine(
      params.vmId,
      `may-resume-${params.vmId}-${Math.floor(Date.now() / 15_000)}`
    );
  }
}

export async function ensureWorkspaceRecord(userId: string) {
  const db = await dbReady();
  const [existing] = await db
    .select()
    .from(mayComputerWorkspace)
    .where(eq(mayComputerWorkspace.userId, userId))
    .limit(1);

  if (existing) {
    if (existing.status !== "active") {
      const [reactivated] = await db
        .update(mayComputerWorkspace)
        .set({
          evictedAt: null,
          status: "active",
          updatedAt: new Date(),
        })
        .where(eq(mayComputerWorkspace.id, existing.id))
        .returning();
      return reactivated ?? existing;
    }
    return existing;
  }

  const [created] = await db
    .insert(mayComputerWorkspace)
    .values({
      quotaBytes: MAY_COMPUTER_WORKSPACE_QUOTA_BYTES,
      status: "active",
      usedBytes: 0,
      userId,
    })
    .onConflictDoNothing()
    .returning();

  if (created) return created;

  const [refetched] = await db
    .select()
    .from(mayComputerWorkspace)
    .where(eq(mayComputerWorkspace.userId, userId))
    .limit(1);
  if (!refetched) {
    throw new Error("Impossible d'initialiser l'espace ordinateur May.");
  }
  return refetched;
}

/**
 * Démarre ou réutilise l'unique session conteneur de l'utilisateur sur la VM.
 * Ne contourne jamais la file d'attente lorsque l'appelant passe par `queue.ts`.
 */
export async function startIsolatedUserContainer(params: {
  chatId?: string | null;
  client?: InstaboxVmClient;
  ownerScope?: MayComputerOwnerScope;
  runId?: string | null;
  sessionId?: string;
  userId: string;
}): Promise<typeof mayComputerSession.$inferSelect> {
  const ownerScope: MayComputerOwnerScope = params.ownerScope ?? "may";
  const client = params.client ?? createInstaboxVmClient();
  const vmId = await resolveSharedMayVmId(client);
  await ensureVmAwake({ client, vmId });

  await ensureWorkspaceRecord(params.userId);
  const db = await dbReady();
  const now = new Date();
  const containerName = containerNameForUser(params.userId);
  const hostDir = hostWorkspacePathForUser(params.userId);

  let sessionRow: typeof mayComputerSession.$inferSelect | undefined;
  if (params.sessionId) {
    const [updated] = await db
      .update(mayComputerSession)
      .set({
        containerName,
        lastActivityAt: now,
        startedAt: now,
        status: "starting",
        updatedAt: now,
      })
      .where(
        and(
          eq(mayComputerSession.id, params.sessionId),
          eq(mayComputerSession.userId, params.userId)
        )
      )
      .returning();
    sessionRow = updated;
  }

  if (!sessionRow) {
    const existing = await getActiveOrQueuedSessionForUser(
      params.userId,
      ownerScope
    );
    if (existing && existing.status === "active") {
      await db
        .update(mayComputerSession)
        .set({ lastActivityAt: now, updatedAt: now })
        .where(eq(mayComputerSession.id, existing.id));
      return existing;
    }

    const [created] = await db
      .insert(mayComputerSession)
      .values({
        chatId: params.chatId ?? null,
        containerName,
        lastActivityAt: now,
        ownerScope,
        runId: params.runId ?? null,
        startedAt: now,
        status: "starting",
        userId: params.userId,
      })
      .returning();
    sessionRow = created;
  }

  const prevLock = containerStartLocks.get(params.userId) ?? Promise.resolve();
  let releaseLock: () => void = () => {};
  const nextLock = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  const chained = prevLock.then(() => nextLock);
  containerStartLocks.set(params.userId, chained);
  await prevLock;

  try {
    // Prépare le dossier /workspace avec droits 1000:1000 et vérifie le réseau isolé.
    // Gère aussi les environnements où `exec` tourne en non-root (via `sudo -n`
    // si disponible) et tolère un `chown` déjà conforme pour éviter les faux
    // refus de permission.
    const runArgs = buildIsolatedContainerRunArgs({
      containerName,
      hostWorkspaceDir: hostDir,
    });
    const prepCmd = [
      buildHostPrivilegePrelude(),
      `HOST_DIR=${shellQuote(hostDir)}`,
      `($PRIV mkdir -p "$HOST_DIR" 2>/dev/null || mkdir -p "$HOST_DIR")`,
      `($PRIV chown 1000:1000 "$HOST_DIR" 2>/dev/null || [ "$(stat -c %u:%g "$HOST_DIR" 2>/dev/null || echo "")" = "1000:1000" ] || [ "$(id -u 2>/dev/null || echo "")" = "1000" ])`,
      `($PRIV chmod 700 "$HOST_DIR" 2>/dev/null || chmod 700 "$HOST_DIR" 2>/dev/null || true)`,
      `if ! $DOCKER image inspect ${shellQuote(MAY_COMPUTER_BASE_IMAGE)} >/dev/null 2>&1; then echo "MAY_IMAGE_MISSING:${MAY_COMPUTER_BASE_IMAGE}" >&2; exit 125; fi`,
      `if ! $DOCKER ps -q --filter ${shellQuote(`name=^/${containerName}$`)} | grep -q .; then $DOCKER rm -f ${shellQuote(containerName)} >/dev/null 2>&1 || true; $DOCKER ${runArgs.map(shellQuote).join(" ")}; fi`,
      `$DOCKER exec ${shellQuote(containerName)} mkdir -p /tmp/home`,
    ].join(" && ");

    const res = await client.exec(
      vmId,
      { cmd: prepCmd },
      { timeoutMs: 45_000 }
    );
    if (res.exitCode !== 0) {
      const detail = res.stderr.trim() || res.stdout.trim();
      console.warn(
        `[may-computer] Échec startIsolatedUserContainer (exit=${res.exitCode}): ${detail.slice(0, 300)}`
      );
      await recordMayAuditEvent({
        action: "computer_session_started",
        detail: {
          exitCode: res.exitCode,
          stage: "prep_container",
          stderr: detail.slice(0, 240),
        },
        runId: params.runId ?? null,
        status: "failed",
        userId: params.userId,
      }).catch(() => {});
      throw new Error(
        detail || "Impossible de démarrer l'environnement isolé."
      );
    }

    const [activeRow] = await db
      .update(mayComputerSession)
      .set({
        lastActivityAt: new Date(),
        status: "active",
        updatedAt: new Date(),
      })
      .where(eq(mayComputerSession.id, sessionRow.id))
      .returning();

    await db
      .update(mayComputerWorkspace)
      .set({ lastActivityAt: new Date(), updatedAt: new Date() })
      .where(eq(mayComputerWorkspace.userId, params.userId));

    await recordMayAuditEvent({
      action: "computer_session_started",
      detail: { sessionId: sessionRow.id },
      runId: params.runId ?? null,
      userId: params.userId,
    });

    return activeRow ?? sessionRow;
  } catch (error) {
    await db
      .update(mayComputerSession)
      .set({
        endReason: "start_failed",
        endedAt: new Date(),
        status: "failed",
        updatedAt: new Date(),
      })
      .where(eq(mayComputerSession.id, sessionRow.id))
      .catch(() => {});
    throw error;
  } finally {
    releaseLock();
    if (containerStartLocks.get(params.userId) === chained) {
      containerStartLocks.delete(params.userId);
    }
  }
}

export async function touchComputerSessionActivity(params: {
  sessionId: string;
  userId: string;
}): Promise<void> {
  const db = await dbReady();
  const now = new Date();
  await Promise.all([
    db
      .update(mayComputerSession)
      .set({ lastActivityAt: now, updatedAt: now })
      .where(
        and(
          eq(mayComputerSession.id, params.sessionId),
          eq(mayComputerSession.userId, params.userId)
        )
      ),
    db
      .update(mayComputerWorkspace)
      .set({ lastActivityAt: now, updatedAt: now })
      .where(eq(mayComputerWorkspace.userId, params.userId)),
  ]);
}

export async function stopUserComputerContainer(params: {
  client?: InstaboxVmClient;
  endReason: string;
  finalStatus?: "completed" | "cancelled" | "failed";
  ownerScope?: MayComputerOwnerScope;
  sessionId?: string;
  userId: string;
}): Promise<void> {
  const db = await dbReady();
  const now = new Date();
  const containerName = containerNameForUser(params.userId);
  const finalStatus = params.finalStatus ?? "completed";

  await db
    .update(mayComputerSession)
    .set({
      activeSurface: "none",
      controlChangedAt: null,
      controlOwner: "ai",
      controlPauseReason: null,
      currentActionFr: null,
      endReason: params.endReason,
      endedAt: now,
      status: finalStatus,
      updatedAt: now,
    })
    .where(
      params.sessionId
        ? and(
            eq(mayComputerSession.id, params.sessionId),
            eq(mayComputerSession.userId, params.userId)
          )
        : params.ownerScope
          ? and(
              eq(mayComputerSession.userId, params.userId),
              eq(mayComputerSession.ownerScope, params.ownerScope),
              inArray(mayComputerSession.status, [
                "queued",
                "starting",
                "active",
              ])
            )
          : and(
              eq(mayComputerSession.userId, params.userId),
              inArray(mayComputerSession.status, [
                "queued",
                "starting",
                "active",
              ])
            )
    );

  // N'arrête le conteneur Docker partagé que si l'autre canal (may vs agent)
  // n'a aucune session active/en démarrage pour ce même utilisateur.
  const otherActive =
    params.ownerScope || params.sessionId
      ? await db
          .select({ id: mayComputerSession.id })
          .from(mayComputerSession)
          .where(
            and(
              eq(mayComputerSession.userId, params.userId),
              inArray(mayComputerSession.status, ["starting", "active"])
            )
          )
          .limit(1)
      : [];

  if (otherActive.length === 0) {
    try {
      const client = params.client ?? createInstaboxVmClient();
      const vmId = await resolveSharedMayVmId(client);
      await client
        .exec(
          vmId,
          {
            cmd: wrapHostCommandWithPrivilege(
              `$DOCKER rm -f ${shellQuote(containerName)} >/dev/null 2>&1 || true`
            ),
          },
          { timeoutMs: 20_000 }
        )
        .catch(() => {});
    } catch {
      // Non bloquant si la VM est déjà en pause/injoignable lors d'un arrêt
    }
  }
}

/**
 * Annulation idempotente demandée par le bouton Arrêter du fil ou par la
 * conversation : arrête la session active/en démarrage et annule la file.
 */
export async function cancelUserComputerSession(params: {
  client?: InstaboxVmClient;
  ownerScope?: MayComputerOwnerScope;
  reason?: string;
  userId: string;
}): Promise<{ cancelled: boolean }> {
  const db = await dbReady();
  const now = new Date();

  const active = await db
    .select({ id: mayComputerSession.id, runId: mayComputerSession.runId })
    .from(mayComputerSession)
    .where(
      params.ownerScope
        ? and(
            eq(mayComputerSession.userId, params.userId),
            eq(mayComputerSession.ownerScope, params.ownerScope),
            inArray(mayComputerSession.status, ["queued", "starting", "active"])
          )
        : and(
            eq(mayComputerSession.userId, params.userId),
            inArray(mayComputerSession.status, ["queued", "starting", "active"])
          )
    );

  if (active.length === 0) {
    return { cancelled: false };
  }

  const activeIds = active.map((row) => row.id);
  await db
    .update(mayComputerQueueEntry)
    .set({ status: "cancelled", updatedAt: now })
    .where(
      and(
        eq(mayComputerQueueEntry.userId, params.userId),
        eq(mayComputerQueueEntry.status, "waiting"),
        inArray(mayComputerQueueEntry.sessionId, activeIds)
      )
    );

  await stopUserComputerContainer({
    client: params.client,
    endReason: params.reason ?? "user_cancelled",
    finalStatus: "cancelled",
    ownerScope: params.ownerScope,
    userId: params.userId,
  });

  await recordMayAuditEvent({
    action: "computer_session_cancelled",
    detail: {
      count: active.length,
      ownerScope: params.ownerScope ?? "all",
      reason: params.reason ?? "user_cancelled",
    },
    userId: params.userId,
  });

  if (!params.ownerScope || params.ownerScope === "may") {
    await publishMayRealtimeEvent(params.userId, {
      payload: { status: "cancelled" },
      type: "computer_step",
    }).catch(() => {});
  }

  return { cancelled: true };
}

/**
 * Arrête les conteneurs inactifs depuis plus de `MAY_COMPUTER_IDLE_MINUTES`,
 * puis met en pause la VM partagée si plus aucune session ni file n'est active.
 */
export async function stopIdleComputerSessions(options?: {
  client?: InstaboxVmClient;
}): Promise<{ stopped: number; vmSuspended: boolean }> {
  const db = await dbReady();
  const idleMs = getMayComputerIdleMinutes() * 60_000;
  const cutoff = new Date(Date.now() - idleMs);

  const idleSessions = await db
    .select()
    .from(mayComputerSession)
    .where(
      and(
        eq(mayComputerSession.status, "active"),
        lte(mayComputerSession.lastActivityAt, cutoff)
      )
    )
    .limit(50);

  let stopped = 0;
  for (const sess of idleSessions) {
    await stopUserComputerContainer({
      client: options?.client,
      endReason: "idle_timeout",
      finalStatus: "completed",
      sessionId: sess.id,
      userId: sess.userId,
    });
    await recordMayAuditEvent({
      action: "computer_session_stopped",
      detail: { reason: "idle_timeout", sessionId: sess.id },
      userId: sess.userId,
    });
    stopped += 1;
  }

  // Vérifier s'il reste des sessions actives ou en attente
  const [remainingSessions, remainingQueue] = await Promise.all([
    db
      .select({ id: mayComputerSession.id })
      .from(mayComputerSession)
      .where(
        inArray(mayComputerSession.status, ["queued", "starting", "active"])
      )
      .limit(1),
    db
      .select({ id: mayComputerQueueEntry.id })
      .from(mayComputerQueueEntry)
      .where(eq(mayComputerQueueEntry.status, "waiting"))
      .limit(1),
  ]);

  let vmSuspended = false;
  if (
    remainingSessions.length === 0 &&
    remainingQueue.length === 0 &&
    stopped > 0
  ) {
    try {
      const client = options?.client ?? createInstaboxVmClient();
      const vmId = await resolveSharedMayVmId(client);
      const machine = await client.getMachine(vmId);
      if (machine.status === "running") {
        await client.suspendMachine(vmId, randomUUID());
        vmSuspended = true;
      }
    } catch {
      // Non bloquant
    }
  }

  return { stopped, vmSuspended };
}

/**
 * Exécute une commande à l'intérieur du conteneur isolé de l'utilisateur
 * (via `docker exec`), jamais directement sur l'hôte VM.
 */
export async function execInUserContainer(params: {
  client?: InstaboxVmClient;
  cmd: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  userId: string;
}) {
  if (params.signal?.aborted) {
    const abortErr = new Error("Opération annulée.");
    abortErr.name = "AbortError";
    throw abortErr;
  }
  const client = params.client ?? createInstaboxVmClient();
  const vmId = await resolveSharedMayVmId(client);
  const containerName = containerNameForUser(params.userId);
  const wrapped = wrapHostCommandWithPrivilege(
    `$DOCKER exec -u 1000:1000 -w /workspace ${shellQuote(containerName)} sh -lc ${shellQuote(params.cmd)}`
  );
  return client.exec(
    vmId,
    { cmd: wrapped },
    { signal: params.signal, timeoutMs: params.timeoutMs }
  );
}
