import { describe, expect, it } from "vitest";
import {
  buildDeepResearchStreamSignature,
  buildResearchLiveActivity,
  formatResearchEventLabel,
} from "@/lib/research/live-activity";
import type { DeepResearchJobDTO } from "@/lib/research/types";

function makeJob(overrides?: Partial<DeepResearchJobDTO>): DeepResearchJobDTO {
  return {
    angles: [
      {
        error: null,
        id: "a1",
        position: 0,
        queries: ["q1"],
        question: "Q ?",
        round: 1,
        status: "running",
        summary: null,
        title: "Contexte",
      },
    ],
    budget: {},
    chatId: "chat-1",
    completedAt: null,
    consumed: {},
    createdAt: "2026-12-21T17:00:00.000Z",
    depth: "standard",
    documentId: null,
    error: null,
    id: "job-1",
    mode: "chat",
    planEvents: [],
    planVersion: 1,
    progress: { label: "Exploration : Contexte" },
    query: "IA en France",
    selectedSources: {
      connectorIds: [],
      files: true,
      library: true,
      projects: true,
      web: true,
    },
    sources: [],
    startedAt: "2026-12-21T17:00:00.000Z",
    status: "researching",
    updatedAt: "2026-12-21T17:00:05.000Z",
    ...overrides,
  };
}

describe("Deep Research — activité live, réflexion et signature SSE", () => {
  it("projette les réflexions, requêtes et statuts d'URL visitées dans le bon ordre", () => {
    const activity = buildResearchLiveActivity([
      {
        angleId: "a1",
        createdAt: "2026-12-21T17:00:01.000Z",
        detail: { phase: "Planification", text: "Je décompose le sujet." },
        eventType: "thinking",
        id: "e1",
      },
      {
        angleId: "a1",
        createdAt: "2026-12-21T17:00:02.000Z",
        detail: { query: "IA souveraine France 2026" },
        eventType: "query_started",
        id: "e2",
      },
      {
        angleId: "a1",
        createdAt: "2026-12-21T17:00:03.000Z",
        detail: {
          isPersonal: false,
          originKind: "web",
          title: "Rapport public",
          url: "https://example.fr/rapport",
        },
        eventType: "source_visiting",
        id: "e3",
      },
      {
        angleId: "a1",
        createdAt: "2026-12-21T17:00:04.000Z",
        detail: {
          isPersonal: false,
          originKind: "web",
          reliabilityScore: 0.9,
          title: "Rapport public",
          url: "https://example.fr/rapport",
        },
        eventType: "source_read",
        id: "e4",
      },
      {
        angleId: "a1",
        createdAt: "2026-12-21T17:00:05.000Z",
        detail: {
          error: "Lecture impossible",
          isPersonal: false,
          originKind: "web",
          title: "Page fermée",
          url: "https://blocked.example/x",
        },
        eventType: "source_failed",
        id: "e5",
      },
    ]);

    expect(activity.thoughts).toHaveLength(1);
    expect(activity.thoughts[0].phase).toBe("Planification");
    expect(activity.queries).toEqual(["IA souveraine France 2026"]);
    expect(activity.sourceVisits).toHaveLength(2);
    expect(activity.sourceVisits[0].url).toBe("https://blocked.example/x");
    expect(activity.sourceVisits[0].status).toBe("failed");
    expect(activity.sourceVisits[1].url).toBe("https://example.fr/rapport");
    expect(activity.sourceVisits[1].status).toBe("read");
    expect(activity.sourceVisits[1].reliabilityScore).toBe(0.9);
  });

  it("modifie la signature SSE quand le texte de réflexion ou un statut d'angle évolue", () => {
    const a = makeJob({
      planEvents: [
        {
          angleId: null,
          createdAt: "2026-12-21T17:00:01.000Z",
          detail: { phase: "Planification", text: "Début" },
          eventType: "thinking",
          id: "e1",
        },
      ],
    });
    const b = makeJob({
      planEvents: [
        {
          angleId: null,
          createdAt: "2026-12-21T17:00:01.000Z",
          detail: { phase: "Planification", text: "Début de la réflexion…" },
          eventType: "thinking",
          id: "e1",
        },
      ],
    });
    const c = makeJob({
      angles: [{ ...a.angles[0], status: "completed" }],
      planEvents: b.planEvents,
    });

    expect(buildDeepResearchStreamSignature(a)).not.toBe(
      buildDeepResearchStreamSignature(b)
    );
    expect(buildDeepResearchStreamSignature(b)).not.toBe(
      buildDeepResearchStreamSignature(c)
    );
    expect(
      formatResearchEventLabel({
        detail: { query: "test" },
        eventType: "query_started",
      })
    ).toContain("test");
  });
});
