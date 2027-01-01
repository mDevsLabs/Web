import { readFileSync } from "node:fs";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkAgentModelAccess } from "@/lib/agent/gate";
import type { ChatModel } from "@/lib/ai/models";
import { filterChatModelsByAccess } from "@/lib/ai/models.server";
import { buildPublicModelsPayload } from "@/lib/ai/models-public";
import {
  buildDefaultPromoModelId,
  discoverOpenAiCompatibleModels,
  formatPromoRemainingFr,
  formatPromoRemainingShortFr,
  getPromoLifecycleStatus,
  isPromoWindowActive,
  minTierToModelTierAccess,
  PROMO_FOURNISSEUR,
  parsePromoDurationInput,
  promoEnvVarSchema,
  promoExtraHeadersSchema,
  promoModelIdSchema,
  promoSlugSchema,
  slugifyPromoName,
  testOpenAiCompatibleChatCompletion,
  validatePromoBaseUrl,
} from "@/lib/ai/promo-models-shared";
import { buildModelEntry, isModelAllowedForTier } from "@/lib/ai/registry";
import { promoApiProvider, promoModel } from "@/lib/db/schema";
import {
  decrypt,
  encrypt,
  promoApiProviderSecretContext,
} from "@/lib/mcp/encryption";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

function makePromoChatModel(overrides?: Partial<ChatModel>): ChatModel {
  const now = Date.now();
  return {
    architecture: {
      input_modalities: ["text", "image"],
      modality: "text+image->text",
      output_modalities: ["text"],
    },
    description: "Modèle événementiel haute vitesse",
    fournisseur: PROMO_FOURNISSEUR,
    id: "promo/cerebras/llama-4-scout",
    isFree: true,
    maxContext: 131_072,
    maxOutput: 16_384,
    name: "Llama 4 Scout Promo",
    promo: {
      badgeLabel: "Promo",
      expiresAt: new Date(now + 7 * 86_400_000).toISOString(),
      minTier: "free",
      startsAt: new Date(now - 60_000).toISOString(),
    },
    provider: "cerebras",
    reasoning: null,
    supported_parameters: ["temperature", "top_p", "max_tokens", "tools"],
    ...overrides,
  };
}

describe("Validation pure des fournisseurs et modèles promotionnels", () => {
  it("normalise les Base URL HTTPS et rejette les schémas ou formes dangereuses", () => {
    expect(validatePromoBaseUrl("https://api.example.com/v1///")).toBe(
      "https://api.example.com/v1"
    );
    expect(
      validatePromoBaseUrl("http://localhost:11434/v1/", {
        allowLocalhost: true,
      })
    ).toBe("http://localhost:11434/v1");
    expect(() =>
      validatePromoBaseUrl("http://localhost:11434/v1", {
        allowLocalhost: false,
      })
    ).toThrow(/HTTPS/i);
    expect(() =>
      validatePromoBaseUrl("http://api.example.com/v1", {
        allowLocalhost: true,
      })
    ).toThrow(/HTTPS/i);
    expect(() =>
      validatePromoBaseUrl("https://user:pass@api.example.com/v1")
    ).toThrow(/identifiants/i);
    expect(() =>
      validatePromoBaseUrl("https://api.example.com/v1?key=123")
    ).toThrow(/requête/i);
  });

  it("valide les slugs, variables d'env, identifiants et refuse Authorization dans extraHeaders", () => {
    expect(promoSlugSchema.parse("Groq_Promo-1")).toBe("groq_promo-1");
    expect(() => promoSlugSchema.parse("a")).toThrow();
    expect(promoEnvVarSchema.parse("PROMO_GROQ_API_KEY")).toBe(
      "PROMO_GROQ_API_KEY"
    );
    expect(() => promoEnvVarSchema.parse("promo_key")).toThrow();
    expect(promoModelIdSchema.parse("promo/groq/deepseek-r1")).toBe(
      "promo/groq/deepseek-r1"
    );
    expect(() => promoModelIdSchema.parse("promo/groq/model:batch")).toThrow();

    expect(
      promoExtraHeadersSchema.parse({ "X-Custom-Header": "mai-promo" })
    ).toEqual({ "X-Custom-Header": "mai-promo" });
    expect(() =>
      promoExtraHeadersSchema.parse({ Authorization: "Bearer secret" })
    ).toThrow(/Authorization/i);
  });

  it("génère des identifiants par défaut distincts d'OpenRouter", () => {
    expect(slugifyPromoName("Cerebras Événement 2027!")).toBe(
      "cerebras-evenement-2027"
    );
    expect(buildDefaultPromoModelId("groq-promo", "llama-3.3-70b")).toBe(
      "promo/groq-promo/llama-3.3-70b"
    );
  });
});

describe("Fenêtres temporelles et durées promotionnelles", () => {
  const base = Date.parse("2027-01-10T12:00:00Z");

  it("évalue précisément les bornes planifié / actif / expiré / inactif", () => {
    const window = {
      expiresAt: "2027-01-17T12:00:00Z",
      startsAt: "2027-01-10T12:00:00Z",
    };

    expect(isPromoWindowActive(window, base - 1)).toBe(false);
    expect(isPromoWindowActive(window, base)).toBe(true);
    expect(
      isPromoWindowActive(window, Date.parse("2027-01-17T11:59:59Z"))
    ).toBe(true);
    expect(
      isPromoWindowActive(window, Date.parse("2027-01-17T12:00:00Z"))
    ).toBe(false);

    expect(getPromoLifecycleStatus(window, true, base - 1000)).toBe(
      "scheduled"
    );
    expect(getPromoLifecycleStatus(window, true, base + 1000)).toBe("active");
    expect(
      getPromoLifecycleStatus(window, true, Date.parse("2027-01-18T00:00:00Z"))
    ).toBe("expired");
    expect(getPromoLifecycleStatus(window, false, base + 1000)).toBe(
      "inactive"
    );
  });

  it("parse les durées rapides et les dates absolues", () => {
    expect(parsePromoDurationInput("24h", base).toISOString()).toBe(
      "2027-01-11T12:00:00.000Z"
    );
    expect(parsePromoDurationInput("7d", base).toISOString()).toBe(
      "2027-01-17T12:00:00.000Z"
    );
    expect(parsePromoDurationInput("14j", base).toISOString()).toBe(
      "2027-01-24T12:00:00.000Z"
    );
    expect(parsePromoDurationInput("2w", base).toISOString()).toBe(
      "2027-01-24T12:00:00.000Z"
    );
    expect(parsePromoDurationInput("2027-02-01", base).toISOString()).toBe(
      "2027-02-01T23:59:59.000Z"
    );
    const frParsed = parsePromoDurationInput("31/01/2027 18:30", base);
    expect(frParsed.getFullYear()).toBe(2027);
    expect(frParsed.getMonth()).toBe(0);
    expect(frParsed.getDate()).toBe(31);
    expect(frParsed.getHours()).toBe(18);
    expect(frParsed.getMinutes()).toBe(30);
  });

  it("formate le temps restant en français lisible et compact", () => {
    expect(formatPromoRemainingFr(new Date(base + 5 * 86_400_000), base)).toBe(
      "5 j restants"
    );
    expect(
      formatPromoRemainingShortFr(new Date(base + 5 * 86_400_000), base)
    ).toBe("5 j");
    expect(
      formatPromoRemainingShortFr(new Date(base + 3 * 3_600_000), base)
    ).toBe("3 h");
    expect(formatPromoRemainingFr(new Date(base - 1000), base)).toBe("Expiré");
  });
});

describe("Autodécouverte GET /models et test POST /chat/completions", () => {
  it("découvre les modèles au format OpenAI avec repli automatique sur /v1/models", async () => {
    const calls: Array<{ auth: string | null; url: string }> = [];
    const fetcher = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = new Headers(init?.headers);
        calls.push({ auth: headers.get("authorization"), url });

        if (url === "https://api.partner.example/models") {
          return new Response("Not Found", { status: 404 });
        }
        if (url === "https://api.partner.example/v1/models") {
          return new Response(
            JSON.stringify({
              data: [
                {
                  context_window: 262_144,
                  id: "qwen/qwen-3-coder",
                  max_completion_tokens: 32_768,
                  owned_by: "qwen",
                },
                {
                  context_length: 131_072,
                  description: "Rapide et multimodal",
                  id: "deepseek-r1-promo",
                  max_output_tokens: 8192,
                  name: "DeepSeek R1 Promo",
                  owned_by: "deepseek",
                  reasoning: { default_enabled: true, mandatory: false },
                },
              ],
              object: "list",
            }),
            { headers: { "Content-Type": "application/json" }, status: 200 }
          );
        }
        return new Response("Unexpected", { status: 500 });
      }
    ) as unknown as typeof fetch;

    const result = await discoverOpenAiCompatibleModels({
      apiKey: "sk-partner-secret",
      baseUrl: "https://api.partner.example",
      fetcher,
    });

    expect(result.effectiveBaseUrl).toBe("https://api.partner.example/v1");
    expect(result.endpointUrl).toBe("https://api.partner.example/v1/models");
    expect(calls[0]?.auth).toBe("Bearer sk-partner-secret");
    expect(result.models.map((m) => m.id)).toEqual([
      "deepseek-r1-promo",
      "qwen/qwen-3-coder",
    ]);
    expect(result.models[0]?.contextLength).toBe(131_072);
    expect(result.models[0]?.reasoning).toEqual({
      default_enabled: true,
      mandatory: false,
    });
    expect(result.models[1]?.contextLength).toBe(262_144);
    expect(result.models[1]?.maxOutputTokens).toBe(32_768);
  });

  it("teste un appel POST /chat/completions et signale les échecs HTTP", async () => {
    const okFetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "OK" } }],
            model: "deepseek-r1-promo",
          }),
          { headers: { "Content-Type": "application/json" }, status: 200 }
        )
    ) as unknown as typeof fetch;

    const okResult = await testOpenAiCompatibleChatCompletion({
      apiKey: "sk-test",
      baseUrl: "https://api.partner.example/v1",
      fetcher: okFetcher,
      upstreamModelId: "deepseek-r1-promo",
    });
    expect(okResult.ok).toBe(true);
    expect(okResult.preview).toBe("OK");
    expect(okResult.modelReturned).toBe("deepseek-r1-promo");

    const failFetcher = vi.fn(
      async () => new Response("Unauthorized", { status: 401 })
    ) as unknown as typeof fetch;

    const failResult = await testOpenAiCompatibleChatCompletion({
      baseUrl: "https://api.partner.example/v1",
      fetcher: failFetcher,
      upstreamModelId: "deepseek-r1-promo",
    });
    expect(failResult.ok).toBe(false);
    expect(failResult.status).toBe(401);
  });
});

describe("Chiffrement des clés API fournisseurs promotionnels (HKDF + AAD)", () => {
  const originalKey = process.env.MCP_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.MCP_ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef";
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.MCP_ENCRYPTION_KEY;
    } else {
      process.env.MCP_ENCRYPTION_KEY = originalKey;
    }
  });

  it("chiffre, déchiffre et empêche la substitution entre deux fournisseurs", () => {
    const ctxA = promoApiProviderSecretContext({
      providerId: "11111111-1111-4111-8111-111111111111",
    });
    const ctxB = promoApiProviderSecretContext({
      providerId: "22222222-2222-4222-8222-222222222222",
    });

    const ciphertext = encrypt("sk-promo-ultra-secret-key", ctxA);
    expect(ciphertext.startsWith("v2.")).toBe(true);
    expect(ciphertext).not.toContain("sk-promo-ultra-secret-key");
    expect(decrypt(ciphertext, ctxA)).toBe("sk-promo-ultra-secret-key");
    expect(decrypt(ciphertext, ctxB)).toBe("");
  });
});

describe("Contrôle d'accès par forfait, expiration et contrat public /api/models", () => {
  it("applique minTier (free/plus/pro/max) et l'expiration hors cache", () => {
    const now = Date.parse("2027-01-12T10:00:00Z");
    const activeFree = makePromoChatModel({
      id: "promo/test/free",
      isFree: true,
      promo: {
        badgeLabel: "Promo",
        expiresAt: "2027-01-20T00:00:00Z",
        minTier: "free",
        startsAt: "2027-01-10T00:00:00Z",
      },
    });
    const activePro = makePromoChatModel({
      id: "promo/test/pro",
      isFree: false,
      promo: {
        badgeLabel: "VIP",
        expiresAt: "2027-01-20T00:00:00Z",
        minTier: "pro",
        startsAt: "2027-01-10T00:00:00Z",
      },
    });
    const expiredFree = makePromoChatModel({
      id: "promo/test/expired",
      isFree: true,
      promo: {
        badgeLabel: "Promo",
        expiresAt: "2027-01-11T00:00:00Z",
        minTier: "free",
        startsAt: "2027-01-01T00:00:00Z",
      },
    });

    const catalog = [activeFree, activePro, expiredFree];

    expect(
      filterChatModelsByAccess(catalog, "free", now).map((m) => m.id)
    ).toEqual(["promo/test/free"]);
    expect(
      filterChatModelsByAccess(catalog, "plus", now).map((m) => m.id)
    ).toEqual(["promo/test/free"]);
    expect(
      filterChatModelsByAccess(catalog, "pro", now).map((m) => m.id)
    ).toEqual(["promo/test/free", "promo/test/pro"]);
    expect(
      filterChatModelsByAccess(catalog, "max", now).map((m) => m.id)
    ).toEqual(["promo/test/free", "promo/test/pro"]);
    // Fail-safe : un tier illisible vaut `free`.
    expect(
      filterChatModelsByAccess(catalog, "tier-inconnu", now).map((m) => m.id)
    ).toEqual(["promo/test/free"]);
  });

  it("refuse les modèles promotionnels expirés ou hors forfait dans le registre et Agent", () => {
    const proPromo = makePromoChatModel({
      id: "promo/test/agent-pro",
      isFree: false,
      promo: {
        badgeLabel: "Promo Pro",
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        minTier: "pro",
        startsAt: new Date(Date.now() - 60_000).toISOString(),
      },
    });
    const entry = buildModelEntry(proPromo);
    expect(entry.tierAccess).toEqual(minTierToModelTierAccess("pro"));
    expect(
      isModelAllowedForTier(proPromo.id, "plus", {
        fournisseur: proPromo.fournisseur,
        isFree: proPromo.isFree,
        minTier: proPromo.promo?.minTier,
        promo: proPromo.promo,
      })
    ).toBe(false);
    expect(
      isModelAllowedForTier(proPromo.id, "pro", {
        fournisseur: proPromo.fournisseur,
        isFree: proPromo.isFree,
        minTier: proPromo.promo?.minTier,
        promo: proPromo.promo,
      })
    ).toBe(true);

    const flags = {
      "agent.enabled": true,
      "agent.reasoning": true,
    } as Parameters<typeof checkAgentModelAccess>[0]["flags"];

    expect(
      checkAgentModelAccess({
        entry,
        flags,
        modelId: entry.id,
        tier: "plus",
      }).error
    ).toBeTruthy();

    expect(
      checkAgentModelAccess({
        entry,
        flags,
        modelId: entry.id,
        tier: "pro",
      }).error
    ).toBeUndefined();
  });

  it("n'expose aucun champ sensible dans le payload public /api/models", () => {
    const promo = makePromoChatModel();
    const payload = buildPublicModelsPayload([promo]);
    expect(Object.keys(payload).sort()).toEqual([
      "capabilities",
      "entries",
      "models",
    ]);
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toMatch(
      /baseUrl|apiKey|upstreamModelId|extraHeaders/i
    );
    expect(payload.models[0]?.promo?.badgeLabel).toBe("Promo");
  });
});

describe("Cohérence migration 0165, journal Drizzle et garde check-db-schema", () => {
  it("aligne 0165_promo_models.sql, _journal.json, schema Drizzle et check-db-schema.mjs", () => {
    const journal = JSON.parse(
      readFileSync(
        path.join(ROOT, "lib/db/migrations/meta/_journal.json"),
        "utf8"
      )
    ) as { entries: Array<{ idx: number; tag: string; when: number }> };

    const last = journal.entries.at(-1);
    expect(last?.tag).toBe("0165_promo_models");
    const prev = journal.entries.at(-2);
    expect(last!.when).toBeGreaterThan(prev!.when);

    const sqlText = readFileSync(
      path.join(ROOT, "lib/db/migrations/0165_promo_models.sql"),
      "utf8"
    );
    expect(sqlText).toContain('CREATE TABLE IF NOT EXISTS "PromoApiProvider"');
    expect(sqlText).toContain('CREATE TABLE IF NOT EXISTS "PromoModel"');
    expect(sqlText).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "PromoApiProvider_slug_key"'
    );
    expect(sqlText).toContain(
      'CREATE INDEX IF NOT EXISTS "PromoModel_window_idx"'
    );

    const checkScript = readFileSync(
      path.join(ROOT, "scripts/check-db-schema.mjs"),
      "utf8"
    );
    expect(checkScript).toContain('"PromoApiProvider"');
    expect(checkScript).toContain('"PromoModel"');
    expect(checkScript).toContain('"PromoApiProvider_slug_key"');
    expect(checkScript).toContain('"PromoModel_window_idx"');

    const providerCfg = getTableConfig(promoApiProvider);
    expect(providerCfg.name).toBe("PromoApiProvider");
    expect(
      providerCfg.indexes.some(
        (i) => i.config.name === "PromoApiProvider_slug_key"
      )
    ).toBe(true);

    const modelCfg = getTableConfig(promoModel);
    expect(modelCfg.name).toBe("PromoModel");
    expect(
      modelCfg.indexes.some((i) => i.config.name === "PromoModel_window_idx")
    ).toBe(true);
  });
});
