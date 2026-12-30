import { describe, expect, it } from "vitest";
import {
  buildProjectPagesPromptBlock,
  planProjectPagesInjection,
} from "@/lib/chat/project-pages-context";
import { buildPageSystemPrompt } from "@/lib/prompts/pages";

describe("Intégration des Pages dans les instructions de Projet", () => {
  it("retourne null quand le projet n'a aucune page", () => {
    expect(buildProjectPagesPromptBlock({ pages: [] })).toBeNull();
  });

  it("construit un manifeste et injecte le contenu des pages sous budget", () => {
    const block = buildProjectPagesPromptBlock({
      pages: [
        {
          content: "# Architecture\nUtiliser TypeScript strict.",
          id: "p1",
          title: "Spécification technique",
          wordCount: 5,
        },
        {
          content: "Charte éditoriale en français.",
          id: "p2",
          title: "Guide de style",
          wordCount: 4,
        },
      ],
    });

    expect(block).not.toBeNull();
    expect(block).toContain("Pages du projet (2)");
    expect(block).toContain("- Spécification technique (5 mots)");
    expect(block).toContain("### Spécification technique");
    expect(block).toContain("Utiliser TypeScript strict.");
    expect(block).toContain("### Guide de style");
  });

  it("exclut la page en cours d'édition dans l'assistant de page", () => {
    const block = buildProjectPagesPromptBlock({
      excludePageId: "p1",
      pages: [
        { content: "Page courante", id: "p1", title: "Courante" },
        { content: "Autre page du projet", id: "p2", title: "Référence" },
      ],
    });

    expect(block).not.toBeNull();
    expect(block).not.toContain("Page courante");
    expect(block).toContain("### Référence");
    expect(block).toContain("Autre page du projet");
  });

  it("tronque proprement et garde hors injection les pages dépassant le budget global", () => {
    const longContent = "A".repeat(2000);
    const plan = planProjectPagesInjection(
      [
        { content: longContent, id: "p1", title: "Page 1" },
        { content: longContent, id: "p2", title: "Page 2" },
        { content: longContent, id: "p3", title: "Page 3" },
      ],
      {
        budget: { maxCharsPerPage: 800, maxTotalChars: 1200 },
      }
    );

    expect(plan.includedIds).toEqual(["p1"]);
    expect(plan.manifestOnlyIds).toEqual(["p2", "p3"]);
    expect(plan.textBlocks[0]).toContain("[... page tronquée : Page 1]");

    const block = buildProjectPagesPromptBlock({
      budget: { maxCharsPerPage: 800, maxTotalChars: 1200 },
      pages: [
        { content: longContent, id: "p1", title: "Page 1" },
        { content: longContent, id: "p2", title: "Page 2" },
      ],
    });
    expect(block).toContain("budget de contexte projet atteint");
  });

  it("injecte les autres pages du projet dans buildPageSystemPrompt", () => {
    const prompt = buildPageSystemPrompt({
      accountEnabled: false,
      accountInstructions: null,
      intent: "propose",
      pagePrompt: null,
      projectInstructions: "Projet produit mAI",
      projectPagesBlock: "Pages du projet (1)\n- Roadmap",
      selection: null,
    });
    expect(prompt).toContain("CONTEXTE DU PROJET");
    expect(prompt).toContain("PAGES DU PROJET");
    expect(prompt).toContain("Roadmap");
  });
});
