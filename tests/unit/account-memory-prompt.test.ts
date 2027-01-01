import { describe, expect, it } from "vitest";
import { buildPromptAddendum } from "@/lib/chat/prompt";
import { buildChatSystemPrompt } from "@/lib/prompts/chat";
import { QUIZZY_REPOS, sourcesQuizzy } from "@/lib/quizzly/quizzy-media";
import {
  blocsCompteSynthese,
  promptSyntheseAvecCompte,
  SEARCH_FACT_GUARD,
} from "@/lib/search/summary-personal";

describe("May (Quizzly)", () => {
  it("ne demande le GIF que lorsqu'il est animé", () => {
    expect(sourcesQuizzy("think", true)).toEqual([
      "/quizzly/may-think-2.0.gif",
      QUIZZY_REPOS,
    ]);
    expect(sourcesQuizzy("meh", true)).toEqual([
      "/quizzly/may-meh-2.0.gif",
      QUIZZY_REPOS,
    ]);
    expect(sourcesQuizzy("zero", true)).toEqual([
      "/quizzly/may-zero-2.0.gif",
      QUIZZY_REPOS,
    ]);
    expect(sourcesQuizzy("think", false)).toEqual([QUIZZY_REPOS]);
    expect(sourcesQuizzy("idle", true)).toEqual([QUIZZY_REPOS]);
    expect(sourcesQuizzy("inconnu", true)).toEqual([QUIZZY_REPOS]);
  });
});

describe("mémoire partagée", () => {
  it("garde les faits de la synthèse au-dessus de la personnalisation", () => {
    const personal = blocsCompteSynthese({
      instructions: "Vouvoie.",
      instructionsEnabled: true,
      memory: "MÉMOIRE — 1. Prague",
    });
    const prompt = promptSyntheseAvecCompte("Socle.", personal);
    expect(prompt.split("Prague").length - 1).toBe(1);
    expect(prompt.indexOf(SEARCH_FACT_GUARD)).toBeLessThan(
      prompt.indexOf("Prague")
    );
    expect(promptSyntheseAvecCompte("Socle.", null)).toContain(
      SEARCH_FACT_GUARD
    );
    expect(
      blocsCompteSynthese({
        instructions: "secret",
        instructionsEnabled: false,
        memory: null,
      })
    ).toBeNull();
  });

  it("n'écrit la mémoire du chat que dans la section de capacité", async () => {
    const addendum = await buildPromptAddendum({
      agentInstructions: null,
      agentSkillInstructions: [],
      chatCustomInstructions: null,
      enabledTools: [],
      isFreeUser: true,
      isGhostMode: false,
      pendingPrompt: null,
      projectCustomInstructions: null,
      projectFilesPromptBlock: null,
      projectPagesPromptBlock: null,
      skillInstructions: null,
      skillTools: [],
      userCustomEnabled: true,
      userCustomInstructions: "Vouvoie.",
    } as never);
    expect(addendum.effectiveAddendum).toContain("Vouvoie");
    expect(addendum.effectiveAddendum).not.toContain("MÉMOIRE");

    const prompt = buildChatSystemPrompt({
      addendum: addendum.effectiveAddendum,
      artifactsAvailable: false,
      capabilities: {
        attachments: 0,
        memory: { block: "MÉMOIRE — 1. Prague", writable: false },
        plan: null,
        reasoning: false,
        tools: [],
        toolsSupported: false,
      },
      requestHints: null,
    });
    expect(prompt.split("Prague").length - 1).toBe(1);
  });
});
