import { describe, expect, it } from "vitest";
import type { RemoteLiveStreamState } from "@/hooks/use-remote-run-stream";
import {
  buildLiveRemoteAssistantMessage,
  remoteStreamToAgentState,
  shouldReopenRemoteStream,
} from "@/lib/agent/remote-stream-adapter";
import {
  deriveModelCapabilities,
  resolveReasoningEffort,
} from "@/lib/ai/registry/capabilities";
import {
  findInFileMatches,
  formatExplorerBytes,
  isLikelyBinaryContent,
  resolveFileLanguage,
  tryPrettyFormatJson,
} from "@/lib/code/file-explorer-utils";
import { validateExplorerRelativeFile } from "@/lib/code/path-policy-pure";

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
    hasCheckpoint: false,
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

  it("recadre la réflexion selon les capacités réelles (Lightning, Super VL, Particle-1)", () => {
    const lightningCaps = deriveModelCapabilities(
      "nvidia/nemotron-3.5-lightning:free"
    );
    // Lightning expose ["high", "medium", "low"] avec default_effort = "medium" :
    // "max" (non supporté) recadre vers "medium" (jamais "max"), tandis que "high" reste exact.
    expect(
      resolveReasoningEffort({
        capabilities: lightningCaps,
        preferred: "max",
      }).effort
    ).toBe("medium");
    expect(
      resolveReasoningEffort({
        capabilities: lightningCaps,
        preferred: "high",
      }).effort
    ).toBe("high");
    expect(
      resolveReasoningEffort({
        capabilities: {
          reasoning: true,
          reasoningDefault: null,
          reasoningLevels: ["high", "medium", "low"],
        },
        preferred: "max",
      }).effort
    ).toBe("high");

    const adaptedLightning = remoteStreamToAgentState(
      makeStream({
        activeModelId: "nvidia/nemotron-3.5-lightning:free",
        activeReasoningLevel: "max",
      }),
      {
        capabilities: lightningCaps,
        fallbackModelId: "nvidia/nemotron-3.5-lightning:free",
        fallbackReasoningLevel: "max",
        isPlanMode: false,
        runId: "run-lightning",
      }
    );
    expect(adaptedLightning.run?.reasoningMode).toBe("configurable");
    expect(adaptedLightning.run?.effectiveReasoningLevel).toBe("medium");

    const superVlCaps = deriveModelCapabilities(
      "nvidia/nemotron-3.5-super-vl:free"
    );
    expect(
      resolveReasoningEffort({
        capabilities: superVlCaps,
        preferred: "max",
      }).effort
    ).toBeNull();

    const adaptedSuperVl = remoteStreamToAgentState(
      makeStream({
        activeModelId: "nvidia/nemotron-3.5-super-vl:free",
        activeReasoningLevel: null,
      }),
      {
        capabilities: superVlCaps,
        fallbackModelId: "nvidia/nemotron-3.5-super-vl:free",
        fallbackReasoningLevel: null,
        isPlanMode: false,
        runId: "run-super-vl",
      }
    );
    expect(adaptedSuperVl.run?.reasoningMode).toBe("automatic");
    expect(adaptedSuperVl.run?.effectiveReasoningLevel).toBeUndefined();

    const nonReasoningCaps = {
      reasoning: false,
      reasoningDefault: null,
      reasoningLevels: [],
    };
    const adaptedParticle = remoteStreamToAgentState(
      makeStream({
        activeModelId: "particle-ai/particle-1:free",
        activeReasoningLevel: null,
      }),
      {
        capabilities: nonReasoningCaps,
        fallbackModelId: "particle-ai/particle-1:free",
        fallbackReasoningLevel: null,
        isPlanMode: false,
        runId: "run-particle",
      }
    );
    expect(adaptedParticle.run?.reasoningMode).toBe("unsupported");
    expect(adaptedParticle.run?.effectiveReasoningLevel).toBeUndefined();
  });

  it("autorise le routage sécurisé des fichiers .env tout en bloquant les dossiers cachés et traversées", () => {
    expect(validateExplorerRelativeFile(".env")).toEqual({
      allowed: true,
      envProtected: true,
    });
    expect(validateExplorerRelativeFile("apps/web/.env.local")).toEqual({
      allowed: true,
      envProtected: true,
    });
    expect(validateExplorerRelativeFile("README.md")).toEqual({
      allowed: true,
      envProtected: false,
    });
    expect(validateExplorerRelativeFile(".hidden/.env").allowed).toBe(false);
    expect(validateExplorerRelativeFile(".git/config").allowed).toBe(false);
    expect(validateExplorerRelativeFile("../secret.txt").allowed).toBe(false);
    expect(validateExplorerRelativeFile(".npmrc").allowed).toBe(false);
  });

  it("détecte langages, binaires, occurrences et formatage JSON pour l'explorateur distant", () => {
    expect(resolveFileLanguage("src/app.tsx")).toMatchObject({
      isJson: false,
      isMarkdown: false,
      label: "TSX",
      shikiLang: "tsx",
    });
    expect(resolveFileLanguage("README.md").isMarkdown).toBe(true);
    expect(resolveFileLanguage("Dockerfile").shikiLang).toBe("dockerfile");
    expect(resolveFileLanguage("LICENSE").shikiLang).toBeNull();

    expect(isLikelyBinaryContent("bonjour\nmonde")).toBe(false);
    expect(isLikelyBinaryContent("PNG\u0000binary")).toBe(true);

    expect(formatExplorerBytes(512)).toBe("512 o");
    expect(formatExplorerBytes(2048)).toBe("2,0 Ko");

    const matches = findInFileMatches(["Alpha beta", "BETA gamma"], "beta");
    expect(matches).toHaveLength(2);
    expect(matches[0]).toEqual({ end: 10, lineIndex: 0, start: 6 });

    expect(tryPrettyFormatJson('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(tryPrettyFormatJson("{invalide")).toBeNull();
  });
});
