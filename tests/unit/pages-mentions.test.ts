import { describe, expect, it } from "vitest";
import {
  buildPagePromptWithMentions,
  extractPageMentionOptions,
  splitPagePromptMentions,
} from "@/lib/pages/mentions";

describe("pages mentions", () => {
  it("extrait la sélection, la page, les sections Markdown et les paragraphes", () => {
    const content = [
      "# Introduction",
      "Premier paragraphe d'introduction.",
      "",
      "## Architecture",
      "Détails techniques sur Next.js et Neon.",
      "",
      "## Conclusion",
      "Synthèse finale.",
    ].join("\n");

    const options = extractPageMentionOptions({
      pageContent: content,
      pageTitle: "Spec technique",
      selection: "Détails techniques",
    });

    expect(options[0]).toMatchObject({
      id: "selection",
      kind: "selection",
      tag: "@sélection",
    });
    expect(options[1]).toMatchObject({
      id: "page",
      kind: "page",
      label: "Page : Spec technique",
      tag: "@page",
    });

    const sections = options.filter((o) => o.kind === "section");
    expect(sections.map((s) => s.label)).toEqual([
      "Introduction",
      "Architecture",
      "Conclusion",
    ]);
    expect(sections[0]?.text).toContain("Détails techniques sur Next.js");
    expect(sections[1]?.text).not.toContain("Synthèse finale.");

    const paragraphs = options.filter((o) => o.kind === "paragraph");
    expect(paragraphs.length).toBeGreaterThanOrEqual(3);
  });

  it("assemble puis sépare les mentions pour l'affichage en badges", () => {
    const options = extractPageMentionOptions({
      pageContent: "# Plan\nContenu détaillé.",
      pageTitle: "Notes",
      selection: "Contenu détaillé.",
    });

    const prompt = buildPagePromptWithMentions("Reformule ceci", [
      options[0]!,
      options[2]!,
    ]);
    const parsed = splitPagePromptMentions(prompt);

    expect(parsed.text).toBe("Reformule ceci");
    expect(parsed.labels).toEqual(["Sélection actuelle", "Plan"]);
  });
});
