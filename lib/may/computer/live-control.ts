import "server-only";

import { and, desc, eq, inArray } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  mayComputerQueueEntry,
  mayComputerSession,
  mayComputerWorkspace,
} from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import { validatePublicBrowserUrl } from "@/lib/may/computer/browser";
import {
  MAY_COMPUTER_SCREEN_MAX_BYTES,
  MAY_COMPUTER_VIEWPORT_HEIGHT,
  MAY_COMPUTER_VIEWPORT_WIDTH,
  MAY_COMPUTER_WORKSPACE_QUOTA_BYTES,
  type MayComputerActiveSurface,
  type MayComputerControlOwner,
  type MayComputerDaemonStatus,
  type MayComputerLiveStateDTO,
  type MayComputerOwnerScope,
  type MayComputerQueueStatus,
  type MayComputerSessionStatus,
  type MayComputerUserInputPayload,
  type MayComputerWorkspaceStatus,
} from "@/lib/may/computer/constants";
import { listUserWorkspaceFiles } from "@/lib/may/computer/files";
import {
  checkComputerVmHealth,
  getOpenComputerIncident,
} from "@/lib/may/computer/health";
import { sanitizeVisitedSite } from "@/lib/may/computer/journal";
import {
  appendLiveTerminalOutput,
  readDaemonLiveMeta,
  readLiveScreenFileBase64,
  readLiveTerminalBuffer,
  sendDaemonCommand,
  updateSessionLiveActivity,
} from "@/lib/may/computer/live-daemon";
import { acquireComputerSessionThroughQueue } from "@/lib/may/computer/queue";
import { getActiveOrQueuedSessionForUser } from "@/lib/may/computer/sessions";
import {
  inspectTerminalCommandSafety,
  runComputerTerminalCommand,
} from "@/lib/may/computer/terminal";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";

/**
 * Orchestration haut niveau de la visibilité VM en direct et de la prise de
 * contrôle utilisateur (navigateur + terminal) partagée entre May et Agent.
 *
 * Règles impératives :
 * - `getComputerLiveState` ne réveille JAMAIS une VM en veille (`suspended`/`stopped`).
 * - Aucune frappe clavier, touche spéciale, mot de passe ou commande brute
 *   n'est persisté dans `MayAuditEvent` ni dans `MayComputerJournalEntry`.
 * - En mode contrôle utilisateur (`controlOwner = "user"`), l'isolation réseau
 *   (`may-computer-public` + anti-SSRF) reste active, mais les interactions sur
 *   la page (ex. CAPTCHA, saisie manuelle) sont autorisées librement.
 */

const USER_INPUT_RATE_WINDOW_MS = 5000;
const USER_INPUT_RATE_MAX = 25;
const userInputBuckets = new Map<string, number[]>();

export function checkUserInputRateLimit(userId: string): boolean {
  const now = Date.now();
  const cutoff = now - USER_INPUT_RATE_WINDOW_MS;
  const recent = (userInputBuckets.get(userId) ?? []).filter((t) => t > cutoff);
  if (recent.length >= USER_INPUT_RATE_MAX) {
    userInputBuckets.set(userId, recent);
    return false;
  }
  recent.push(now);
  userInputBuckets.set(userId, recent);
  return true;
}

export async function getComputerLiveState(
  userId: string,
  options?: {
    chatId?: string | null;
    includeTerminal?: boolean;
    ownerScope?: MayComputerOwnerScope;
  }
): Promise<MayComputerLiveStateDTO> {
  const ownerScope: MayComputerOwnerScope = options?.ownerScope ?? "may";
  const db = await dbReady();
  const [ws, files, sessionRow, queueRow, incident, health] = await Promise.all(
    [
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
        .where(
          and(
            eq(mayComputerSession.userId, userId),
            eq(mayComputerSession.ownerScope, ownerScope)
          )
        )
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
    ]
  );

  const unavailable =
    (incident &&
      (incident.kind === "vm_unreachable" || incident.kind === "vm_deleted")) ||
    (health !== null && !health.available);

  const vmRunning = health?.machineStatus === "running";
  const sessionActive = sessionRow?.status === "active";
  const sessionCompleted = sessionRow?.status === "completed";

  let daemonAvailable = false;
  let daemonStatus: MayComputerDaemonStatus = vmRunning
    ? sessionActive
      ? "starting"
      : "sleeping"
    : "sleeping";
  let daemonDiagnostic: string | null = null;
  let screenSeq = 0;
  let currentUrl = sessionRow?.currentUrl ?? null;
  let currentSite = sessionRow?.currentSite ?? null;
  let currentTitle = sessionRow?.currentTitle ?? null;
  let screenUpdatedAt = sessionRow?.lastScreenAt?.toISOString() ?? null;
  let hasScreen = Boolean(sessionActive && sessionRow?.lastScreenAt);
  let terminalTail: string | null = null;
  let viewportWidth = sessionRow?.viewportWidth ?? MAY_COMPUTER_VIEWPORT_WIDTH;
  let viewportHeight =
    sessionRow?.viewportHeight ?? MAY_COMPUTER_VIEWPORT_HEIGHT;

  if (vmRunning && (sessionActive || sessionCompleted)) {
    const [daemonInfo, terminal] = await Promise.all([
      sessionActive
        ? readDaemonLiveMeta({ ownerScope, userId })
        : Promise.resolve(null),
      options?.includeTerminal
        ? readLiveTerminalBuffer({ ownerScope, userId })
        : Promise.resolve(null),
    ]);
    if (daemonInfo) {
      daemonAvailable = daemonInfo.daemonAvailable || daemonInfo.hasScreenFile;
      daemonStatus = daemonInfo.daemonStatus;
      daemonDiagnostic = daemonInfo.daemonDiagnostic;
      if (daemonInfo.meta) {
        screenSeq = daemonInfo.meta.seq;
        if (daemonInfo.meta.url) currentUrl = daemonInfo.meta.url;
        if (daemonInfo.meta.site) currentSite = daemonInfo.meta.site;
        if (daemonInfo.meta.title) currentTitle = daemonInfo.meta.title;
        if (daemonInfo.meta.updatedAt)
          screenUpdatedAt = daemonInfo.meta.updatedAt;
        hasScreen =
          daemonInfo.meta.seq > 0 || daemonInfo.hasScreenFile || hasScreen;
        viewportWidth = daemonInfo.meta.viewportWidth;
        viewportHeight = daemonInfo.meta.viewportHeight;
      } else if (daemonInfo.hasScreenFile) {
        hasScreen = true;
      }
    }
    if (options?.includeTerminal) {
      terminalTail = terminal ?? "";
    }
  }

  return {
    activeSurface:
      (sessionRow?.activeSurface as MayComputerActiveSurface) ?? "none",
    available: !unavailable,
    controlChangedAt: sessionRow?.controlChangedAt?.toISOString() ?? null,
    controlOwner: (sessionRow?.controlOwner as MayComputerControlOwner) ?? "ai",
    controlPauseReason: sessionRow?.controlPauseReason ?? null,
    currentActionFr: sessionRow?.currentActionFr ?? null,
    currentSite,
    currentTitle,
    currentUrl,
    daemonAvailable,
    daemonDiagnostic,
    daemonStatus,
    hasScreen,
    incidentMessage: incident?.publicMessage ?? health?.incidentMessage ?? null,
    ownerScope,
    queue: queueRow
      ? {
          estimatedWaitSeconds: queueRow.estimatedWaitSeconds,
          position: queueRow.computedPosition,
          status: queueRow.status as MayComputerQueueStatus,
        }
      : null,
    screenSeq,
    screenUpdatedAt,
    session: sessionRow
      ? {
          id: sessionRow.id,
          lastActivityAt: sessionRow.lastActivityAt?.toISOString() ?? null,
          startedAt: sessionRow.startedAt?.toISOString() ?? null,
          status: sessionRow.status as MayComputerSessionStatus,
          updatedAt: sessionRow.updatedAt?.toISOString() ?? null,
        }
      : null,
    terminalTail,
    viewportHeight,
    viewportWidth,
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

export async function takeOverComputerControl(params: {
  chatId?: string | null;
  ownerScope?: MayComputerOwnerScope;
  reason?: string;
  userId: string;
}): Promise<
  | { controlOwner: "user"; ok: true; sessionId: string }
  | {
      code: "queued" | "cooldown" | "unavailable";
      message: string;
      ok: false;
    }
> {
  const ownerScope: MayComputerOwnerScope = params.ownerScope ?? "may";
  let session = await getActiveOrQueuedSessionForUser(
    params.userId,
    ownerScope
  );
  if (session?.status !== "active") {
    const admission = await acquireComputerSessionThroughQueue({
      chatId: params.chatId ?? null,
      ownerScope,
      userId: params.userId,
    });
    if (!admission.admitted) {
      return {
        code: admission.reason,
        message: admission.message,
        ok: false,
      };
    }
    session = admission.session;
  }

  const db = await dbReady();
  const now = new Date();
  await db
    .update(mayComputerSession)
    .set({
      controlChangedAt: now,
      controlOwner: "user",
      controlPauseReason:
        params.reason?.trim().slice(0, 200) || "user_takeover",
      currentActionFr: "Contrôle pris par l'utilisateur (IA en pause)",
      lastActivityAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(mayComputerSession.id, session.id),
        eq(mayComputerSession.userId, params.userId)
      )
    );

  // Capture fraîche non bloquante pour rafraîchir l'aperçu immédiatement après la prise de contrôle.
  void sendDaemonCommand({
    ownerScope,
    payload: { action: "snapshot", force: true, mode: "user" },
    startIfMissing: true,
    timeoutMs: 12_000,
    userId: params.userId,
  }).catch(() => {});

  await recordMayAuditEvent({
    action: "computer_control_taken",
    detail: { ownerScope, sessionId: session.id },
    userId: params.userId,
  });

  if (ownerScope === "may") {
    await publishMayRealtimeEvent(params.userId, {
      payload: {
        controlOwner: "user",
        status: "user_control",
        summary: "Vous avez pris le contrôle de la machine virtuelle.",
      },
      type: "computer_step",
    }).catch(() => {});
  }

  return { controlOwner: "user", ok: true, sessionId: session.id };
}

export async function releaseComputerControl(params: {
  ownerScope?: MayComputerOwnerScope;
  summary?: string;
  userId: string;
}): Promise<{ controlOwner: "ai"; ok: true; released: boolean }> {
  const ownerScope: MayComputerOwnerScope = params.ownerScope ?? "may";
  const db = await dbReady();
  const now = new Date();

  const updated = await db
    .update(mayComputerSession)
    .set({
      controlChangedAt: now,
      controlOwner: "ai",
      controlPauseReason: null,
      currentActionFr:
        params.summary?.trim().slice(0, 200) || "Main rendue à l'IA",
      lastActivityAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(mayComputerSession.userId, params.userId),
        eq(mayComputerSession.ownerScope, ownerScope),
        inArray(mayComputerSession.status, ["queued", "starting", "active"])
      )
    )
    .returning({ id: mayComputerSession.id });

  if (updated.length > 0) {
    // Capture fraîche non bloquante pour montrer l'état exact laissé par l'utilisateur.
    void sendDaemonCommand({
      ownerScope,
      payload: { action: "snapshot", force: true, mode: "user" },
      startIfMissing: false,
      timeoutMs: 12_000,
      userId: params.userId,
    }).catch(() => {});

    await recordMayAuditEvent({
      action: "computer_control_released",
      detail: { ownerScope, sessionId: updated[0]?.id ?? null },
      userId: params.userId,
    });

    if (ownerScope === "may") {
      await publishMayRealtimeEvent(params.userId, {
        payload: {
          controlOwner: "ai",
          status: "completed",
          summary: "Main rendue à l'IA.",
        },
        type: "computer_step",
      }).catch(() => {});
    }
  }

  return { controlOwner: "ai", ok: true, released: updated.length > 0 };
}

export async function readLiveScreenSnapshot(params: {
  ifNoneMatch?: string | null;
  ownerScope?: MayComputerOwnerScope;
  userId: string;
}): Promise<
  | { kind: "unavailable" }
  | { etag: string; kind: "not_modified" }
  | { buffer: Buffer; etag: string; kind: "image" }
> {
  const ownerScope: MayComputerOwnerScope = params.ownerScope ?? "may";
  const session = await getActiveOrQueuedSessionForUser(
    params.userId,
    ownerScope
  );
  if (session?.status !== "active") {
    return { kind: "unavailable" };
  }

  const health = await checkComputerVmHealth({ probeTelemetry: false }).catch(
    () => null
  );
  if (health?.machineStatus !== "running") {
    return { kind: "unavailable" };
  }

  const file = await readLiveScreenFileBase64({
    maxBytes: MAY_COMPUTER_SCREEN_MAX_BYTES,
    ownerScope,
    userId: params.userId,
  });
  if (!file) {
    return { kind: "unavailable" };
  }

  const etag = `"${session.id}-${file.seq}"`;
  if (params.ifNoneMatch && params.ifNoneMatch.trim() === etag) {
    return { etag, kind: "not_modified" };
  }

  return {
    buffer: Buffer.from(file.base64, "base64"),
    etag,
    kind: "image",
  };
}

export async function dispatchUserComputerInput(params: {
  ownerScope?: MayComputerOwnerScope;
  payload: MayComputerUserInputPayload;
  userId: string;
}): Promise<
  | {
      data?: Record<string, unknown>;
      ok: true;
    }
  | {
      code:
        | "control_required"
        | "rate_limited"
        | "daemon_unavailable"
        | "invalid_url"
        | "failed";
      message: string;
      ok: false;
    }
> {
  const ownerScope: MayComputerOwnerScope = params.ownerScope ?? "may";
  if (!checkUserInputRateLimit(params.userId)) {
    return {
      code: "rate_limited",
      message: "Trop d'actions rapprochées. Patientez un instant.",
      ok: false,
    };
  }

  const session = await getActiveOrQueuedSessionForUser(
    params.userId,
    ownerScope
  );
  if (session?.status !== "active") {
    return {
      code: "control_required",
      message: "Aucune session VM active. Prenez le contrôle pour démarrer.",
      ok: false,
    };
  }

  if (session.controlOwner !== "user") {
    return {
      code: "control_required",
      message:
        "Cliquez sur « Prendre le contrôle » avant d'interagir avec la machine virtuelle.",
      ok: false,
    };
  }

  // Cas 1 : commande manuelle dans le terminal isolé.
  if (params.payload.action === "terminal") {
    const command = params.payload.command.trim();
    const safety = inspectTerminalCommandSafety(command);
    if (safety.kind !== "allow") {
      await appendLiveTerminalOutput({
        label: "$ [commande bloquée par sécurité]",
        ownerScope,
        userId: params.userId,
        chunk:
          safety.kind === "abuse"
            ? "Action interrompue pour préserver la sécurité de la VM."
            : "Cette opération n'est pas autorisée dans l'ordinateur cloud.",
      });
      return {
        code: "failed",
        message:
          "Cette commande n'est pas autorisée dans l'environnement isolé.",
        ok: false,
      };
    }

    await updateSessionLiveActivity({
      activeSurface: "terminal",
      currentActionFr: "Commande manuelle dans le terminal…",
      sessionId: session.id,
      userId: params.userId,
    });

    await appendLiveTerminalOutput({
      chunk: "",
      label: "$ [commande manuelle]",
      ownerScope,
      userId: params.userId,
    });

    const out = await runComputerTerminalCommand({
      allowUserControl: true,
      command,
      ownerScope,
      sessionId: session.id,
      userId: params.userId,
    });

    await recordMayAuditEvent({
      action: "computer_user_terminal_exec",
      detail: {
        exitCode: out.exitCode,
        timedOut: Boolean(out.timedOut),
      },
      status: out.ok ? "completed" : "failed",
      userId: params.userId,
    });

    await updateSessionLiveActivity({
      activeSurface: "terminal",
      currentActionFr: "Contrôle pris par l'utilisateur (IA en pause)",
      sessionId: session.id,
      userId: params.userId,
    });

    return {
      data: {
        exitCode: out.exitCode,
        ok: out.ok,
        stderr: out.stderr,
        stdout: out.stdout,
        truncated: out.truncated,
      },
      ok: true,
    };
  }

  // Cas 2 : interaction navigateur utilisateur.
  if (params.payload.action === "open") {
    const urlCheck = await validatePublicBrowserUrl(params.payload.url);
    if (!urlCheck.ok) {
      return {
        code: "invalid_url",
        message: urlCheck.error,
        ok: false,
      };
    }
  }

  const rpcPayload: Record<string, unknown> = {
    ...params.payload,
    mode: "user",
  };

  const rpc = await sendDaemonCommand({
    ownerScope,
    payload: rpcPayload,
    startIfMissing: true,
    timeoutMs: 35_000,
    userId: params.userId,
  });

  if (!rpc.available) {
    return {
      code: "daemon_unavailable",
      message:
        rpc.reason === "daemon_missing"
          ? "L'image Docker actuelle de la VM ne contient pas encore le démon d'écran en direct. Utilisez l'onglet Terminal ou mettez à jour l'image."
          : rpc.reason === "daemon_start_timeout"
            ? `Le navigateur de la VM met trop de temps à démarrer${rpc.diagnostic ? ` (${rpc.diagnostic})` : ""}.`
            : "Le navigateur de la VM ne répond pas momentanément.",
      ok: false,
    };
  }

  if (!rpc.data.ok) {
    return {
      code: "failed",
      message:
        typeof rpc.data.error === "string"
          ? rpc.data.error
          : "Action impossible sur le navigateur.",
      ok: false,
    };
  }

  const meta =
    rpc.data.meta && typeof rpc.data.meta === "object"
      ? (rpc.data.meta as {
          site?: string | null;
          title?: string | null;
          updatedAt?: string | null;
          url?: string | null;
        })
      : null;

  await updateSessionLiveActivity({
    activeSurface: "browser",
    currentActionFr: "Contrôle pris par l'utilisateur (IA en pause)",
    currentSite:
      meta?.site ??
      (params.payload.action === "open"
        ? sanitizeVisitedSite(params.payload.url)
        : undefined),
    currentTitle: meta?.title ?? undefined,
    currentUrl: meta?.url ?? undefined,
    lastScreenAt: meta?.updatedAt ? new Date(meta.updatedAt) : new Date(),
    sessionId: session.id,
    userId: params.userId,
  });

  // Audit strict : JAMAIS de texte saisi, ni touche, ni mot de passe.
  await recordMayAuditEvent({
    action: "computer_user_input",
    detail: {
      inputAction: params.payload.action,
      site: meta?.site ?? null,
    },
    userId: params.userId,
  });

  return {
    data: {
      site: meta?.site ?? null,
      title: meta?.title ?? null,
      url: meta?.url ?? null,
    },
    ok: true,
  };
}
