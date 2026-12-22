import "server-only";

import {
  type AgentExecutor,
  DEVICE_EXECUTOR_CAPABILITIES,
  type ExecutorRunAction,
  type ExecutorStartRunInput,
} from "@/lib/agent/executor-interface";
import { relaySignedDeviceRequest } from "@/lib/code/remote-relay";

/**
 * Exécuteur distant sur appareil CLI (RUN-2, RUN-3, RUN-4).
 *
 * Implémente le même contrat `AgentExecutor` que l'exécuteur Cloud : aucun
 * fork de logique métier ; les actions sont relayées vers le serveur headless
 * local de l'appareil via OpenTunnel signé (SEC-2 / SEC-4).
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
      runId?: string;
      queuedPosition?: number;
      parallelSameFolderWarning?: boolean;
    }>({
      auditAction: `remote.run.start.${input.mode}`,
      body: {
        chatId: input.chatId,
        directory: input.directory,
        // Le mode est transmis explicitement et vérifié côté appareil (Plan lecture seule).
        mode: input.mode,
        prompt: input.prompt,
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
      ok: true,
      parallelSameFolderWarning: Boolean(res.data.parallelSameFolderWarning),
      queuedPosition: res.data.queuedPosition ?? 0,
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
