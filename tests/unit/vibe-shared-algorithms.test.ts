import { describe, expect, it } from "vitest";
import {
  dedupeById,
  filterHiddenPosts,
  isAuthorHidden,
} from "../../apps/vibe/src/algorithms/feedFilter";
import { formatCompactCount } from "../../apps/vibe/src/algorithms/format";

describe("Algorithmes Vibe partagés hôte/standalone (NET-20)", () => {
  it("formatCompactCount formate les compteurs en français", () => {
    expect(formatCompactCount(0)).toBe("0");
    expect(formatCompactCount(950)).toBe("950");
    expect(formatCompactCount(14_200)).toBe("14,2k");
    expect(formatCompactCount(2_400_000)).toBe("2,4M");
  });

  it("feedFilter masque les auteurs et déduplique par id", () => {
    expect(isAuthorHidden({ username: "@Alice" }, ["alice"])).toBe(true);
    expect(
      filterHiddenPosts(
        [
          { id: "1", username: "alice" },
          { id: "2", username: "bob" },
        ],
        ["@alice"]
      )
    ).toEqual([{ id: "2", username: "bob" }]);
    expect(dedupeById([{ id: "a" }, { id: "a" }, { id: "b" }])).toEqual([
      { id: "a" },
      { id: "b" },
    ]);
  });
});
