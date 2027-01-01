import { describe, expect, it } from "vitest";
import { supportedReasoningLevels } from "@/lib/ai/model-selector/reasoning";
import type { ChatModel } from "@/lib/ai/models";
import { FALLBACK_MODELS } from "@/lib/ai/models/catalog";
import {
  preferFreeVariantsOnly,
  stripFreeSuffix,
} from "@/lib/ai/openrouter-models";
import {
  deriveModelCapabilities,
  getMemoizedCapabilities,
  resetCapabilitiesCache,
} from "@/lib/ai/registry/capabilities";

describe("Déduplication des variantes payantes quand une variante :free existe", () => {
  it("conserve uniquement la version :free lorsqu'une paire payant/:free existe", () => {
    const models = [
      { id: "nvidia/nemotron-3.5-lightning" },
      { id: "nvidia/nemotron-3.5-lightning:free" },
      { id: "anthropic/claude-sonnet-4" },
      { id: "google/gemma-4-31b-it" },
      { id: "google/gemma-4-31b-it:free" },
      { id: "openai/gpt-5" },
    ];

    const result = preferFreeVariantsOnly(models).map((m) => m.id);

    expect(result).toEqual([
      "nvidia/nemotron-3.5-lightning:free",
      "anthropic/claude-sonnet-4",
      "google/gemma-4-31b-it:free",
      "openai/gpt-5",
    ]);
  });

  it("gère la casse et laisse intacts les modèles sans variante :free", () => {
    expect(stripFreeSuffix("nvidia/nemotron-3.5-lightning:FREE")).toBe(
      "nvidia/nemotron-3.5-lightning"
    );
    const paidOnly = [
      { id: "openai/gpt-5" },
      { id: "anthropic/claude-opus-4" },
    ];
    expect(preferFreeVariantsOnly(paidOnly)).toEqual(paidOnly);
  });

  it("applique aussi la déduplication dans scripts/updateModels.ts (normalizeOpenRouterModels)", async () => {
    const modulePath = ["..", "..", "scripts", "updateModels"].join("/");
    const mod = (await import(modulePath)) as {
      normalizeOpenRouterModels: (data: unknown) => Array<{ id: string }>;
    };

    const raw = [
      {
        architecture: {
          input_modalities: ["text"],
          modality: "text->text",
          output_modalities: ["text"],
        },
        context_length: 1_000_000,
        created: 1_750_000_000,
        description: "Version payante",
        id: "nvidia/nemotron-3.5-lightning",
        name: "NVIDIA: Nemotron 3.5 Lightning",
        pricing: { completion: "0.001", prompt: "0.001" },
        supported_parameters: ["temperature", "reasoning_effort"],
      },
      {
        architecture: {
          input_modalities: ["text"],
          modality: "text->text",
          output_modalities: ["text"],
        },
        context_length: 1_000_000,
        created: 1_750_000_000,
        description: "Version gratuite",
        id: "nvidia/nemotron-3.5-lightning:free",
        name: "NVIDIA: Nemotron 3.5 Lightning (free)",
        pricing: { completion: "0", prompt: "0" },
        supported_parameters: ["temperature", "reasoning_effort"],
      },
    ];

    const normalized = mod.normalizeOpenRouterModels(raw);
    expect(normalized.map((m) => m.id)).toEqual([
      "nvidia/nemotron-3.5-lightning:free",
    ]);
  });
});

describe("Niveaux de réflexion visibles sur le site (alignement CLI / OpenRouter)", () => {
  it("expose les niveaux de réflexion de nvidia/nemotron-3.5-lightning:free même sans supported_efforts amont", () => {
    resetCapabilitiesCache();
    const bareNemotron = {
      description: "Nemotron 3.5 Lightning",
      id: "nvidia/nemotron-3.5-lightning:free",
      name: "Nemotron 3.5 Lightning",
      provider: "nvidia",
      reasoning: null,
      supported_parameters: ["temperature", "tools", "reasoning"],
    } as ChatModel;

    const caps = getMemoizedCapabilities(bareNemotron);
    expect(caps.reasoning).toBe(true);
    expect(caps.reasoningLevels).toEqual(["high", "medium", "low"]);
    expect(caps.reasoningDefault).toBe("medium");
    expect(supportedReasoningLevels(bareNemotron, caps)).toEqual([
      "high",
      "medium",
      "low",
    ]);
  });

  it("expose les niveaux quand OpenRouter déclare reasoning_effort sans supported_efforts", () => {
    const model = {
      description: "Modèle OpenRouter avec reasoning_effort",
      id: "vendor/fast-reasoner:free",
      name: "Fast Reasoner",
      provider: "vendor",
      reasoning: null,
      supported_parameters: ["temperature", "reasoning", "reasoning_effort"],
    } as ChatModel;

    const caps = deriveModelCapabilities(model);
    expect(caps.reasoning).toBe(true);
    expect(caps.reasoningLevels).toEqual(["high", "medium", "low"]);
    expect(supportedReasoningLevels(model, undefined)).toEqual([
      "high",
      "medium",
      "low",
    ]);
  });

  it("inclut les niveaux de réflexion dans FALLBACK_MODELS pour Nemotron 3.5 Lightning", () => {
    const entry = FALLBACK_MODELS.find(
      (m) => m.id === "nvidia/nemotron-3.5-lightning:free"
    );
    expect(entry).toBeDefined();
    expect(entry?.reasoning?.supported_efforts).toEqual([
      "high",
      "medium",
      "low",
    ]);
  });
});
