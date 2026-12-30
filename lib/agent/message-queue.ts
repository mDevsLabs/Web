import type { AgentRequestOptions } from "@/hooks/use-agent-chat";
import type { Attachment } from "@/lib/types";

/**
 * File d'attente FIFO pure pour les messages en attente dans les modes Agent
 * et Plan (Cloud comme Appareil distant).
 *
 * Isolée de React pour être directement testable : bornée contre le spam,
 * garantit l'immutabilité, préserve les garde-fous lecture seule du mode Plan
 * et distingue explicitement la mise en pause (après un Stop ou une erreur) de
 * l'état actif.
 */

export const MAX_QUEUED_AGENT_MESSAGES = 10;

export type QueuedAgentMessage = {
  attachments: Attachment[];
  createdAt: number;
  id: string;
  options: AgentRequestOptions;
  text: string;
};

export type AgentMessageQueueState = {
  items: QueuedAgentMessage[];
  paused: boolean;
};

export const INITIAL_AGENT_QUEUE_STATE: AgentMessageQueueState = {
  items: [],
  paused: false,
};

/**
 * Applique les contraintes lecture seule du mode Plan sur un snapshot d'options
 * avant sa mise en file (afin qu'un message mis en queue en mode Plan ne puisse
 * jamais déclencher d'écriture média ou mémoire au dépilage).
 */
export function normalizeQueuedOptionsForMode(
  options: AgentRequestOptions,
  mode: "agent" | "plan"
): AgentRequestOptions {
  if (mode === "plan") {
    return {
      ...options,
      audioEnabled: false,
      imageEnabled: false,
      memoryEnabled: false,
      tasksEnabled: true,
    };
  }
  return { ...options };
}

export function enqueueAgentMessage(
  state: AgentMessageQueueState,
  item: Omit<QueuedAgentMessage, "createdAt" | "id"> & {
    createdAt?: number;
    id: string;
  },
  mode: "agent" | "plan"
):
  | { ok: true; state: AgentMessageQueueState }
  | { ok: false; reason: "empty" | "full" } {
  const trimmed = item.text.trim();
  if (!trimmed && item.attachments.length === 0) {
    return { ok: false, reason: "empty" };
  }
  if (state.items.length >= MAX_QUEUED_AGENT_MESSAGES) {
    return { ok: false, reason: "full" };
  }
  const entry: QueuedAgentMessage = {
    attachments: [...item.attachments],
    createdAt: item.createdAt ?? Date.now(),
    id: item.id,
    options: normalizeQueuedOptionsForMode(item.options, mode),
    text: trimmed,
  };
  return {
    ok: true,
    state: {
      items: [...state.items, entry],
      paused: state.paused,
    },
  };
}

export function removeQueuedAgentMessage(
  state: AgentMessageQueueState,
  id: string
): AgentMessageQueueState {
  const items = state.items.filter((item) => item.id !== id);
  return {
    items,
    paused: items.length === 0 ? false : state.paused,
  };
}

export function updateQueuedAgentMessageText(
  state: AgentMessageQueueState,
  id: string,
  nextText: string
): AgentMessageQueueState {
  const trimmed = nextText.trim();
  if (!trimmed) {
    return state;
  }
  return {
    items: state.items.map((item) =>
      item.id === id ? { ...item, text: trimmed } : item
    ),
    paused: state.paused,
  };
}

export function moveQueuedAgentMessage(
  state: AgentMessageQueueState,
  id: string,
  direction: -1 | 1
): AgentMessageQueueState {
  const idx = state.items.findIndex((item) => item.id === id);
  const targetIdx = idx + direction;
  if (idx < 0 || targetIdx < 0 || targetIdx >= state.items.length) {
    return state;
  }
  const items = [...state.items];
  const [moved] = items.splice(idx, 1);
  items.splice(targetIdx, 0, moved);
  return {
    items,
    paused: state.paused,
  };
}

export function shiftNextQueuedAgentMessage(state: AgentMessageQueueState): {
  next: QueuedAgentMessage | null;
  state: AgentMessageQueueState;
} {
  if (state.items.length === 0) {
    return { next: null, state };
  }
  const [next, ...rest] = state.items;
  return {
    next,
    state: {
      items: rest,
      paused: rest.length === 0 ? false : state.paused,
    },
  };
}

export function pauseAgentQueue(
  state: AgentMessageQueueState
): AgentMessageQueueState {
  if (state.items.length === 0) {
    return state;
  }
  return { ...state, paused: true };
}

export function resumeAgentQueue(
  state: AgentMessageQueueState
): AgentMessageQueueState {
  return { ...state, paused: false };
}

export function clearAgentQueue(): AgentMessageQueueState {
  return INITIAL_AGENT_QUEUE_STATE;
}
