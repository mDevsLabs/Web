import { readFileSync } from "node:fs";
import { join } from "node:path";
import type OpenAI from "openai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  INSTABOX_FOURNISSEUR,
  isInstaboxFamilyModelId,
  isInstaboxFreeModelId,
  isInstaboxModelAccessAllowed,
  isInstaboxPaidOnlyModelId,
  toCanonicalInstaboxModelId,
} from "@/lib/ai/instabox-access";
import {
  createInstaboxLanguageModel,
  createInstaboxOpenAIClient,
  getInstaboxBaseUrl,
} from "@/lib/ai/instabox-client";
import {
  resetInstaboxCatalogCache,
  resolveLiveInstaboxChatModels,
  resolveRegisteredInstaboxModelId,
} from "@/lib/ai/instabox-models";
import { resolveMaiIdentityPrompt } from "@/lib/ai/mai-identity";
import {
  groupModelsByProvider,
  isRecommendedModel,
  isRecommendedModelId,
  sortModelsForDisplay,
} from "@/lib/ai/model-selector/order";
import { MAI_PROVIDER_KEY } from "@/lib/ai/model-selector/provider";
import { FALLBACK_MODELS } from "@/lib/ai/models";
import { ModelAccessError, requireChatModel } from "@/lib/ai/openrouter-models";
import {
  filterModelsForTier,
  isModelAllowedForTier,
} from "@/lib/ai/registry/tiers";

const REPO_ROOT = process.cwd();

function makeSseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe("Intégration API Instabox (mAI-1 / mAI-1.2 / mAI-1.5 & découverte dynamique)", () => {
  beforeEach(() => {
    resetInstaboxCatalogCache();
  });

  it("identifie les modèles Instabox gratuits (-Light) et payants (mAI-1, Apex, Opal, dynamiques)", () => {
    expect(isInstaboxFamilyModelId("mAI-1-Light")).toBe(true);
    expect(isInstaboxFamilyModelId("mAI-1.2-Apex")).toBe(true);
    expect(isInstaboxFamilyModelId("mAI-1.5-Opal")).toBe(true);
    expect(isInstaboxFamilyModelId("mai-2.5-opal")).toBe(false);

    expect(toCanonicalInstaboxModelId("mai-1.2-light")).toBe("mAI-1.2-Light");
    expect(toCanonicalInstaboxModelId("mAI-1.5-Apex")).toBe("mAI-1.5-Apex");
    expect(toCanonicalInstaboxModelId("custom-ollama-model")).toBe(
      "custom-ollama-model"
    );

    expect(isInstaboxFreeModelId("mAI-1-Light")).toBe(true);
    expect(isInstaboxFreeModelId("mAI-1.2-Light")).toBe(true);
    expect(isInstaboxFreeModelId("mAI-1.5-Light")).toBe(true);
    expect(isInstaboxFreeModelId("mAI-3-Light")).toBe(true);

    expect(isInstaboxFreeModelId("mAI-1")).toBe(false);
    expect(isInstaboxFreeModelId("mAI-1.2-Apex")).toBe(false);
    expect(isInstaboxFreeModelId("mAI-1.2-Opal")).toBe(false);
    expect(isInstaboxFreeModelId("mAI-1.5-Apex")).toBe(false);
    expect(isInstaboxFreeModelId("mAI-1.5-Opal")).toBe(false);
    expect(isInstaboxFreeModelId("qwen3-coder-30b")).toBe(false);

    expect(isInstaboxPaidOnlyModelId("mAI-1.5-Apex")).toBe(true);
    expect(isInstaboxPaidOnlyModelId("qwen3-coder", INSTABOX_FOURNISSEUR)).toBe(
      true
    );
    expect(
      isInstaboxPaidOnlyModelId("mAI-1.2-Light", INSTABOX_FOURNISSEUR)
    ).toBe(false);
  });

  it("applique le contrôle d'accès par forfait avec repli fail-safe sur free", () => {
    expect(
      isInstaboxModelAccessAllowed({
        fournisseur: INSTABOX_FOURNISSEUR,
        modelId: "mAI-1.2-Light",
        tier: "free",
      })
    ).toBe(true);

    for (const paidId of [
      "mAI-1",
      "mAI-1.2-Apex",
      "mAI-1.2-Opal",
      "mAI-1.5-Apex",
      "mAI-1.5-Opal",
      "dynamically-added-model",
    ]) {
      expect(
        isInstaboxModelAccessAllowed({
          fournisseur: INSTABOX_FOURNISSEUR,
          modelId: paidId,
          tier: "free",
        })
      ).toBe(false);
      expect(
        isInstaboxModelAccessAllowed({
          fournisseur: INSTABOX_FOURNISSEUR,
          modelId: paidId,
          tier: "forfait_inconnu",
        })
      ).toBe(false);
      expect(
        isInstaboxModelAccessAllowed({
          fournisseur: INSTABOX_FOURNISSEUR,
          modelId: paidId,
          tier: "plus",
        })
      ).toBe(true);
      expect(
        isInstaboxModelAccessAllowed({
          fournisseur: INSTABOX_FOURNISSEUR,
          modelId: paidId,
          tier: "pro",
        })
      ).toBe(true);
      expect(
        isInstaboxModelAccessAllowed({
          fournisseur: INSTABOX_FOURNISSEUR,
          modelId: paidId,
          tier: "max",
        })
      ).toBe(true);
    }

    // Surcharge explicite en base de données
    expect(
      isInstaboxModelAccessAllowed({
        fournisseur: INSTABOX_FOURNISSEUR,
        isFreeOverride: true,
        modelId: "dynamically-added-model",
        tier: "free",
      })
    ).toBe(true);
    expect(
      isInstaboxModelAccessAllowed({
        fournisseur: INSTABOX_FOURNISSEUR,
        isFreeOverride: false,
        modelId: "mAI-1.5-Light",
        tier: "free",
      })
    ).toBe(false);
  });

  it("filtre correctement le catalogue et les tiers dans registry/tiers et le sélecteur sans badge Recommandé", () => {
    expect(isModelAllowedForTier("mAI-1-Light", "free")).toBe(true);
    expect(isModelAllowedForTier("mAI-1.2-Light", "free")).toBe(true);
    expect(isModelAllowedForTier("mAI-1.5-Light", "free")).toBe(true);
    expect(isModelAllowedForTier("mAI-1", "free")).toBe(false);
    expect(isModelAllowedForTier("mAI-1.2-Apex", "free")).toBe(false);
    expect(isModelAllowedForTier("mAI-1.2-Opal", "free")).toBe(false);
    expect(isModelAllowedForTier("mAI-1.5-Apex", "free")).toBe(false);
    expect(isModelAllowedForTier("mAI-1.5-Opal", "free")).toBe(false);
    expect(isModelAllowedForTier("mAI-1.5-Apex", "plus")).toBe(true);

    // Tous les modèles Instabox fallback ont isFree cohérent et pas de badge Recommandé
    for (const id of ["mAI-1-Light", "mAI-1.2-Light", "mAI-1.5-Light"]) {
      const m = FALLBACK_MODELS.find((x) => x.id === id);
      expect(m).toBeDefined();
      expect(m?.isFree).toBe(true);
      expect(isRecommendedModelId(id)).toBe(false);
      expect(isRecommendedModel(m!)).toBe(false);
    }
    for (const id of [
      "mAI-1",
      "mAI-1.2-Apex",
      "mAI-1.2-Opal",
      "mAI-1.5-Apex",
      "mAI-1.5-Opal",
    ]) {
      const m = FALLBACK_MODELS.find((x) => x.id === id);
      expect(m).toBeDefined();
      expect(m?.isFree).toBe(false);
      expect(isRecommendedModelId(id)).toBe(false);
      expect(isRecommendedModel(m!)).toBe(false);
    }

    // Seuls les modèles mAI-3 sont marqués Recommandé
    expect(isRecommendedModelId("mai-3-opal")).toBe(true);
    expect(isRecommendedModelId("mai-2.5-opal")).toBe(false);

    const freeFiltered = filterModelsForTier(FALLBACK_MODELS, "free");
    expect(freeFiltered.some((m) => m.id === "mAI-1.5-Light")).toBe(true);
    expect(freeFiltered.some((m) => m.id === "mAI-1.5-Apex")).toBe(false);
    expect(freeFiltered.some((m) => m.id === "mAI-1")).toBe(false);

    const groups = groupModelsByProvider(sortModelsForDisplay(FALLBACK_MODELS));
    const maiGroup = groups.find((g) => g.providerKey === MAI_PROVIDER_KEY);
    expect(maiGroup).toBeDefined();
    expect(maiGroup?.models.some((m) => m.id === "mAI-1.5-Light")).toBe(true);
    expect(maiGroup?.models.some((m) => m.id === "mAI-1")).toBe(true);

    // L'identité mAI-2.5 ne s'injecte pas dans mAI-1.x
    expect(resolveMaiIdentityPrompt("mAI-1.5-Apex")).toBeNull();
  });

  it("configure le client OpenAI officiel avec https://mai.tunnel.to/v1 et Authorization Bearer", async () => {
    expect(getInstaboxBaseUrl()).toBe("https://mai.tunnel.to/v1");

    const captured: Array<{ url: string; auth: string | null; body: unknown }> =
      [];
    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const req = new Request(input, init);
      const rawBody = req.body ? await req.text() : null;
      captured.push({
        auth: req.headers.get("authorization"),
        body: rawBody ? JSON.parse(rawBody) : null,
        url: req.url,
      });
      return new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "stop",
              index: 0,
              message: {
                content:
                  "<think>Analyse interne.</think>Bonjour depuis Instabox !",
                role: "assistant",
              },
            },
          ],
          created: 1_788_000_000,
          id: "chatcmpl-test-1",
          model: "mAI-1.2-Light",
          object: "chat.completion",
          usage: {
            completion_tokens: 12,
            prompt_tokens: 8,
            total_tokens: 20,
          },
        }),
        { headers: { "Content-Type": "application/json" }, status: 200 }
      );
    });

    const openaiClient = createInstaboxOpenAIClient({
      apiKey: "secret-instabox-key",
      fetch: mockFetch,
    });
    const model = createInstaboxLanguageModel("mAI-1.2-Light", {
      client: openaiClient,
    });

    const result = await (
      model as unknown as {
        doGenerate: (opts: unknown) => Promise<{
          content: Array<{ type: string; text?: string }>;
          finishReason: { unified: string };
          usage: {
            inputTokens: { total: number };
            outputTokens: { total: number };
          };
        }>;
      }
    ).doGenerate({
      prompt: [
        { content: [{ text: "Bonjour mAI !", type: "text" }], role: "user" },
      ],
      temperature: 0.3,
    });

    expect(captured).toHaveLength(1);
    expect(captured[0].url).toBe("https://mai.tunnel.to/v1/chat/completions");
    expect(captured[0].auth).toBe("Bearer secret-instabox-key");
    expect((captured[0].body as Record<string, unknown>).model).toBe(
      "mAI-1.2-Light"
    );

    expect(result.finishReason.unified).toBe("stop");
    expect(result.content).toEqual([
      { text: "Analyse interne.", type: "reasoning" },
      { text: "Bonjour depuis Instabox !", type: "text" },
    ]);
    expect(result.usage.inputTokens.total).toBe(8);
    expect(result.usage.outputTokens.total).toBe(12);
  });

  it("retente sans paramètres optionnels si l'API renvoie HTTP 400 et gère le streaming SSE avec balises <think> fragmentées", async () => {
    let callCount = 0;
    const payloads: Record<string, unknown>[] = [];

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      callCount += 1;
      const req = new Request(input, init);
      const body = JSON.parse(await req.text()) as Record<string, unknown>;
      payloads.push(body);

      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            error: { message: "Unsupported parameter: stream_options" },
          }),
          { headers: { "Content-Type": "application/json" }, status: 400 }
        );
      }

      const sse = makeSseStream([
        'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"mAI-1.5-Light","choices":[{"index":0,"delta":{"role":"assistant","content":"<thi"},"finish_reason":null}]}\n\n',
        'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"mAI-1.5-Light","choices":[{"index":0,"delta":{"content":"nk>Réflexion</th"},"finish_reason":null}]}\n\n',
        'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"mAI-1.5-Light","choices":[{"index":0,"delta":{"content":"ink>Réponse finale"},"finish_reason":null}]}\n\n',
        'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"mAI-1.5-Light","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":7,"total_tokens":12}}\n\n',
        "data: [DONE]\n\n",
      ]);

      return new Response(sse, {
        headers: { "Content-Type": "text/event-stream" },
        status: 200,
      });
    });

    const openaiClient = createInstaboxOpenAIClient({
      apiKey: "secret-instabox-key",
      fetch: mockFetch,
      maxRetries: 0,
    });
    const model = createInstaboxLanguageModel("mAI-1.5-Light", {
      client: openaiClient,
    });

    const { stream } = await (
      model as unknown as {
        doStream: (opts: unknown) => Promise<{
          stream: ReadableStream<{ type: string; delta?: string }>;
        }>;
      }
    ).doStream({
      prompt: [
        { content: [{ text: "Test stream", type: "text" }], role: "user" },
      ],
      responseFormat: { type: "text" },
      seed: 42,
    });

    const events: Array<{ type: string; delta?: string }> = [];
    const reader = stream.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      events.push(value);
    }

    expect(callCount).toBe(2);
    expect(payloads[0].seed).toBe(42);
    expect(payloads[1].seed).toBeUndefined();
    expect(payloads[1].stream_options).toBeUndefined();

    const reasoningText = events
      .filter((e) => e.type === "reasoning-delta")
      .map((e) => e.delta)
      .join("");
    const textOutput = events
      .filter((e) => e.type === "text-delta")
      .map((e) => e.delta)
      .join("");

    expect(reasoningText).toBe("Réflexion");
    expect(textOutput).toBe("Réponse finale");
    expect(events.at(-1)?.type).toBe("finish");
  });

  it("propage le statut HTTP (401/500) lors d'une erreur API amont", async () => {
    const mockFetch: typeof fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ detail: "Invalid or missing API key." }),
          {
            headers: { "Content-Type": "application/json" },
            status: 401,
          }
        )
    );
    const client = createInstaboxOpenAIClient({
      apiKey: "bad-key",
      fetch: mockFetch,
      maxRetries: 0,
    });
    const model = createInstaboxLanguageModel("mAI-1-Light", { client });

    await expect(
      (
        model as unknown as {
          doGenerate: (opts: unknown) => Promise<unknown>;
        }
      ).doGenerate({
        prompt: [{ content: [{ text: "Ping", type: "text" }], role: "user" }],
      })
    ).rejects.toMatchObject({ status: 401 });
  });

  it("n'expose depuis GET /v1/models que les modèles actifs enregistrés en base (ignore les modèles Ollama non enregistrés)", async () => {
    const fakeClient = {
      models: {
        list: vi.fn(async () => ({
          data: [
            {
              created: 0,
              id: "mAI-1-Light",
              object: "model",
              owned_by: "mDevsLabs",
            },
            {
              created: 0,
              id: "mAI-1.5-Apex",
              object: "model",
              owned_by: "mDevsLabs",
            },
            {
              created: 1_790_000_000,
              id: "ollama-x-1",
              object: "model",
              owned_by: "mDevsLabs",
            },
            {
              created: 1_790_000_100,
              id: "ollama-x-2",
              object: "model",
              owned_by: "mDevsLabs",
            },
            {
              created: 1_790_000_200,
              id: "ollama-x-3",
              object: "model",
              owned_by: "mDevsLabs",
            },
          ],
        })),
      },
    } as unknown as OpenAI;

    const storedModel = (id: string, isActive = true) =>
      ({
        architecture: {
          input_modalities: ["text"],
          output_modalities: ["text"],
        },
        context_length: 128_000,
        created: 0,
        description: "",
        fournisseur: "mai-api",
        id,
        is_available: true,
        isActive,
        max_output_tokens: 16_384,
        name: id,
        overrides: {},
        pricing: {},
        provider: "mdevslabs",
        supported_parameters: [],
        type: "chat",
        upstream: {},
      }) as any;

    const byId = new Map([
      ["mAI-1-Light", storedModel("mAI-1-Light", true)],
      ["mAI-1.5-Apex", storedModel("mAI-1.5-Apex", false)],
    ]);

    const resolved = await resolveLiveInstaboxChatModels({
      byId,
      client: fakeClient,
    });

    expect(resolved).not.toBeNull();
    expect(resolved?.map((m) => m.id)).toEqual(["mAI-1-Light"]);
    expect(resolved?.[0]?.isFree).toBe(true);
    expect(resolved?.[0]?.fournisseur).toBe("mai-api");

    // Les modèles Ollama non enregistrés ne sont ni exposés ni enregistrés en mémoire
    expect(resolveRegisteredInstaboxModelId("ollama-x-1")).toBeNull();
    expect(resolveRegisteredInstaboxModelId("mai-1-light")).toBe("mAI-1-Light");

    // Sans table en base, aucun modèle live non vérifié n'est injecté
    const withoutDb = await resolveLiveInstaboxChatModels({
      client: fakeClient,
    });
    expect(withoutDb).toEqual([]);
  });

  it("synchronise les modèles Instabox dans updateModels sans exiger '/' dans l'identifiant", async () => {
    const modulePath = ["..", "..", "scripts", "updateModels"].join("/");
    const mod = (await import(modulePath)) as {
      fetchInstaboxSyncModels: (
        apiKey?: string,
        fetcher?: typeof fetch,
        signal?: AbortSignal,
        baseUrl?: string
      ) => Promise<Record<string, unknown>[]>;
    };

    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("https://mai.tunnel.to/v1/models");
      return new Response(
        JSON.stringify({
          data: [
            {
              created: 0,
              id: "mAI-1.2-Light",
              object: "model",
              owned_by: "mDevsLabs",
            },
            {
              created: 0,
              id: "new-ollama-70b",
              object: "model",
              owned_by: "mDevsLabs",
            },
          ],
          object: "list",
        }),
        { headers: { "Content-Type": "application/json" }, status: 200 }
      );
    });

    const items = await mod.fetchInstaboxSyncModels("valid-key", fetcher);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      fournisseur: "mai-api",
      id: "mAI-1.2-Light",
      provider: "mdevslabs",
      type: "chat",
    });
    expect(items[1]).toMatchObject({
      fournisseur: "mai-api",
      id: "new-ollama-70b",
      provider: "mdevslabs",
      type: "chat",
    });
  });

  it("autorise les modèles Light Instabox et bloque les modèles payants sur un compte Free dans requireChatModel", async () => {
    const mockSql = vi.fn(async () => [
      {
        architecture: {
          input_modalities: ["text"],
          output_modalities: ["text"],
        },
        context_length: 131_072,
        created: 0,
        description: "Light",
        fournisseur: "mai-api",
        id: "mAI-1-Light",
        is_available: true,
        isActive: true,
        max_output_tokens: 8192,
        model_number: 1,
        name: "mAI-1-Light",
        overrides: {},
        pricing: {},
        provider: "mdevslabs",
        supported_parameters: ["temperature"],
        type: "chat",
        upstream: {},
      },
      {
        architecture: {
          input_modalities: ["text"],
          output_modalities: ["text"],
        },
        context_length: 262_144,
        created: 0,
        description: "Apex",
        fournisseur: "mai-api",
        id: "mAI-1.5-Apex",
        is_available: true,
        isActive: true,
        max_output_tokens: 32_768,
        model_number: 2,
        name: "mAI-1.5-Apex",
        overrides: {},
        pricing: {},
        provider: "mdevslabs",
        supported_parameters: ["temperature"],
        type: "chat",
        upstream: {},
      },
    ]) as any;

    const freeResult = await requireChatModel(mockSql, "mAI-1-Light", false);
    expect(freeResult.id).toBe("mAI-1-Light");

    await expect(
      requireChatModel(mockSql, "mAI-1.5-Apex", false)
    ).rejects.toThrow(ModelAccessError);

    const paidResult = await requireChatModel(mockSql, "mAI-1.5-Apex", true);
    expect(paidResult.id).toBe("mAI-1.5-Apex");
  });

  it("contient la migration SQL 0094 et l'article de blog conforme aux consignes", () => {
    const sqlPath = join(
      REPO_ROOT,
      "lib/db/migrations/0094_mai_instabox_models.sql"
    );
    const sql = readFileSync(sqlPath, "utf8");
    expect(sql).toContain("'mai-api'");
    expect(sql).toContain("sync_openrouter_models");
    for (const modelId of [
      "mAI-1",
      "mAI-1-Light",
      "mAI-1.2-Apex",
      "mAI-1.2-Opal",
      "mAI-1.2-Light",
      "mAI-1.5-Apex",
      "mAI-1.5-Opal",
      "mAI-1.5-Light",
    ]) {
      expect(sql).toContain(`'${modelId}'`);
    }

    const journal = JSON.parse(
      readFileSync(
        join(REPO_ROOT, "lib/db/migrations/meta/_journal.json"),
        "utf8"
      )
    ) as { entries: Array<{ idx: number; when: number; tag: string }> };
    const entryIndex = journal.entries.findIndex(
      (entry) => entry.tag === "0094_mai_instabox_models"
    );
    expect(entryIndex).toBeGreaterThan(0);
    const entry = journal.entries[entryIndex];
    const prevEntry = journal.entries[entryIndex - 1];
    expect(entry?.when).toBeGreaterThan(prevEntry?.when ?? 0);

    const newsJson = JSON.parse(
      readFileSync(
        join(
          REPO_ROOT,
          "content/site-docs/news/integration-modeles-locaux-cloud/index.json"
        ),
        "utf8"
      )
    ) as { title: string; visibility: string };
    expect(newsJson.title).toBe("Intégration des modèles locaux dans le cloud");
    expect(newsJson.visibility).toBe("featured");

    const newsMd = readFileSync(
      join(
        REPO_ROOT,
        "content/site-docs/news/integration-modeles-locaux-cloud/index.md"
      ),
      "utf8"
    );
    for (const term of [
      "mAI-1-Light",
      "mAI-1.2-Light",
      "mAI-1.5-Light",
      "mAI-1",
      "mAI-1.2-Apex",
      "mAI-1.2-Opal",
      "mAI-1.5-Apex",
      "mAI-1.5-Opal",
      "Plus, Pro et Max",
    ]) {
      expect(newsMd).toContain(term);
    }
  });
});
