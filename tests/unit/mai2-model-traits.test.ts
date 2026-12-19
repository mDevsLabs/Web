import { describe, expect, it } from "vitest";
import { MAI_MODEL_TRAITS, resolveMaiModelTraits } from "@/lib/ai/mai-identity";
import type { ChatModel } from "@/lib/ai/models";
import {
  getMemoizedCapabilities,
  resetCapabilitiesCache,
} from "@/lib/ai/registry/capabilities";

describe("traits des alias mAI-2", () => {
  it("déclare les trois efforts du routeur, dans l'ordre du fournisseur", () => {
    expect(resolveMaiModelTraits("mai-2")?.reasoningEfforts).toEqual([
      "max",
      "high",
      "low",
    ]);
    expect(resolveMaiModelTraits("MAI-2")?.defaultReasoningEffort).toBe("high");
  });

  it("reconnaît aussi la forme préfixée mDevsLabs", () => {
    expect(resolveMaiModelTraits("mdevslabs/mai-2")).toBe(
      MAI_MODEL_TRAITS["mai-2"]
    );
  });

  it("déclare les niveaux de réflexion pour mAI-2-Mini", () => {
    const traits = resolveMaiModelTraits("mai-2-mini");
    expect(traits?.reasoningEfforts).toEqual(["max", "high", "low"]);
    expect(traits?.defaultReasoningEffort).toBe("high");
  });

  it("ignore tout autre modèle", () => {
    expect(resolveMaiModelTraits("google/gemini-2.5-flash")).toBeNull();
    expect(resolveMaiModelTraits(null)).toBeNull();
  });

  it("publie vision, fichiers et niveaux dans le registre", () => {
    resetCapabilitiesCache();
    const capabilities = getMemoizedCapabilities({
      architecture: { input_modalities: ["text", "image", "file"] },
      id: "mai-2",
      name: "mAI-2",
      provider: "mdevslabs",
      reasoning: {
        default_effort: "high",
        supported_efforts: ["max", "high", "low"],
      },
      supported_parameters: ["tools", "reasoning"],
    } as unknown as ChatModel);

    expect(capabilities.reasoning).toBe(true);
    expect(capabilities.reasoningLevels).toEqual(["max", "high", "low"]);
    expect(capabilities.vision).toBe(true);
    expect(capabilities.image).toBe(true);
    expect(capabilities.file).toBe(true);
  });
});
