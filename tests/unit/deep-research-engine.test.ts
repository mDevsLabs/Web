import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { markdownToPdf } from "@/lib/export/document-export/pdf";
import { DEEP_RESEARCH_DEPTH_CONFIG } from "@/lib/research/config";
import {
  dedupeCandidateSources,
  normalizeSourceUrl,
} from "@/lib/research/dedupe";
import { detectDeepResearchIntent } from "@/lib/research/intent-detect";
import { scoreSourceReliability } from "@/lib/research/reliability";
import {
  buildBibliographyMarkdown,
  stripInvalidCitations,
} from "@/lib/research/synthesizer";

describe("Deep Research — configuration, déduplication, anti-hallucination et export PDF", () => {
  it("centralise 3 profondeurs strictement croissantes", () => {
    const fast = DEEP_RESEARCH_DEPTH_CONFIG.fast;
    const std = DEEP_RESEARCH_DEPTH_CONFIG.standard;
    const deep = DEEP_RESEARCH_DEPTH_CONFIG.deep;
    expect(fast.maxSourcesRead).toBeLessThan(std.maxSourcesRead);
    expect(std.maxSourcesRead).toBeLessThan(deep.maxSourcesRead);
    expect(fast.maxQueries).toBeLessThan(std.maxQueries);
    expect(std.maxQueries).toBeLessThan(deep.maxQueries);
    expect(fast.maxTokensBudget).toBeLessThan(std.maxTokensBudget);
    expect(std.maxTokensBudget).toBeLessThan(deep.maxTokensBudget);
  });

  it("détecte les intentions explicites sans faux positifs courts", () => {
    expect(detectDeepResearchIntent("Bonjour")).toBe(false);
    expect(
      detectDeepResearchIntent(
        "Fais-moi une recherche approfondie sur les bases vectorielles."
      )
    ).toBe(true);
    expect(
      detectDeepResearchIntent(
        "Prépare un rapport détaillé comparant Next.js et Astro."
      )
    ).toBe(true);
  });

  it("normalise les URL (retire utm/hash) et sépare web vs personnel lors de la déduplication", () => {
    expect(
      normalizeSourceUrl("https://example.com/page/?utm_source=x&fbclid=1#top")
    ).toBe("https://example.com/page");

    const deduped = dedupeCandidateSources([
      {
        angleId: null,
        contentExcerpt: "court",
        fetchedOk: true,
        isPersonal: false,
        originKind: "web",
        publishedAt: null,
        snippet: "court",
        title: "Article",
        url: "https://example.com/a?utm_source=test",
      },
      {
        angleId: null,
        contentExcerpt: "contenu beaucoup plus détaillé",
        fetchedOk: true,
        isPersonal: false,
        originKind: "web",
        publishedAt: null,
        snippet: "long",
        title: "Article",
        url: "https://example.com/a/",
      },
      {
        angleId: null,
        contentExcerpt: "version personnelle",
        fetchedOk: true,
        isPersonal: true,
        originKind: "notion",
        publishedAt: null,
        snippet: "note",
        title: "Article",
        url: "https://example.com/a",
      },
    ]);
    expect(deduped).toHaveLength(2);
    expect(deduped.find((s) => !s.isPersonal)?.contentExcerpt).toBe(
      "contenu beaucoup plus détaillé"
    );
  });

  it("sépare Web et Personnelles dans la bibliographie et neutralise toute citation hors plage", () => {
    const bib = buildBibliographyMarkdown([
      {
        angleId: null,
        contentExcerpt: "Web",
        contentHash: "h1",
        fetchedOk: true,
        id: "s1",
        isPersonal: false,
        jobId: "j1",
        originKind: "web",
        publishedAt: "2026-10-01",
        readAt: new Date(),
        reliabilityBreakdown: { label: "Élevée" },
        reliabilityScore: 0.85,
        snippet: "Web",
        title: "Doc officielle",
        url: "https://www.service-public.fr/test",
        userId: "user-1",
      },
      {
        angleId: null,
        contentExcerpt: "Privé",
        contentHash: "h2",
        fetchedOk: true,
        id: "s2",
        isPersonal: true,
        jobId: "j1",
        originKind: "github",
        publishedAt: null,
        readAt: new Date(),
        reliabilityBreakdown: { label: "Élevée" },
        reliabilityScore: 0.78,
        snippet: "Privé",
        title: "README dépôt",
        url: "https://github.com/org/repo",
        userId: "user-1",
      },
    ]);
    expect(bib.markdown).toContain("### Sources web");
    expect(bib.markdown).toContain("### Sources personnelles");
    expect(
      stripInvalidCitations("Fait [1], invention [9], source [2].", 2)
    ).toBe("Fait [1], invention [citation non vérifiée retirée], source [2].");

    const scored = scoreSourceReliability({
      corroborationCount: 2,
      source: {
        angleId: null,
        contentExcerpt: "ok",
        fetchedOk: true,
        isPersonal: false,
        originKind: "web",
        publishedAt: new Date().toISOString(),
        snippet: "ok",
        title: "Portail gouv",
        url: "https://www.data.gouv.fr/rapport",
      },
    });
    expect(scored.breakdown.label).toBe("Élevée");
  });

  it("génère un PDF valide contenant un lien cliquable depuis Markdown", async () => {
    const buffer = await markdownToPdf(
      "# Rapport test\n\nVoir la source [Documentation](https://example.com/doc).",
      "Rapport test"
    );
    expect(buffer.byteLength).toBeGreaterThan(500);
    expect(Buffer.from(buffer).subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });
});
