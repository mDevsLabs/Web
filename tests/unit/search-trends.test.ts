import { describe, expect, it } from "vitest";
import {
  mergeTrendsWithRecent,
  pickTrendItems,
  pickTrends,
  selectInitialTrendItems,
  type TrendItem,
} from "@/lib/search/trends";

const CATALOG = [
  "Charles III",
  "Auxerre",
  "Formule 1",
  "Bardella",
  "Euromillions",
  "Nintendo Direct",
  "Kylian Mbappé",
  "Air France",
];

const STRUCTURED_ITEMS: TrendItem[] = [
  {
    badge: "À la une",
    category: "tech",
    description: "Desc tech",
    id: "t1",
    query: "Modèles IA",
    title: "Modèles IA",
  },
  {
    badge: "Tendance",
    category: "actualites",
    description: "Desc actu",
    id: "t2",
    query: "Budget 2027",
    title: "Budget 2027",
  },
  {
    category: "science",
    description: "Desc science",
    id: "t3",
    query: "Artemis",
    title: "Artemis",
  },
  {
    category: "productivite",
    description: "Desc prod",
    id: "t4",
    query: "Veille tech",
    title: "Veille tech",
  },
  {
    category: "tech",
    description: "Desc tech 2",
    id: "t5",
    query: "Next.js 16",
    title: "Next.js 16",
  },
];

describe("pickTrends", () => {
  it("rend quatre sujets distincts", () => {
    const drawn = pickTrends(CATALOG, [], 4, () => 0);
    expect(drawn).toHaveLength(4);
    expect(new Set(drawn).size).toBe(4);
    for (const item of drawn) {
      expect(CATALOG).toContain(item);
    }
  });

  it("écarte le lot affiché tant que le catalogue le permet", () => {
    const previous = CATALOG.slice(0, 4);
    const drawn = pickTrends(CATALOG, previous, 4, () => 0);
    expect(drawn).toHaveLength(4);
    for (const item of drawn) {
      expect(previous).not.toContain(item);
    }
  });

  it("repasse sur tout le catalogue quand il ne reste pas quatre autres sujets", () => {
    const previous = CATALOG.slice(0, 6);
    const drawn = pickTrends(CATALOG, previous, 4, () => 0);
    expect(drawn).toHaveLength(4);
  });

  it("rend le catalogue entier s'il est plus court que quatre", () => {
    expect(pickTrends(["Un", "Deux", " Un "], [], 4, () => 0)).toEqual([
      "Un",
      "Deux",
    ]);
  });
});

describe("tendances structurées et personnalisation", () => {
  it("selectInitialTrendItems est déterministe et panache les catégories", () => {
    const first = selectInitialTrendItems(STRUCTURED_ITEMS, "all", 4);
    const second = selectInitialTrendItems(STRUCTURED_ITEMS, "all", 4);
    expect(first).toEqual(second);
    expect(first.map((item) => item.category)).toEqual([
      "tech",
      "actualites",
      "science",
      "productivite",
    ]);
  });

  it("pickTrendItems filtre par catégorie sans inclure d'autres thèmes", () => {
    const drawn = pickTrendItems(STRUCTURED_ITEMS, [], "tech", 4, () => 0);
    expect(drawn).toHaveLength(2);
    expect(drawn.every((item) => item.category === "tech")).toBe(true);
  });

  it("mergeTrendsWithRecent priorise les recherches épinglées et déduplique", () => {
    const merged = mergeTrendsWithRecent(
      STRUCTURED_ITEMS,
      [
        { pinned: false, query: "modèles ia", title: "Doublon" },
        { pinned: false, query: "TypeScript strict", title: null },
        { pinned: true, query: "Neon Postgres CU", title: "Neon CU" },
      ],
      2
    );
    expect(merged[0]?.title).toBe("Neon CU");
    expect(merged[0]?.badge).toBe("Récent");
    expect(merged[1]?.query).toBe("TypeScript strict");
    expect(
      merged.filter((m) => m.query.toLowerCase() === "modèles ia")
    ).toHaveLength(1);
  });
});
