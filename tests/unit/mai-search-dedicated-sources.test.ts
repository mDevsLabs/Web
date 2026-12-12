import { afterEach, describe, expect, it, vi } from "vitest";
import { clearArxivSearchCache, searchArxiv } from "@/lib/search/arxiv";
import {
  dedicatedSearchFiltersSchema,
  sourcesForAllTab,
} from "@/lib/search/dedicated-sources";

afterEach(() => {
  vi.unstubAllGlobals();
  clearArxivSearchCache();
});

describe("Sources dédiées de mAI Search", () => {
  it("exclut GitHub et Sciences de Tout sans retirer Wikipédia", () => {
    expect(sourcesForAllTab(["web", "github", "wikipedia", "arxiv"])).toEqual([
      "web",
      "wikipedia",
    ]);
  });

  it.each(["repository", "issue", "pullRequest"])(
    "accepte la catégorie GitHub %s",
    (kind) => {
      expect(
        dedicatedSearchFiltersSchema.parse({
          filters: { kind },
          source: "github",
        })
      ).toEqual({ filters: { kind, sort: "relevance" }, source: "github" });
    }
  );

  it("refuse le filtre d'étoiles sur les issues", () => {
    expect(
      dedicatedSearchFiltersSchema.safeParse({
        filters: { kind: "issue", minStars: 5 },
        source: "github",
      }).success
    ).toBe(false);
  });

  it("applique une période arXiv à borne ouverte", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/"><opensearch:totalResults>0</opensearch:totalResults></feed>',
          { status: 200 }
        )
    );
    vi.stubGlobal("fetch", fetchMock);

    await searchArxiv("agents", { submitted: { from: "2024-01-01" } });

    const firstCall = fetchMock.mock.calls[0] as unknown as [URL];
    const url = new URL(String(firstCall[0]));
    expect(url.searchParams.get("search_query")).toContain(
      "submittedDate:[202401010000 TO 999912312359]"
    );
  });

  it("refuse une période de dépôt inversée", () => {
    expect(
      dedicatedSearchFiltersSchema.safeParse({
        filters: { submitted: { from: "2025-02-01", to: "2025-01-01" } },
        source: "arxiv",
      }).success
    ).toBe(false);
  });
});
