"use client";

import { AlertTriangleIcon } from "@mdevs/icons";
import type { ComponentProps } from "react";
import { AgentComposer } from "@/components/agent/agent-composer";
import { AgentMessageQueueBar } from "@/components/agent/agent-message-queue-bar";
import type { ProjectLite } from "@/hooks/use-projects";
import { PLAN_HOME_PLACEHOLDER } from "@/lib/agent/channel";
import { apiEndpoints } from "@/lib/client/api-endpoints";

type QueueBarProps = Omit<
  ComponentProps<typeof AgentMessageQueueBar>,
  "canInjectMidRun" | "mode"
>;

type BaseComposerProps = Omit<
  ComponentProps<typeof AgentComposer>,
  "chatId" | "onProjectChange" | "placeholder" | "queueCount"
>;

export function AgentComposerSlot({
  activeCloudRunId,
  chatId,
  composerProps,
  isNewChat,
  isPlanMode,
  onProjectChange,
  queue,
  showHome,
  showModelCompatibilityWarning,
}: {
  activeCloudRunId: string | null;
  chatId: string;
  composerProps: BaseComposerProps;
  isNewChat: boolean;
  isPlanMode: boolean;
  onProjectChange: (next: ProjectLite | null) => void;
  queue: QueueBarProps;
  showHome: boolean;
  showModelCompatibilityWarning: boolean;
}) {
  return (
    <div className="relative z-30 shrink-0 border-t border-border/10 bg-background px-2 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] md:px-4">
      <div className="mx-auto w-full max-w-3xl">
        {showModelCompatibilityWarning ? (
          <div
            className="mb-2 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-5 text-warning"
            role="status"
          >
            <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
            <span>
              Ce modèle ne peut pas exécuter la boucle d&apos;outils Agent.
              Choisissez un modèle compatible pour envoyer une nouvelle tâche.
            </span>
          </div>
        ) : null}
        <AgentMessageQueueBar
          canInjectMidRun={Boolean(activeCloudRunId)}
          injectingId={queue.injectingId}
          items={queue.items}
          mode={composerProps.mode ?? "agent"}
          onClear={queue.onClear}
          onInjectNow={queue.onInjectNow}
          onMoveDown={queue.onMoveDown}
          onMoveUp={queue.onMoveUp}
          onRemove={queue.onRemove}
          onResume={queue.onResume}
          onUpdateText={queue.onUpdateText}
          paused={queue.paused}
        />
        <AgentComposer
          {...composerProps}
          chatId={isNewChat ? null : chatId}
          onProjectChange={(next) => {
            onProjectChange(next);
            if (!isNewChat) {
              fetch(apiEndpoints.chatById(chatId), {
                body: JSON.stringify({ projectId: next?.id ?? null }),
                headers: { "Content-Type": "application/json" },
                method: "PATCH",
              })
                .then((response) => {
                  if (!response.ok) {
                    throw new Error(String(response.status));
                  }
                })
                .catch(() => {
                  // L'association reste appliquée localement ; le prochain envoi
                  // retransmettra projectId et rattrapera l'état serveur.
                });
            }
          }}
          placeholder={
            showHome
              ? isPlanMode
                ? PLAN_HOME_PLACEHOLDER
                : undefined
              : "Précisez, ajustez ou poursuivez la tâche"
          }
          queueCount={queue.items.length}
        />
      </div>
    </div>
  );
}
