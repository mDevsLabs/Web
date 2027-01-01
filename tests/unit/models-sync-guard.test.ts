import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasTextOnlyOutput,
  isExcludedOpenRouterSyncModelId,
  isHiddenBackingModelId,
  isPublicChatModel,
  type SqlClient,
  type StoredModel,
} from "@/lib/ai/openrouter-models";

interface UpdateModelsModule {
  fetchCometImageModels: (
    apiKey?: string,
    fetcher?: typeof fetch
  ) => Promise<unknown[]>;
  normalizeOpenRouterModels: (
    data: unknown,
    options?: { allowSpeech?: boolean }
  ) => Array<{ id: string; type: string }>;
  updateModels: (
    sql?: SqlClient,
    options?: {
      cometApiKey?: string;
      fetcher?: typeof fetch;
    }
  ) => Promise<unknown>;
}

// Import dynamique par variable : `scripts/updateModels.ts` est exclu de
// `tsconfig.json`.
async function loadUpdateModels(): Promise<UpdateModelsModule> {
  const modulePath = ["..", "..", "scripts", "updateModels"].join("/");
  return (await import(modulePath)) as UpdateModelsModule;
}

describe("Garde-fous de synchronisation des modèles (updateModels)", () => {
  const originalCometKey = process.env.COMET_API_KEY;
  const originalOpenRouterKey = process.env.OPENROUTER_API_KEY;

  beforeEach(() => {
    delete process.env.COMET_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
  });

  afterEach(() => {
    if (originalCometKey === undefined) {
      delete process.env.COMET_API_KEY;
    } else {
      process.env.COMET_API_KEY = originalCometKey;
    }
    if (originalOpenRouterKey === undefined) {
      delete process.env.OPENROUTER_API_KEY;
    } else {
      process.env.OPENROUTER_API_KEY = originalOpenRouterKey;
    }
  });

  it("refuse de retomber sur FALLBACK_COMET_IMAGE_MODELS quand COMET_API_KEY est absente", async () => {
    const { fetchCometImageModels } = await loadUpdateModels();
    await expect(fetchCometImageModels()).rejects.toThrow(/COMET_API_KEY/i);
    await expect(fetchCometImageModels("   ")).rejects.toThrow(
      /COMET_API_KEY/i
    );
  });

  it("échoue explicitement si sync_openrouter_models renvoie upserted = 0 sans skip", async () => {
    const { updateModels } = await loadUpdateModels();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("openrouter.ai")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                architecture: {
                  input_modalities: ["text"],
                  modality: "text->text",
                  output_modalities: ["text"],
                },
                context_length: 128_000,
                created: 1_750_000_000,
                description: "Test",
                id: "baidu/ernie-5.5-flash-preview:free",
                name: "Baidu: ERNIE-5.5-Flash-Preview (free)",
                pricing: { completion: "0", prompt: "0" },
                supported_parameters: ["temperature"],
                top_provider: { max_completion_tokens: 8192 },
              },
            ],
          }),
          { headers: { "Content-Type": "application/json" }, status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            {
              created: 1_750_000_000,
              id: "black-forest-labs/flux-1.1-pro",
              owned_by: "replicate",
            },
          ],
        }),
        { headers: { "Content-Type": "application/json" }, status: 200 }
      );
    }) as unknown as typeof fetch;

    const sql = vi.fn(async (strings: TemplateStringsArray) => {
      const query = strings.join(" ");
      if (query.includes("SELECT * FROM sync_openrouter_models")) {
        return [{ retired: 0, skipped: false, upserted: 0 }];
      }
      return [];
    }) as unknown as SqlClient;

    await expect(
      updateModels(sql, {
        cometApiKey: "sk-comet-test",
        fetcher,
      })
    ).rejects.toThrow(/upserted = 0/i);
  });

  it("supprime la synchronisation automatique GitHub Actions au profit de scripts/admin.ts", () => {
    expect(
      existsSync(join(process.cwd(), ".github", "workflows", "models-sync.yml"))
    ).toBe(false);
  });

  it("expose scripts/updateModels.ts sans top-level await et via package.json", async () => {
    const pkg = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf8")
    ) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.["models:update"]).toBe(
      "pnpm exec tsx scripts/updateModels.ts"
    );

    const scriptMod = await loadUpdateModels();
    expect(typeof scriptMod.updateModels).toBe("function");
    expect(typeof scriptMod.fetchCometImageModels).toBe("function");
  });

  it("attribue le fournisseur black-forest-labs aux modèles d'images Flux même via canaux tiers", async () => {
    const { fetchCometImageModels } = await loadUpdateModels();
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: [
              { id: "flux-1.1-pro", owned_by: "custom" },
              { id: "black-forest-labs/flux-pro", owned_by: "replicate" },
              { id: "flux-dev" },
              { id: "dall-e-3", owned_by: "openai" },
            ],
          }),
          { headers: { "Content-Type": "application/json" }, status: 200 }
        )
    ) as unknown as typeof fetch;

    const models = (await fetchCometImageModels(
      "sk-comet-test",
      fetcher
    )) as Array<{ id: string; provider: string }>;

    expect(models.find((m) => m.id === "custom/flux-1.1-pro")?.provider).toBe(
      "black-forest-labs"
    );
    expect(
      models.find((m) => m.id === "black-forest-labs/flux-pro")?.provider
    ).toBe("black-forest-labs");
    expect(models.find((m) => m.id === "cometapi/flux-dev")?.provider).toBe(
      "black-forest-labs"
    );
    expect(models.find((m) => m.id === "openai/dall-e-3")?.provider).toBe(
      "openai"
    );
  });

  it("exclut les identifiants OpenRouter débutant par ~, contenant :latest ou débutant par openrouter/", () => {
    expect(isExcludedOpenRouterSyncModelId("~openai/gpt-5")).toBe(true);
    expect(isExcludedOpenRouterSyncModelId("openai/gpt-5:latest")).toBe(true);
    expect(isExcludedOpenRouterSyncModelId("meta-llama/llama-4:LATEST")).toBe(
      true
    );
    expect(isExcludedOpenRouterSyncModelId("openrouter/auto")).toBe(true);
    expect(isExcludedOpenRouterSyncModelId("OpenRouter/free")).toBe(true);
    expect(isExcludedOpenRouterSyncModelId("openai/gpt-5:batch")).toBe(true);
    expect(isExcludedOpenRouterSyncModelId("openai/gpt-5")).toBe(false);
    expect(isExcludedOpenRouterSyncModelId("anthropic/claude-sonnet-4")).toBe(
      false
    );
    expect(isHiddenBackingModelId("anthropic/claude-opus-5.6")).toBe(true);
    expect(isHiddenBackingModelId("anthropic/claude-sonnet-5.6")).toBe(true);
    expect(isHiddenBackingModelId("anthropic/claude-haiku-5.5")).toBe(true);
    expect(isExcludedOpenRouterSyncModelId("anthropic/claude-opus-5.6")).toBe(
      true
    );
    expect(isExcludedOpenRouterSyncModelId("anthropic/claude-sonnet-5.6")).toBe(
      true
    );
    expect(isExcludedOpenRouterSyncModelId("anthropic/claude-haiku-5.5")).toBe(
      true
    );
  });

  it("exclut strictement les modèles OpenRouter chat à sortie autre que texte (ex. Lyria 4 text+audio, text+image)", async () => {
    const { normalizeOpenRouterModels } = await loadUpdateModels();

    const lyria4 = {
      architecture: {
        input_modalities: ["text", "audio"],
        modality: "text+audio->text+audio",
        output_modalities: ["text", "audio"],
      },
      context_length: 1_000_000,
      created: 1_797_300_000,
      description: "Google music generation model",
      id: "google/lyria-4",
      name: "Google: Lyria 4",
      pricing: { completion: "0", prompt: "0" },
      supported_parameters: ["temperature"],
    };

    const textImageOut = {
      architecture: {
        input_modalities: ["text", "image"],
        modality: "text+image->text+image",
        output_modalities: ["text", "image"],
      },
      context_length: 128_000,
      created: 1_797_300_000,
      description: "Multimodal output model",
      id: "google/gemini-image-out",
      name: "Google: Gemini Image Out",
      pricing: {},
      supported_parameters: ["temperature"],
    };

    const textOnlyChat = {
      architecture: {
        input_modalities: ["text", "image", "audio"],
        modality: "text+image+audio->text",
        output_modalities: ["text"],
      },
      context_length: 256_000,
      created: 1_797_300_000,
      description: "Multimodal input, text-only output",
      id: "openai/gpt-5-text",
      name: "OpenAI: GPT-5 Text",
      pricing: {},
      supported_parameters: ["temperature"],
    };

    expect(hasTextOnlyOutput(lyria4)).toBe(false);
    expect(hasTextOnlyOutput(textImageOut)).toBe(false);
    expect(hasTextOnlyOutput(textOnlyChat)).toBe(true);

    const normalized = normalizeOpenRouterModels(
      [lyria4, textImageOut, textOnlyChat],
      { allowSpeech: false }
    );
    expect(normalized.map((m) => m.id)).toEqual(["openai/gpt-5-text"]);

    const storedLyria: StoredModel = {
      architecture: lyria4.architecture,
      context_length: 1_000_000,
      created: 1_797_300_000,
      description: "",
      fournisseur: "openrouter",
      id: "google/lyria-4",
      is_available: true,
      isActive: true,
      max_output_tokens: 4096,
      model_number: 1,
      name: "Lyria 4",
      overrides: {},
      pricing: {},
      provider: "google",
      supported_parameters: [],
      type: "chat",
      upstream: lyria4,
    };
    expect(isPublicChatModel(storedLyria)).toBe(false);
  });
});
