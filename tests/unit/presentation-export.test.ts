import { describe, expect, it } from "vitest";
import { markdownToPresentationPdf } from "@/lib/export/presentation-pdf";
import {
  MAX_PRESENTATION_SLIDES,
  segmentMarkdownToSlides,
} from "@/lib/export/presentation-slides";

describe("Lot G — Export Page en présentation (segmentation & PDF 16:9)", () => {
  it("produit 1 diapositive propre pour une Page vide ou sans titre", () => {
    const emptySlides = segmentMarkdownToSlides("", "Ma note");
    expect(emptySlides).toHaveLength(1);
    expect(emptySlides[0]?.title).toBe("Ma note");

    const noHeading = segmentMarkdownToSlides(
      "Paragraphe libre\n\n- point A\n- point B",
      "Sans titre"
    );
    expect(noHeading).toHaveLength(1);
    expect(noHeading[0]?.blocks.some((b) => b.kind === "list")).toBe(true);
  });

  it("segmente par titre sans jamais couper les blocs de code ni les listes, et respecte le plafond", () => {
    const md = [
      "# Titre principal",
      "Introduction rapide.",
      "## Architecture",
      "- Élément 1",
      "- Élément 2",
      "```ts",
      "# Ceci est un commentaire dans du code, pas un titre",
      "export const x = 1;",
      "```",
      "## Conclusion",
      "Merci.",
    ].join("\n");

    const slides = segmentMarkdownToSlides(md, "Doc");
    expect(slides).toHaveLength(3);
    expect(slides[1]?.title).toBe("Architecture");
    expect(slides[1]?.blocks).toHaveLength(2);
    expect(slides[1]?.blocks[0]?.kind).toBe("list");
    expect(slides[1]?.blocks[1]?.kind).toBe("code");

    const huge = Array.from(
      { length: 80 },
      (_, i) => `## Slide ${i + 1}\nTexte`
    ).join("\n\n");
    expect(segmentMarkdownToSlides(huge)).toHaveLength(MAX_PRESENTATION_SLIDES);
  });

  it("génère un buffer PDF valide (%PDF-) via pdfkit", async () => {
    const bytes = await markdownToPresentationPdf(
      "# Feuille de route\n\n## Étape 1\n- Conception\n- Tests",
      "Feuille de route"
    );
    expect(bytes.length).toBeGreaterThan(500);
    const header = String.fromCharCode(...bytes.slice(0, 5));
    expect(header).toBe("%PDF-");
  });
});
