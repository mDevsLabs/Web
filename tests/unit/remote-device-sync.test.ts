import { describe, expect, it } from "vitest";
import type { RemoteLiveStreamState } from "@/hooks/use-remote-run-stream";
import {
  buildLiveRemoteAssistantMessage,
  remoteStreamToAgentState,
  shouldReopenRemoteStream,
} from "@/lib/agent/remote-stream-adapter";

function makeStream(
  overrides: Partial<RemoteLiveStreamState> = {}
): RemoteLiveStreamState {
  return {
    activeMode: "agent",
    activeModelId: "mai-3-omni",
    activeReasoningLevel: "xhigh",
    artifacts: [],
    currentTurnId: "11111111-1111-4111-8111-111111111111",
    durationMs: 4300,
    error: null,
    pendingApprovals: [],
    pendingForms: [],
    reasoning: "Analyse du projet en cours.",
    reconnectAttempt: 0,
    shells: [],
    status: "running",
    stepCount: 2,
    text: "**Résumé** : tout est prêt.",
    tools: [
      {
        inputPreview: "package.json",
        status: "completed",
        toolCallId: "tc-1",
        toolName: "read_file",
      },
    ],
    usage: {
      inputTokens: 1200,
      outputTokens: 350,
      reasoningTokens: 150,
      totalTokens: 1550,
    },
    ...overrides,
  };
}

describe("Adaptateur de flux appareils locaux", () => {
  it("rouvre le flux SSE avant un nouveau tour si la socket s'est fermée après un run terminé", () => {
    expect(
      shouldReopenRemoteStream({ hasRunId: true, streamAlive: false })
    ).toBe(true);
    expect(
      shouldReopenRemoteStream({ hasRunId: true, streamAlive: true })
    ).toBe(false);
    expect(
      shouldReopenRemoteStream({ hasRunId: false, streamAlive: false })
    ).toBe(false);
  });

  it("mappe un flux distant vers AgentStreamState compatible avec la timeline Cloud", () => {
    const adapted = remoteStreamToAgentState(makeStream(), {
      fallbackModelId: "mai-3-opal",
      fallbackReasoningLevel: "medium",
      isPlanMode: false,
      runId: "22222222-2222-4222-8222-222222222222",
    });

    expect(adapted.run?.status).toBe("running");
    expect(adapted.run?.model).toBe("mai-3-omni");
    expect(adapted.run?.reasoningLevel).toBe("xhigh");
    expect(adapted.run?.totalTokens).toBe(1550);
    expect(adapted.steps).toHaveLength(1);
    expect(adapted.tools).toHaveLength(1);
  });

  it("génère un message assistant virtuel Markdown + raisonnement sans dupliquer les messages persistés", () => {
    const stream = makeStream({ status: "completed" });
    const liveMsg = buildLiveRemoteAssistantMessage(stream, []);
    expect(liveMsg).not.toBeNull();
    expect(liveMsg?.parts).toHaveLength(2);
    expect(liveMsg?.parts[0]?.type).toBe("reasoning");
    expect(liveMsg?.parts[1]?.type).toBe("text");

    // Une fois persisté avec le même ID de tour, aucun doublon n'est rendu.
    const deduplicated = buildLiveRemoteAssistantMessage(stream, [
      {
        id: stream.currentTurnId!,
        parts: [{ text: stream.text, type: "text" }],
        role: "assistant",
      },
    ]);
    expect(deduplicated).toBeNull();
  });
});
