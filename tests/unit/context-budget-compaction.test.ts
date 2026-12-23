import { describe, expect, it } from "vitest";
import {
  clampAutoCompactThresholdPct,
  computeAutoCompactThresholdTokens,
  computeContextBreakdown,
  DEFAULT_CONTEXT_WINDOW,
  estimateDeepResearchSnapshotTokens,
  extractContextTextFromParts,
  formatTokenCountFr,
  hasNonEmptyTextPart,
  resolveModelContextWindow,
} from "@/lib/chat/context-budget";

describe("context-budget — calcul et synchronisation modèle", () => {
  it("synchronise dynamiquement la fenêtre de contexte (1 M, 256 k, repli)", () => {
    const models = [
      { id: "model-1m", maxContext: 1_048_576 },
      { id: "model-256k", maxContext: 262_144 },
    ];
    expect(resolveModelContextWindow({ modelId: "model-1m", models })).toEqual({
      contextWindow: 1_048_576,
      estimated: false,
    });
    expect(
      resolveModelContextWindow({ modelId: "model-256k", models })
    ).toEqual({ contextWindow: 262_144, estimated: false });
    expect(resolveModelContextWindow({ modelId: "unknown", models })).toEqual({
      contextWindow: DEFAULT_CONTEXT_WINDOW,
      estimated: true,
    });
  });

  it("calcule les 6 segments, le pourcentage et le seuil d'auto-compaction", () => {
    const breakdown = computeContextBreakdown({
      autoCompactEnabled: true,
      autoCompactThresholdPct: 80,
      contextWindow: 1_048_576,
      conversationTokens: 93,
      mcpTokens: 164,
      rulesTokens: 110,
      skillsTokens: 626,
      systemTokens: 2500,
      toolsTokens: 1500,
    });
    expect(breakdown.segments).toHaveLength(6);
    expect(breakdown.usedTokens).toBe(4993);
    expect(breakdown.autoCompactThresholdTokens).toBe(800_000);
    expect(breakdown.shouldAutoCompact).toBe(false);
    expect(formatTokenCountFr(breakdown.contextWindow)).toBe("1 M");
    expect(formatTokenCountFr(breakdown.autoCompactThresholdTokens)).toBe(
      "800 k"
    );
    expect(formatTokenCountFr(4900)).toBe("4,9 k");
  });

  it("déclenche shouldAutoCompact au-delà du seuil borné 50–95 %", () => {
    expect(clampAutoCompactThresholdPct(20)).toBe(50);
    expect(clampAutoCompactThresholdPct(99)).toBe(95);
    expect(computeAutoCompactThresholdTokens(262_144, 80)).toBe(209_715);

    const over = computeContextBreakdown({
      autoCompactEnabled: true,
      autoCompactThresholdPct: 80,
      contextWindow: 100_000,
      conversationTokens: 85_000,
    });
    expect(over.shouldAutoCompact).toBe(true);
  });

  it("prend en compte la recherche approfondie dans l'extraction et le calcul sans double comptage", () => {
    const cardOnlyParts = [
      {
        data: {
          depth: "standard",
          jobId: "job-1",
          query: "Impact de l'IA sur l'énergie en France",
          status: "researching",
        },
        type: "data-deep-research",
      },
    ];
    expect(hasNonEmptyTextPart(cardOnlyParts)).toBe(false);
    expect(extractContextTextFromParts(cardOnlyParts)).toContain(
      "Impact de l'IA sur l'énergie en France"
    );

    const runningTokens = estimateDeepResearchSnapshotTokens({
      angles: [
        {
          queries: ["ia consommation electrique france"],
          question: "Quelle est la consommation actuelle ?",
          title: "Consommation énergétique",
        },
      ],
      hasReportInMessage: false,
      sources: [
        {
          contentExcerpt: "A".repeat(800),
          snippet: "court",
          title: "Rapport RTE",
        },
      ],
    });
    expect(runningTokens).toBeGreaterThan(200);

    const docFallbackTokens = estimateDeepResearchSnapshotTokens({
      documentContent: "B".repeat(1200),
      hasReportInMessage: false,
    });
    expect(docFallbackTokens).toBe(300);

    const syncedParts = [
      ...cardOnlyParts,
      { text: "# Rapport final complet", type: "text" },
    ];
    expect(hasNonEmptyTextPart(syncedParts)).toBe(true);
    expect(
      estimateDeepResearchSnapshotTokens({
        documentContent: "B".repeat(1200),
        hasReportInMessage: true,
      })
    ).toBe(0);
    expect(
      estimateDeepResearchSnapshotTokens({
        hasReportInMessage: false,
        includeQueryFallback: true,
        query: "Sujet de recherche approfondie",
      })
    ).toBeGreaterThan(0);
  });
});
