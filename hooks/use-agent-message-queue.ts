"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { AgentComposerSubmit } from "@/components/agent/agent-composer";
import {
  type AgentMessageQueueState,
  clearAgentQueue,
  enqueueAgentMessage,
  INITIAL_AGENT_QUEUE_STATE,
  MAX_QUEUED_AGENT_MESSAGES,
  moveQueuedAgentMessage,
  pauseAgentQueue,
  type QueuedAgentMessage,
  removeQueuedAgentMessage,
  resumeAgentQueue,
  shiftNextQueuedAgentMessage,
  updateQueuedAgentMessageText,
} from "@/lib/agent/message-queue";
import { generateUUID } from "@/lib/utils";

/**
 * Orchestration client de la file d'attente FIFO pour les modes Agent et Plan.
 *
 * - Empile les messages pendant un run actif (Cloud ou Appareil distant).
 * - Dépile automatiquement le prochain message dès que `isBusy` passe de
 *   `true` à `false` sans erreur ni mise en pause manuelle.
 * - Permet d'injecter immédiatement un message en cours de run Cloud via
 *   `POST /api/agent/runs/[id]/reorient`.
 */
export function useAgentMessageQueue({
  activeCloudRunId,
  hasError,
  isBusy,
  mode,
  onDispatch,
}: {
  activeCloudRunId: string | null;
  hasError: boolean;
  isBusy: boolean;
  mode: "agent" | "plan";
  onDispatch: (payload: AgentComposerSubmit) => void;
}) {
  const [queueState, setQueueState] = useState<AgentMessageQueueState>(
    INITIAL_AGENT_QUEUE_STATE
  );
  const [injectingId, setInjectingId] = useState<string | null>(null);

  const wasBusyRef = useRef(isBusy);
  const dispatchRef = useRef(onDispatch);
  dispatchRef.current = onDispatch;

  const enqueue = useCallback(
    (payload: AgentComposerSubmit): boolean => {
      let accepted = false;
      let failureReason: "empty" | "full" | null = null;

      setQueueState((current) => {
        const result = enqueueAgentMessage(
          current,
          {
            attachments: payload.attachments,
            id: generateUUID(),
            options: payload.options,
            text: payload.text,
          },
          mode
        );
        if (!result.ok) {
          failureReason = result.reason;
          return current;
        }
        accepted = true;
        return result.state;
      });

      if (failureReason === "full") {
        toast.warning(
          `File d'attente pleine (${MAX_QUEUED_AGENT_MESSAGES} messages maximum).`
        );
      } else if (accepted) {
        toast.success("Message ajouté à la file d'attente.");
      }
      return accepted;
    },
    [mode]
  );

  const remove = useCallback((id: string) => {
    setQueueState((current) => removeQueuedAgentMessage(current, id));
  }, []);

  const updateText = useCallback((id: string, nextText: string) => {
    setQueueState((current) =>
      updateQueuedAgentMessageText(current, id, nextText)
    );
  }, []);

  const moveUp = useCallback((id: string) => {
    setQueueState((current) => moveQueuedAgentMessage(current, id, -1));
  }, []);

  const moveDown = useCallback((id: string) => {
    setQueueState((current) => moveQueuedAgentMessage(current, id, 1));
  }, []);

  const pause = useCallback(() => {
    setQueueState((current) => pauseAgentQueue(current));
  }, []);

  const clear = useCallback(() => {
    setQueueState(clearAgentQueue());
  }, []);

  const dispatchNextNow = useCallback(() => {
    let shifted: QueuedAgentMessage | null = null;
    setQueueState((current) => {
      const resumed = resumeAgentQueue(current);
      const outcome = shiftNextQueuedAgentMessage(resumed);
      shifted = outcome.next;
      return outcome.state;
    });
    if (shifted) {
      const nextMsg = shifted as QueuedAgentMessage;
      dispatchRef.current({
        attachments: nextMsg.attachments,
        options: nextMsg.options,
        text: nextMsg.text,
      });
    }
  }, []);

  const resume = useCallback(() => {
    if (!isBusy) {
      dispatchNextNow();
      return;
    }
    setQueueState((current) => resumeAgentQueue(current));
  }, [dispatchNextNow, isBusy]);

  // Met la file en pause si le run courant se termine en erreur afin d'éviter
  // d'enchaîner des tours sur un état en échec sans accord utilisateur.
  useEffect(() => {
    if (hasError && queueState.items.length > 0 && !queueState.paused) {
      setQueueState((current) => pauseAgentQueue(current));
    }
  }, [hasError, queueState.items.length, queueState.paused]);

  // Auto-dépilage dès la fin normale d'un run actif (`isBusy: true -> false`).
  useEffect(() => {
    const wasBusy = wasBusyRef.current;
    wasBusyRef.current = isBusy;
    if (
      wasBusy &&
      !isBusy &&
      !hasError &&
      !queueState.paused &&
      queueState.items.length > 0
    ) {
      const timer = window.setTimeout(() => {
        dispatchNextNow();
      }, 120);
      return () => window.clearTimeout(timer);
    }
  }, [
    dispatchNextNow,
    hasError,
    isBusy,
    queueState.items.length,
    queueState.paused,
  ]);

  // Réorientation immédiate sur un run Cloud actif via `/api/agent/runs/[id]/reorient`
  const injectNow = useCallback(
    async (id: string) => {
      if (!activeCloudRunId) {
        toast.info(
          "Aucun run Cloud actif à réorienter : le message partira au tour suivant."
        );
        return;
      }
      const target = queueState.items.find((item) => item.id === id);
      if (!target) return;
      if (!target.text.trim()) {
        toast.info(
          "Un message sans texte ne peut pas être injecté en réorientation."
        );
        return;
      }
      setInjectingId(id);
      try {
        const res = await fetch(
          `/api/agent/runs/${encodeURIComponent(activeCloudRunId)}/reorient`,
          {
            body: JSON.stringify({
              instruction: {
                stopRequested: false,
                text: target.text.slice(0, 2000),
              },
            }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          }
        );
        const data = (await res.json().catch(() => null)) as {
          message?: string;
          ok?: boolean;
        } | null;
        if (!res.ok || !data?.ok) {
          toast.error(
            data?.message ??
              "Impossible d'injecter cette consigne sur le run en cours."
          );
          return;
        }
        setQueueState((current) => removeQueuedAgentMessage(current, id));
        toast.success(
          "Consigne injectée : elle sera prise en compte à la prochaine étape."
        );
      } catch {
        toast.error("Erreur réseau lors de la réorientation du run.");
      } finally {
        setInjectingId(null);
      }
    },
    [activeCloudRunId, queueState.items]
  );

  return {
    clear,
    enqueue,
    injectNow,
    injectingId,
    items: queueState.items,
    moveDown,
    moveUp,
    pause,
    paused: queueState.paused,
    remove,
    resume,
    updateText,
  };
}
