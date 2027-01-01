import { describe, expect, it } from "vitest";
import type { AgentRequestOptions } from "@/hooks/use-agent-chat";
import {
  clearAgentQueue,
  enqueueAgentMessage,
  INITIAL_AGENT_QUEUE_STATE,
  MAX_QUEUED_AGENT_MESSAGES,
  moveQueuedAgentMessage,
  pauseAgentQueue,
  removeQueuedAgentMessage,
  resumeAgentQueue,
  shiftNextQueuedAgentMessage,
  updateQueuedAgentMessageText,
} from "@/lib/agent/message-queue";

const BASE_OPTIONS: AgentRequestOptions = {
  assistantId: null,
  audioEnabled: true,
  enabledCategories: null,
  forceWeb: true,
  imageEnabled: true,
  mcpServerIds: [],
  memoryEnabled: true,
  projectId: null,
  reasoningLevel: "high",
  skillId: null,
  skillParams: null,
  tasksEnabled: false,
  toolMode: "auto",
};

describe("File d'attente de messages Agent & Plan (FIFO)", () => {
  it("empile et dépile les messages dans l'ordre FIFO", () => {
    const r1 = enqueueAgentMessage(
      INITIAL_AGENT_QUEUE_STATE,
      {
        attachments: [],
        id: "m1",
        options: BASE_OPTIONS,
        text: "Première étape",
      },
      "agent"
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    const r2 = enqueueAgentMessage(
      r1.state,
      {
        attachments: [],
        id: "m2",
        options: BASE_OPTIONS,
        text: "Deuxième étape",
      },
      "agent"
    );
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;

    const first = shiftNextQueuedAgentMessage(r2.state);
    expect(first.next?.id).toBe("m1");
    expect(first.state.items.map((i) => i.id)).toEqual(["m2"]);

    const second = shiftNextQueuedAgentMessage(first.state);
    expect(second.next?.id).toBe("m2");
    expect(second.state.items).toHaveLength(0);
  });

  it("impose les contraintes lecture seule du mode Plan lors de la mise en file", () => {
    const res = enqueueAgentMessage(
      INITIAL_AGENT_QUEUE_STATE,
      {
        attachments: [],
        id: "p1",
        options: BASE_OPTIONS,
        text: "Planifier la migration",
      },
      "plan"
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const queued = res.state.items[0];
    expect(queued.options.audioEnabled).toBe(false);
    expect(queued.options.imageEnabled).toBe(false);
    expect(queued.options.memoryEnabled).toBe(false);
    expect(queued.options.tasksEnabled).toBe(true);
    expect(queued.options.forceWeb).toBe(true);
  });

  it("refuse les messages vides et applique le plafond maximal de la file", () => {
    const empty = enqueueAgentMessage(
      INITIAL_AGENT_QUEUE_STATE,
      { attachments: [], id: "empty", options: BASE_OPTIONS, text: "   " },
      "agent"
    );
    expect(empty).toEqual({ ok: false, reason: "empty" });

    let state = INITIAL_AGENT_QUEUE_STATE;
    for (let i = 0; i < MAX_QUEUED_AGENT_MESSAGES; i += 1) {
      const added = enqueueAgentMessage(
        state,
        {
          attachments: [],
          id: `id-${i}`,
          options: BASE_OPTIONS,
          text: `Msg ${i}`,
        },
        "agent"
      );
      expect(added.ok).toBe(true);
      if (added.ok) state = added.state;
    }

    const overflow = enqueueAgentMessage(
      state,
      { attachments: [], id: "overflow", options: BASE_OPTIONS, text: "Trop" },
      "agent"
    );
    expect(overflow).toEqual({ ok: false, reason: "full" });
  });

  it("permet d'éditer, réordonner, mettre en pause, reprendre, supprimer et vider", () => {
    let state = INITIAL_AGENT_QUEUE_STATE;
    for (const [id, text] of [
      ["a", "Premier"],
      ["b", "Second"],
      ["c", "Troisième"],
    ] as const) {
      const r = enqueueAgentMessage(
        state,
        { attachments: [], id, options: BASE_OPTIONS, text },
        "agent"
      );
      if (r.ok) state = r.state;
    }

    state = updateQueuedAgentMessageText(state, "b", "Second modifié");
    expect(state.items[1]?.text).toBe("Second modifié");

    state = moveQueuedAgentMessage(state, "c", -1);
    expect(state.items.map((i) => i.id)).toEqual(["a", "c", "b"]);

    state = pauseAgentQueue(state);
    expect(state.paused).toBe(true);
    state = resumeAgentQueue(state);
    expect(state.paused).toBe(false);

    state = removeQueuedAgentMessage(state, "c");
    expect(state.items.map((i) => i.id)).toEqual(["a", "b"]);

    state = clearAgentQueue();
    expect(state.items).toHaveLength(0);
    expect(state.paused).toBe(false);
  });
});
