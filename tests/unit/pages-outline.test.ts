import { describe, expect, it } from "vitest";
import { pageMarkdownOutline } from "@/lib/pages/outline";
import { estPagePublique, jetonPagePublique } from "@/lib/pages/public-policy";

describe("sommaire de page", () => {
  it("liste les titres et ignore les blocs de code", () => {
    const outline = pageMarkdownOutline(
      [
        "# Introduction",
        "texte",
        "```md",
        "# Pas un titre",
        "```",
        "## Été & réseau",
        "### Détail",
        "#### Trop profond",
        "## Été & réseau",
      ].join("\n")
    );

    expect(outline).toEqual([
      { id: "introduction", level: 1, text: "Introduction" },
      { id: "ete-reseau", level: 2, text: "Été & réseau" },
      { id: "detail", level: 3, text: "Détail" },
      { id: "ete-reseau-2", level: 2, text: "Été & réseau" },
    ]);
  });

  it("nettoie le balisage inline d'un titre", () => {
    expect(
      pageMarkdownOutline("## **Gras** et [lien](https://example.com)")
    ).toEqual([{ id: "gras-et-lien", level: 2, text: "Gras et lien" }]);
  });
});

describe("politique du partage public", () => {
  it("accepte uniquement le chemin exact d'un jeton", () => {
    const jeton = "a".repeat(32);
    expect(estPagePublique(`/p/${jeton}`)).toBe(true);
    expect(estPagePublique(`/p/${jeton}/`)).toBe(true);
    expect(estPagePublique(`/p/${jeton}/autre`)).toBe(false);
    expect(estPagePublique(`/p/${"a".repeat(12)}`)).toBe(false);
    expect(estPagePublique(`/p/${jeton}%2F..`)).toBe(false);
    expect(jetonPagePublique(`/p/${jeton}`)).toBe(jeton);
  });

  it("respecte un basePath", () => {
    const jeton = "b".repeat(32);
    expect(estPagePublique(`/mai/p/${jeton}`, "/mai")).toBe(true);
    expect(estPagePublique(`/autre/p/${jeton}`, "/mai")).toBe(false);
  });
});
