import { describe, expect, it } from "vitest";
import { MODEL_CAPABILITY_OVERRIDES } from "@/lib/ai/registry/capabilities";
import { MAY_FAST_MODEL_ID, MAY_INTERNAL_MODEL_ID } from "@/lib/may/contracts";
import {
  isSmallMayMessage,
  parseMayReactionModelOutput,
  selectMayTurnModel,
} from "@/lib/may/model-routing";

describe("May — Modèle léger pour réactions emoji et petits messages", () => {
  it("configure nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free et ses capacités", () => {
    expect(MAY_FAST_MODEL_ID).toBe(
      "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"
    );
    expect(MODEL_CAPABILITY_OVERRIDES[MAY_FAST_MODEL_ID]).toMatchObject({
      reasoning: true,
      toolChoice: true,
      tools: true,
      vision: true,
    });
  });

  it("route les petits messages conversationnels vers MAY_FAST_MODEL_ID", () => {
    expect(isSmallMayMessage({ text: "Salut May ! Ça va ?" })).toBe(true);
    expect(
      selectMayTurnModel({ text: "Merci beaucoup pour ton aide !" })
    ).toEqual({
      isSmallMessage: true,
      modelId: MAY_FAST_MODEL_ID,
    });
  });

  it("conserve MAY_INTERNAL_MODEL_ID pour les messages longs, pièces jointes ou tâches complexes", () => {
    expect(
      selectMayTurnModel({
        attachmentCount: 1,
        text: "Regarde cette image",
      })
    ).toEqual({
      isSmallMessage: false,
      modelId: MAY_INTERNAL_MODEL_ID,
    });

    expect(
      selectMayTurnModel({
        text: "Ouvre l'ordinateur de May et vérifie mon site web.",
      })
    ).toEqual({
      isSmallMessage: false,
      modelId: MAY_INTERNAL_MODEL_ID,
    });

    expect(
      selectMayTurnModel({
        text: "a ".repeat(40).trim(),
      })
    ).toEqual({
      isSmallMessage: false,
      modelId: MAY_INTERNAL_MODEL_ID,
    });
  });

  it("extrait uniquement un emoji Unicode valide depuis la réponse du modèle de réaction", () => {
    expect(parseMayReactionModelOutput('{"emoji":"🎉"}')).toBe("🎉");
    expect(parseMayReactionModelOutput('Voici :\n{"emoji":"💛"}')).toBe("💛");
    expect(parseMayReactionModelOutput('{"emoji":null}')).toBeNull();
    expect(parseMayReactionModelOutput("aucun")).toBeNull();
    expect(parseMayReactionModelOutput('{"emoji":"pas un emoji"}')).toBeNull();
    expect(parseMayReactionModelOutput("🔥")).toBe("🔥");
  });
});
