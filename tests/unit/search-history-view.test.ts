import { describe, expect, it } from "vitest";
import {
  filterAndSortSearchHistory,
  groupSearchHistory,
  type SearchHistoryViewItem,
} from "@/lib/search/history-view";

const NOW = new Date(2026, 11, 6, 12, 0, 0);

function at(daysAgo: number, hour = 10): string {
  const date = new Date(NOW);
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}

function item(
  overrides: Partial<SearchHistoryViewItem> & Pick<SearchHistoryViewItem, "id">
): SearchHistoryViewItem {
  return {
    createdAt: at(0),
    hasSummary: false,
    pinned: false,
    query: overrides.id,
    resultsCount: 1,
    title: null,
    ...overrides,
  };
}

const items: SearchHistoryViewItem[] = [
  item({
    createdAt: at(0, 8),
    hasSummary: true,
    id: "today-climat",
    query: "climat alpin",
    title: "Climat alpin",
  }),
  item({
    createdAt: at(1, 9),
    hasSummary: false,
    id: "yesterday-neige",
    query: "neige",
    title: null,
  }),
  item({
    createdAt: at(3, 10),
    hasSummary: true,
    id: "week-ocean",
    query: "océan",
    title: "Océan",
  }),
  item({
    createdAt: at(10, 11),
    hasSummary: false,
    id: "month-foret",
    query: "forêt",
    title: "Forêt",
  }),
  item({
    createdAt: at(40, 12),
    hasSummary: false,
    id: "older-lac",
    query: "lac",
    title: "Lac",
  }),
  item({
    createdAt: at(2, 13),
    hasSummary: false,
    id: "pinned-ville",
    pinned: true,
    query: "ville",
    title: "Ville",
  }),
];

describe("historique Search — filtres et tri", () => {
  it("filtre les épinglées et les recherches avec synthèse", () => {
    const pinned = filterAndSortSearchHistory(items, {
      filter: "pinned",
      search: "",
      sort: "recent",
    });
    expect(pinned.map((entry) => entry.id)).toEqual(["pinned-ville"]);

    const summaries = filterAndSortSearchHistory(items, {
      filter: "summary",
      search: "",
      sort: "recent",
    });
    expect(summaries.map((entry) => entry.id)).toEqual([
      "today-climat",
      "week-ocean",
    ]);
  });

  it("cherche dans le titre et la requête, sans tenir compte de la casse", () => {
    const result = filterAndSortSearchHistory(items, {
      filter: "all",
      search: "CLIMAT",
      sort: "recent",
    });
    expect(result.map((entry) => entry.id)).toEqual(["today-climat"]);

    const queryOnly = filterAndSortSearchHistory(items, {
      filter: "all",
      search: "lac",
      sort: "recent",
    });
    expect(queryOnly.map((entry) => entry.id)).toEqual(["older-lac"]);
  });

  it("trie par date ou par titre, épinglées d'abord", () => {
    const oldest = filterAndSortSearchHistory(items, {
      filter: "all",
      search: "",
      sort: "oldest",
    });
    expect(oldest[0]?.id).toBe("pinned-ville");
    expect(oldest[1]?.id).toBe("older-lac");
    expect(oldest.at(-1)?.id).toBe("today-climat");

    const byTitle = filterAndSortSearchHistory(items, {
      filter: "all",
      search: "",
      sort: "title",
    });
    expect(byTitle[0]?.id).toBe("pinned-ville");
    expect(byTitle.slice(1).map((entry) => entry.id)).toEqual([
      "today-climat",
      "month-foret",
      "older-lac",
      "yesterday-neige",
      "week-ocean",
    ]);
  });
});

describe("historique Search — groupes", () => {
  it("groupe par date et place les épinglées en premier", () => {
    const sections = groupSearchHistory(
      filterAndSortSearchHistory(items, {
        filter: "all",
        search: "",
        sort: "recent",
      }),
      NOW
    );

    expect(sections.map((section) => section.label)).toEqual([
      "Épinglées",
      "Aujourd'hui",
      "Hier",
      "7 derniers jours",
      "30 derniers jours",
      "Plus ancien",
    ]);
    expect(sections[0]?.items.map((entry) => entry.id)).toEqual([
      "pinned-ville",
    ]);
    expect(sections[1]?.items.map((entry) => entry.id)).toEqual([
      "today-climat",
    ]);
    expect(sections[2]?.items.map((entry) => entry.id)).toEqual([
      "yesterday-neige",
    ]);
  });

  it("n'affiche pas de section vide", () => {
    const sections = groupSearchHistory(
      [item({ createdAt: at(0), id: "seule" })],
      NOW
    );
    expect(sections).toHaveLength(1);
    expect(sections[0]?.key).toBe("today");
  });
});
