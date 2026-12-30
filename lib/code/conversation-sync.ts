import "server-only";

import { and, asc, desc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import {
  type ConversationExecutionTarget,
  MAX_PLAN_DELIVERABLE_BYTES,
  MAX_SYNC_COMMAND_OUTPUT_BYTES,
  MAX_SYNC_DIFF_BYTES,
  SYNCED_DIFF_RETENTION_MS,
  truncateUtf8WithNotice,
} from "@/lib/code/bridge-config";
import { recordCliRemoteAudit } from "@/lib/code/device-registry";
import {
  isSecretEnvFile,
  isSensitiveBlockedPath,
} from "@/lib/code/path-policy-pure";
import { dbReady } from "@/lib/db/queries/connection";
import {
  chat,
  cliDevice,
  cliSyncTombstone,
  message,
  syncedRunArtifact,
} from "@/lib/db/schema";

/**
 * Moteur de synchronisation bidirectionnelle Web ↔ CLI des conversations
 * (Phase 3 — SYN-1 à SYN-5, CLI-D7, D9, D12, D14, D38, D39).
 *
 * Règles impératives :
 * - Chat et May sont toujours Cloud (`executionTarget = "cloud"`).
 * - Agent et Plan figent leur lieu (`cloud` ou `device` + `directory`) à la création.
 * - Plan → Agent crée un enfant lié sur le MÊME lieu et le MÊME dossier.
 * - Aucun fichier source du projet ne transite par la sync (hors livrable Plan
 *   `~/.mai/plan/*.md` et pièces jointes explicites).
 * - Diffs et sorties de commandes purgés après 90 jours (« Diff expiré »).
 * - Suppression propagée par tombstone, sans jamais toucher aux fichiers projet.
 */

export const DIFF_EXPIRED_NOTICE =
  "Diff expiré (conservé 90 jours conformément à la politique de rétention). Les messages restent intacts.";

let lastPurgeRunAt = 0;
const PURGE_THROTTLE_MS = 6 * 60 * 60 * 1000;

export type SyncedConversationSummary = {
  id: string;
  title: string;
  mode: "chat" | "agent" | "plan" | "may";
  executionTarget: ConversationExecutionTarget;
  executionDeviceId: string | null;
  executionDeviceName: string | null;
  executionDirectory: string | null;
  parentChatId: string | null;
  cliSessionId: string | null;
  planMeta: {
    deliverableId?: string;
    localPlanPath?: string;
    summary?: string;
    title?: string;
  } | null;
  syncSeq: number;
  createdAt: string;
  lastMessageAt: string;
};

export async function purgeExpiredSyncedDiffs(options?: {
  force?: boolean;
  now?: Date;
}): Promise<number> {
  const now = options?.now ?? new Date();
  if (!options?.force && now.getTime() - lastPurgeRunAt < PURGE_THROTTLE_MS) {
    return 0;
  }
  lastPurgeRunAt = now.getTime();
  const db = await dbReady();
  const updated = await db
    .update(syncedRunArtifact)
    .set({
      commandOutput: null,
      diffText: null,
      purgedAt: now,
    })
    .where(
      and(
        lte(syncedRunArtifact.expiresAt, now),
        isNull(syncedRunArtifact.purgedAt)
      )
    )
    .returning({ id: syncedRunArtifact.id });
  return updated.length;
}

export async function listSyncedConversations(params: {
  userId: string;
  mode?: "chat" | "agent" | "plan";
  limit?: number;
  sinceDeletedIso?: string;
}): Promise<{
  conversations: SyncedConversationSummary[];
  tombstones: Array<{
    chatId: string;
    cliSessionId: string | null;
    deletedAt: string;
  }>;
}> {
  const db = await dbReady();
  // BUG-75 : entiers finis et bornés.
  const limit =
    typeof params.limit === "number" && Number.isFinite(params.limit)
      ? Math.min(100, Math.max(1, Math.floor(params.limit)))
      : 50;

  const conditions = [
    eq(chat.userId, params.userId),
    eq(chat.isArchived, false),
  ];
  if (params.mode) {
    conditions.push(eq(chat.mode, params.mode));
  }

  const rows = await db
    .select()
    .from(chat)
    .where(and(...conditions))
    .orderBy(desc(chat.lastMessageAt))
    .limit(limit);

  const devices = await db
    .select({ id: cliDevice.id, name: cliDevice.name })
    .from(cliDevice)
    .where(eq(cliDevice.userId, params.userId));
  const deviceNameById = new Map(devices.map((d) => [d.id, d.name]));

  const tombstoneConds = [eq(cliSyncTombstone.userId, params.userId)];
  if (params.sinceDeletedIso) {
    const parsedDate = new Date(params.sinceDeletedIso);
    if (!Number.isNaN(parsedDate.getTime())) {
      tombstoneConds.push(gt(cliSyncTombstone.deletedAt, parsedDate));
    }
  }
  const tombstones = await db
    .select()
    .from(cliSyncTombstone)
    .where(and(...tombstoneConds))
    .orderBy(desc(cliSyncTombstone.deletedAt))
    .limit(200);

  return {
    conversations: rows
      .filter((r) => r.mode !== "may")
      .map((r) => ({
        cliSessionId: r.cliSessionId ?? null,
        createdAt: r.createdAt.toISOString(),
        executionDeviceId: r.executionDeviceId ?? null,
        executionDeviceName: r.executionDeviceId
          ? (deviceNameById.get(r.executionDeviceId) ?? "Appareil")
          : null,
        executionDirectory: r.executionDirectory ?? null,
        executionTarget:
          (r.executionTarget as ConversationExecutionTarget) ?? "cloud",
        id: r.id,
        lastMessageAt: r.lastMessageAt.toISOString(),
        mode: r.mode as "chat" | "agent" | "plan" | "may",
        parentChatId: r.parentChatId ?? null,
        planMeta: r.planMeta ?? null,
        syncSeq: r.syncSeq ?? 0,
        title: r.title,
      })),
    tombstones: tombstones.map((t) => ({
      chatId: t.chatId,
      cliSessionId: t.cliSessionId ?? null,
      deletedAt: t.deletedAt.toISOString(),
    })),
  };
}

export async function createSyncedConversation(params: {
  userId: string;
  mode: "chat" | "agent" | "plan";
  title?: string;
  executionTarget: ConversationExecutionTarget;
  executionDeviceId?: string | null;
  executionDirectory?: string | null;
  executionRootId?: string | null;
  parentChatId?: string | null;
  cliSessionId?: string | null;
}): Promise<
  | { ok: true; conversation: SyncedConversationSummary }
  | { ok: false; message: string; status: number }
> {
  const db = await dbReady();

  // CLI-D7 : Chat est toujours Cloud, sans sélecteur d'appareil.
  let target: ConversationExecutionTarget =
    params.mode === "chat" ? "cloud" : params.executionTarget;
  let deviceId =
    target === "device" ? (params.executionDeviceId ?? null) : null;
  let directory =
    target === "device" ? (params.executionDirectory ?? null) : null;
  let rootId = target === "device" ? (params.executionRootId ?? null) : null;

  // CLI-D7 : Plan → Agent hérite impérativement du MÊME lieu d'exécution.
  if (params.parentChatId && params.mode === "agent") {
    const [parent] = await db
      .select()
      .from(chat)
      .where(
        and(eq(chat.id, params.parentChatId), eq(chat.userId, params.userId))
      )
      .limit(1);
    if (!parent) {
      return {
        message: "Conversation Plan parente introuvable.",
        ok: false,
        status: 404,
      };
    }
    if (parent.mode === "plan") {
      target =
        (parent.executionTarget as ConversationExecutionTarget) ?? "cloud";
      deviceId = parent.executionDeviceId ?? null;
      directory = parent.executionDirectory ?? null;
      rootId = parent.executionRootId ?? null;
    }
  }

  if (target === "device") {
    if (!deviceId) {
      return {
        message:
          "Sélectionnez un appareil disponible pour une exécution locale ou distante.",
        ok: false,
        status: 400,
      };
    }
    if (directory) {
      const sensitive = isSensitiveBlockedPath(directory);
      if (sensitive.blocked) {
        return {
          message:
            sensitive.reason ??
            "Ce dossier est interdit par la politique de sécurité.",
          ok: false,
          status: 400,
        };
      }
    }
  }

  // Idempotence sur cliSessionId (évite les doublons lors de reprises CLI).
  if (params.cliSessionId) {
    const [existing] = await db
      .select()
      .from(chat)
      .where(
        and(
          eq(chat.userId, params.userId),
          eq(chat.cliSessionId, params.cliSessionId)
        )
      )
      .limit(1);
    if (existing) {
      return {
        conversation: {
          cliSessionId: existing.cliSessionId ?? null,
          createdAt: existing.createdAt.toISOString(),
          executionDeviceId: existing.executionDeviceId ?? null,
          executionDeviceName: null,
          executionDirectory: existing.executionDirectory ?? null,
          executionTarget:
            (existing.executionTarget as ConversationExecutionTarget) ??
            "cloud",
          id: existing.id,
          lastMessageAt: existing.lastMessageAt.toISOString(),
          mode: existing.mode as "chat" | "agent" | "plan" | "may",
          parentChatId: existing.parentChatId ?? null,
          planMeta: existing.planMeta ?? null,
          syncSeq: existing.syncSeq ?? 0,
          title: existing.title,
        },
        ok: true,
      };
    }
  }

  const now = new Date();
  const [created] = await db
    .insert(chat)
    .values({
      cliSessionId: params.cliSessionId ?? null,
      createdAt: now,
      executionDeviceId: deviceId,
      executionDirectory: directory,
      executionRootId: rootId,
      executionTarget: target,
      lastMessageAt: now,
      mode: params.mode,
      parentChatId: params.parentChatId ?? null,
      syncSeq: 1,
      title: params.title?.trim().slice(0, 160) || "Nouvelle discussion",
      userId: params.userId,
    })
    .returning();

  return {
    conversation: {
      cliSessionId: created.cliSessionId ?? null,
      createdAt: created.createdAt.toISOString(),
      executionDeviceId: created.executionDeviceId ?? null,
      executionDeviceName: null,
      executionDirectory: created.executionDirectory ?? null,
      executionTarget:
        (created.executionTarget as ConversationExecutionTarget) ?? "cloud",
      id: created.id,
      lastMessageAt: created.lastMessageAt.toISOString(),
      mode: created.mode as "chat" | "agent" | "plan" | "may",
      parentChatId: created.parentChatId ?? null,
      planMeta: created.planMeta ?? null,
      syncSeq: created.syncSeq ?? 1,
      title: created.title,
    },
    ok: true,
  };
}

/**
 * CLI-D12 : bascule explicite (jamais automatique) d'une conversation dont
 * l'appareil est hors ligne vers une nouvelle conversation Cloud liée,
 * reprenant l'historique des messages avec avertissement fichiers locaux.
 */
export async function forkOfflineDeviceConversationToCloud(params: {
  userId: string;
  sourceChatId: string;
}): Promise<
  | {
      ok: true;
      conversation: SyncedConversationSummary;
      copiedMessages: number;
      warning: string;
    }
  | { ok: false; message: string; status: number }
> {
  const db = await dbReady();
  const [source] = await db
    .select()
    .from(chat)
    .where(
      and(eq(chat.id, params.sourceChatId), eq(chat.userId, params.userId))
    )
    .limit(1);

  if (!source) {
    return {
      message: "Conversation source introuvable.",
      ok: false,
      status: 404,
    };
  }
  if (source.mode === "may") {
    return {
      message: "Le fil May est déjà exclusivement dans le Cloud.",
      ok: false,
      status: 400,
    };
  }

  const now = new Date();
  const [cloudCopy] = await db
    .insert(chat)
    .values({
      createdAt: now,
      executionDeviceId: null,
      executionDirectory: null,
      executionRootId: null,
      executionTarget: "cloud",
      lastMessageAt: now,
      mode: source.mode,
      parentChatId: source.id,
      planMeta: source.planMeta ?? null,
      syncSeq: 1,
      title: `${source.title} (Cloud)`.slice(0, 160),
      userId: params.userId,
    })
    .returning();

  const history = await db
    .select()
    .from(message)
    .where(eq(message.chatId, source.id))
    .orderBy(asc(message.createdAt));

  if (history.length > 0) {
    await db.insert(message).values(
      history.map((m) => ({
        attachments: m.attachments,
        chatId: cloudCopy.id,
        createdAt: m.createdAt,
        id: globalThis.crypto.randomUUID(),
        parts: m.parts,
        role: m.role,
      }))
    );
  }

  const warning =
    "Conversation reprise dans le Cloud : l'historique des messages a été copié, mais les fichiers locaux de votre appareil ne suivent pas.";

  await recordCliRemoteAudit({
    action: "conversation.fork_offline_to_cloud",
    chatId: cloudCopy.id,
    deviceId: source.executionDeviceId,
    metadata: { copiedMessages: history.length, sourceChatId: source.id },
    result: "allowed",
    surface: "web",
    userId: params.userId,
  });

  return {
    conversation: {
      cliSessionId: null,
      createdAt: cloudCopy.createdAt.toISOString(),
      executionDeviceId: null,
      executionDeviceName: null,
      executionDirectory: null,
      executionTarget: "cloud",
      id: cloudCopy.id,
      lastMessageAt: cloudCopy.lastMessageAt.toISOString(),
      mode: cloudCopy.mode as "chat" | "agent" | "plan" | "may",
      parentChatId: cloudCopy.parentChatId ?? null,
      planMeta: cloudCopy.planMeta ?? null,
      syncSeq: 1,
      title: cloudCopy.title,
    },
    copiedMessages: history.length,
    ok: true,
    warning,
  };
}

export async function syncConversationEventsBatch(params: {
  userId: string;
  chatId: string;
  deviceId?: string | null;
  messages?: Array<{
    id: string;
    role: "user" | "assistant" | "system";
    parts: unknown[];
    createdAt?: string;
  }>;
  artifacts?: Array<{
    clientEventId: string;
    runId?: string | null;
    kind: "step" | "tool_call" | "diff" | "command_output" | "plan_deliverable";
    title: string;
    diffText?: string | null;
    commandOutput?: string | null;
    filePath?: string | null;
    metadata?: Record<string, unknown>;
  }>;
  planDeliverable?: {
    localPlanPath: string;
    title: string;
    markdown: string;
  };
}): Promise<
  | {
      ok: true;
      syncedMessages: number;
      syncedArtifacts: number;
      syncSeq: number;
      truncatedCount: number;
    }
  | { ok: false; message: string; status: number }
> {
  const db = await dbReady();
  const [conv] = await db
    .select()
    .from(chat)
    .where(and(eq(chat.id, params.chatId), eq(chat.userId, params.userId)))
    .limit(1);

  if (!conv) {
    return { message: "Conversation introuvable.", ok: false, status: 404 };
  }

  let syncedMessages = 0;
  let syncedArtifacts = 0;
  let truncatedCount = 0;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SYNCED_DIFF_RETENTION_MS);

  for (const msg of params.messages ?? []) {
    await db
      .insert(message)
      .values({
        attachments: [],
        chatId: conv.id,
        createdAt: msg.createdAt ? new Date(msg.createdAt) : now,
        id: msg.id,
        parts: msg.parts,
        role: msg.role,
      })
      .onConflictDoNothing({ target: message.id });
    syncedMessages += 1;
  }

  let nextSeq = conv.syncSeq ?? 0;

  for (const art of params.artifacts ?? []) {
    // CLI-D30 / CLI-D28 : jamais synchroniser le contenu d'un fichier .env ou sensible.
    if (
      art.filePath &&
      (isSecretEnvFile(art.filePath) ||
        isSensitiveBlockedPath(art.filePath).blocked)
    ) {
      continue;
    }

    let diffText = art.diffText ?? null;
    let commandOutput = art.commandOutput ?? null;
    let truncated = false;

    if (diffText) {
      const bounded = truncateUtf8WithNotice(diffText, MAX_SYNC_DIFF_BYTES);
      diffText = bounded.text;
      if (bounded.truncated) {
        truncated = true;
        truncatedCount += 1;
      }
    }
    if (commandOutput) {
      const bounded = truncateUtf8WithNotice(
        commandOutput,
        MAX_SYNC_COMMAND_OUTPUT_BYTES
      );
      commandOutput = bounded.text;
      if (bounded.truncated) {
        truncated = true;
        truncatedCount += 1;
      }
    }

    nextSeq += 1;
    await db
      .insert(syncedRunArtifact)
      .values({
        chatId: conv.id,
        clientEventId: art.clientEventId,
        commandOutput,
        deviceId: params.deviceId ?? conv.executionDeviceId ?? null,
        diffText,
        expiresAt,
        kind: art.kind,
        metadata: art.metadata ?? {},
        runId: art.runId ?? null,
        seq: nextSeq,
        title: art.title.slice(0, 240),
        truncated,
        userId: params.userId,
      })
      .onConflictDoNothing({
        target: [syncedRunArtifact.chatId, syncedRunArtifact.clientEventId],
      });
    syncedArtifacts += 1;
  }

  // CLI-D9 : synchronisation explicite du livrable Plan (~/.mai/plan/*.md) uniquement.
  let updatedPlanMeta = conv.planMeta;
  if (params.planDeliverable && conv.mode === "plan") {
    const normalizedPlanPath = params.planDeliverable.localPlanPath.replaceAll(
      "\\",
      "/"
    );
    if (normalizedPlanPath.includes("/.mai/plan/")) {
      const boundedMd = truncateUtf8WithNotice(
        params.planDeliverable.markdown,
        MAX_PLAN_DELIVERABLE_BYTES
      );
      nextSeq += 1;
      await db
        .insert(syncedRunArtifact)
        .values({
          chatId: conv.id,
          clientEventId: `plan:${normalizedPlanPath}:${nextSeq}`,
          commandOutput: null,
          deviceId: params.deviceId ?? conv.executionDeviceId ?? null,
          diffText: boundedMd.text,
          expiresAt,
          kind: "plan_deliverable",
          metadata: { localPlanPath: params.planDeliverable.localPlanPath },
          seq: nextSeq,
          title: params.planDeliverable.title.slice(0, 200),
          truncated: boundedMd.truncated,
          userId: params.userId,
        })
        .onConflictDoNothing({
          target: [syncedRunArtifact.chatId, syncedRunArtifact.clientEventId],
        });
      updatedPlanMeta = {
        ...(conv.planMeta ?? {}),
        localPlanPath: params.planDeliverable.localPlanPath,
        title: params.planDeliverable.title.slice(0, 200),
      };
      syncedArtifacts += 1;
    }
  }

  await db
    .update(chat)
    .set({
      lastMessageAt: now,
      planMeta: updatedPlanMeta,
      syncSeq: sql`GREATEST(${chat.syncSeq}, ${nextSeq})`,
    })
    .where(eq(chat.id, conv.id));

  return {
    ok: true,
    syncSeq: nextSeq,
    syncedArtifacts,
    syncedMessages,
    truncatedCount,
  };
}

export async function getSyncedConversationDetail(params: {
  userId: string;
  chatId: string;
  limit?: number;
  offset?: number;
}) {
  // Purge opportuniste throttlée des diffs > 90 j (zéro polling continu Neon).
  await purgeExpiredSyncedDiffs().catch(() => 0);

  const db = await dbReady();
  const [conv] = await db
    .select()
    .from(chat)
    .where(and(eq(chat.id, params.chatId), eq(chat.userId, params.userId)))
    .limit(1);

  if (!conv) {
    return null;
  }

  const limit = Math.min(100, Math.max(1, params.limit ?? 50));
  const offset = Math.max(0, params.offset ?? 0);

  const [msgs, arts] = await Promise.all([
    db
      .select()
      .from(message)
      .where(eq(message.chatId, conv.id))
      .orderBy(asc(message.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select()
      .from(syncedRunArtifact)
      .where(eq(syncedRunArtifact.chatId, conv.id))
      .orderBy(asc(syncedRunArtifact.seq))
      .limit(200),
  ]);

  const nowMs = Date.now();
  return {
    artifacts: arts.map((a) => {
      const expired = Boolean(a.purgedAt) || a.expiresAt.getTime() <= nowMs;
      return {
        commandOutput: expired ? null : a.commandOutput,
        createdAt: a.createdAt.toISOString(),
        diffExpired: expired,
        diffText: expired ? null : a.diffText,
        expiredNotice: expired ? DIFF_EXPIRED_NOTICE : null,
        id: a.id,
        kind: a.kind,
        metadata: a.metadata,
        seq: a.seq,
        title: a.title,
        truncated: a.truncated,
      };
    }),
    conversation: {
      cliSessionId: conv.cliSessionId ?? null,
      createdAt: conv.createdAt.toISOString(),
      executionDeviceId: conv.executionDeviceId ?? null,
      executionDirectory: conv.executionDirectory ?? null,
      executionTarget:
        (conv.executionTarget as ConversationExecutionTarget) ?? "cloud",
      id: conv.id,
      lastMessageAt: conv.lastMessageAt.toISOString(),
      mode: conv.mode,
      parentChatId: conv.parentChatId ?? null,
      planMeta: conv.planMeta ?? null,
      syncSeq: conv.syncSeq ?? 0,
      title: conv.title,
    },
    messages: msgs.map((m) => ({
      createdAt: m.createdAt.toISOString(),
      id: m.id,
      parts: m.parts,
      role: m.role,
    })),
  };
}

/**
 * CLI-D39 : supprime la conversation dans le Cloud et émet une tombstone pour
 * le CLI, sans jamais toucher aux fichiers du projet sur l'appareil.
 */
export async function deleteSyncedConversation(params: {
  userId: string;
  chatId: string;
  originSurface: "web" | "cli";
}): Promise<boolean> {
  const db = await dbReady();
  const [conv] = await db
    .select({ cliSessionId: chat.cliSessionId, id: chat.id, mode: chat.mode })
    .from(chat)
    .where(and(eq(chat.id, params.chatId), eq(chat.userId, params.userId)))
    .limit(1);

  if (!conv || conv.mode === "may") {
    return false;
  }

  await db
    .insert(cliSyncTombstone)
    .values({
      chatId: conv.id,
      cliSessionId: conv.cliSessionId ?? null,
      originSurface: params.originSurface,
      userId: params.userId,
    })
    .onConflictDoNothing({
      target: [cliSyncTombstone.userId, cliSyncTombstone.chatId],
    });

  await db
    .delete(chat)
    .where(and(eq(chat.id, conv.id), eq(chat.userId, params.userId)));

  return true;
}
