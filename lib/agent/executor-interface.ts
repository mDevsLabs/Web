import type { ConversationExecutionTarget } from "@/lib/code/bridge-config";

/**
 * Contrat d'exécuteur unique pour le moteur Agent/Plan (RUN-2).
 *
 * Un seul moteur métier, deux exécuteurs (`cloud` et `device`) : les outils,
 * permissions, approbations et événements de timeline restent identiques ;
 * seules les capacités déclarées d'accès aux fichiers locaux, shell et git
 * diffèrent entre les deux lieux d'exécution.
 */

export type ExecutorCapabilities = {
  readonly localFiles: boolean;
  readonly localGit: boolean;
  readonly localShell: boolean;
  readonly cloudPluginGateway: boolean;
  readonly planReadOnlyEnforced: boolean;
  readonly supportsCheckpointRevert: boolean;
  readonly supportsLiveFileExplorer: boolean;
};

export const CLOUD_EXECUTOR_CAPABILITIES: ExecutorCapabilities = {
  cloudPluginGateway: true,
  localFiles: false,
  localGit: false,
  localShell: false,
  planReadOnlyEnforced: true,
  supportsCheckpointRevert: false,
  supportsLiveFileExplorer: false,
};

export const DEVICE_EXECUTOR_CAPABILITIES: ExecutorCapabilities = {
  cloudPluginGateway: true,
  localFiles: true,
  localGit: true,
  localShell: true,
  planReadOnlyEnforced: true,
  supportsCheckpointRevert: true,
  supportsLiveFileExplorer: true,
};

export type ExecutorStartRunInput = {
  readonly chatId: string;
  readonly userId: string;
  readonly mode: "agent" | "plan";
  readonly prompt: string;
  readonly deviceId?: string;
  readonly directory?: string;
};

export type ExecutorRunAction =
  | { readonly type: "message"; readonly text: string }
  | {
      readonly type: "approve";
      readonly approvalId: string;
      readonly scope?: "once" | "session_tool_type";
    }
  | {
      readonly type: "deny";
      readonly approvalId: string;
      readonly reason?: string;
    }
  | { readonly type: "stop" }
  | { readonly type: "revert_last_run"; readonly forceOnConflict?: boolean };

export interface AgentExecutor {
  readonly capabilities: ExecutorCapabilities;
  readonly kind: ConversationExecutionTarget;
  performAction: (params: {
    userId: string;
    chatId: string;
    runId: string;
    deviceId?: string;
    action: ExecutorRunAction;
  }) => Promise<{
    ok: boolean;
    conflictFiles?: string[];
    errorCode?: string;
    message?: string;
    data?: Record<string, unknown>;
  }>;
  startRun: (input: ExecutorStartRunInput) => Promise<{
    ok: boolean;
    runId?: string;
    queuedPosition?: number;
    parallelSameFolderWarning?: boolean;
    errorCode?: string;
    message?: string;
  }>;
}
