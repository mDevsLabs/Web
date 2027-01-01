import "server-only";

import {
  type AgentExecutor,
  DEVICE_EXECUTOR_CAPABILITIES,
  type ExecutorRunAction,
  type ExecutorStartRunInput,
} from "@/lib/agent/executor-interface";
import { relaySignedDeviceRequest } from "@/lib/code/remote-relay";

/**
 * Exécuteur distant sur appareil CLI.
 *
 * Implémente le même contrat `AgentExecutor` que l'exécuteur Cloud : les
 * actions sont relayées vers le serveur local de l'appareil via tunnel signé.
 */
export const remoteDeviceExecutor: AgentExecutor = {
  capabilities: DEVICE_EXECUTOR_CAPABILITIES,
  kind: "device",

  async startRun(input: ExecutorStartRunInput) {
    if (!input.deviceId || !input.directory) {
      return {
        errorCode: "invalid_target",
        message: "Appareil et dossier requis pour un run sur appareil.",
        ok: false,
      };
    }

    const res = await relaySignedDeviceRequest<{
      modelId?: string | null;
      parallelSameFolderWarning?: boolean;
      queuedPosition?: number;
      reasoningLevel?: string | null;
      runId?: string;
    }>({
      auditAction: `remote.run.start.${input.mode}`,
      body: {
        chatId: input.chatId,
        ...(input.command ? { command: input.command } : {}),
        directory: input.directory,
        // Le mode est transmis explicitement et vérifié côté appareil (Plan lecture seule).
        mode: input.mode,
        ...(input.modelId ? { modelId: input.modelId } : {}),
        prompt: input.prompt,
        ...(input.reasoningLevel === undefined
          ? {}
          : { reasoningLevel: input.reasoningLevel }),
      },
      chatId: input.chatId,
      deviceId: input.deviceId,
      method: "POST",
      path: "/api/remote/runs",
      targetDirectory: input.directory,
      userId: input.userId,
    });

    if (!res.ok) {
      return {
        errorCode: res.code,
        message: res.message,
        ok: false,
      };
    }

    return {
      modelId: res.data.modelId ?? input.modelId ?? null,
      ok: true,
      parallelSameFolderWarning: Boolean(res.data.parallelSameFolderWarning),
      queuedPosition: res.data.queuedPosition ?? 0,
      reasoningLevel: res.data.reasoningLevel ?? input.reasoningLevel ?? null,
      runId: res.data.runId,
    };
  },

  async performAction(params: {
    userId: string;
    chatId: string;
    runId: string;
    deviceId?: string;
    action: ExecutorRunAction;
  }) {
    if (!params.deviceId) {
      return {
        errorCode: "device_not_found",
        message: "Identifiant d'appareil manquant.",
        ok: false,
      };
    }

    const res = await relaySignedDeviceRequest<{
      conflictFiles?: string[];
      ok?: boolean;
      message?: string;
      modelId?: string | null;
      reasoningLevel?: string | null;
    }>({
      auditAction: `remote.run.${params.action.type}`,
      body: {
        action: params.action,
        chatId: params.chatId,
      },
      chatId: params.chatId,
      deviceId: params.deviceId,
      method: "POST",
      path: `/api/remote/runs/${encodeURIComponent(params.runId)}/action`,
      runId: params.runId,
      userId: params.userId,
    });

    if (!res.ok) {
      return {
        errorCode: res.code,
        message: res.message,
        ok: false,
      };
    }

    return {
      conflictFiles: res.data.conflictFiles,
      data: res.data as Record<string, unknown>,
      message: res.data.message,
      ok: true,
    };
  },
};

export async function fetchRemoteRunSnapshot(params: {
  userId: string;
  deviceId: string;
  chatId: string;
  runId: string;
}) {
  return relaySignedDeviceRequest<{
    ok: boolean;
    run?: Record<string, unknown>;
  }>({
    auditAction: "remote.run.state",
    chatId: params.chatId,
    deviceId: params.deviceId,
    method: "GET",
    path: `/api/remote/runs/${encodeURIComponent(params.runId)}/state`,
    runId: params.runId,
    timeoutMs: 12_000,
    userId: params.userId,
  });
}

export async function fetchActiveRemoteRunForChat(params: {
  userId: string;
  deviceId: string;
  chatId: string;
}) {
  return relaySignedDeviceRequest<{
    ok: boolean;
    run?: Record<string, unknown> | null;
  }>({
    auditAction: "remote.chat.active",
    chatId: params.chatId,
    deviceId: params.deviceId,
    method: "GET",
    path: `/api/remote/chats/${encodeURIComponent(params.chatId)}/active`,
    timeoutMs: 12_000,
    userId: params.userId,
  });
}

export async function fetchRemoteDeviceCommands(params: {
  userId: string;
  deviceId: string;
  directory: string;
}) {
  const path = `/api/remote/commands?directory=${encodeURIComponent(params.directory)}`;
  return relaySignedDeviceRequest<{
    ok: boolean;
    commands?: Array<{ name: string; description: string }>;
  }>({
    auditAction: "remote.commands.list",
    deviceId: params.deviceId,
    method: "GET",
    path,
    targetDirectory: params.directory,
    timeoutMs: 12_000,
    userId: params.userId,
  });
}

export async function fetchRemoteDeviceHealth(params: {
  userId: string;
  deviceId: string;
}) {
  return relaySignedDeviceRequest<{
    ok: boolean;
    activeRunCount?: number;
    activeSessionCount?: number;
    hostname?: string;
    platform?: string;
    arch?: string;
    protocolVersion?: number;
    uptimeSeconds?: number;
    streamEpoch?: string;
  }>({
    auditAction: "remote.device.health",
    deviceId: params.deviceId,
    method: "GET",
    path: "/api/remote/health",
    timeoutMs: 10_000,
    userId: params.userId,
  });
}

export async function fetchRemoteGitDiff(params: {
  userId: string;
  deviceId: string;
  directory: string;
}) {
  const path = `/api/remote/git/diff?directory=${encodeURIComponent(params.directory)}`;
  return relaySignedDeviceRequest<{
    ok: boolean;
    isGitRepo?: boolean;
    branch?: string | null;
    changedFiles?: Array<{ path: string; status: string }>;
    diffText?: string;
    truncated?: boolean;
  }>({
    auditAction: "remote.git.diff",
    deviceId: params.deviceId,
    method: "GET",
    path,
    targetDirectory: params.directory,
    timeoutMs: 15_000,
    userId: params.userId,
  });
}
