import type OpenAI from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const redisStore = new Map<string, string>();
const mockRedis = {
  del: vi.fn(async (key: string) => {
    redisStore.delete(key);
    return 1;
  }),
  get: vi.fn(async (key: string) => redisStore.get(key) ?? null),
  getDel: vi.fn(async (key: string) => {
    const val = redisStore.get(key) ?? null;
    redisStore.delete(key);
    return val;
  }),
  isReady: true,
  set: vi.fn(async (key: string, value: string) => {
    redisStore.set(key, value);
    return "OK";
  }),
};

vi.mock("server-only", () => ({}));
vi.mock("@/lib/cache/redis-client", () => ({
  getRedisClient: vi.fn(async () => mockRedis),
}));

import { groupPendingToolsForChips } from "@/components/chat/input/context-chips";
import { stripPlanSourceTags } from "@/components/chat/message-helpers";
import {
  fetchLiveInstaboxModels,
  resetInstaboxCatalogCache,
} from "@/lib/ai/instabox-models";
import { buildConnectorAuthorizationUrl } from "@/lib/connectors/oauth-engine";
import { getVercelOAuthSpec } from "@/lib/connectors/provider-oauth-config";
import {
  getFallbackBrowserDaemonBase64,
  getFallbackDaemonPath,
} from "@/lib/may/computer/daemon-fallback";

describe("Correctifs de décembre 2026", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    redisStore.clear();
    for (const key of [
      "MCP_ENCRYPTION_KEY",
      "MAI_OAUTH_REDIRECT_BASE_URL",
      "VERCEL_OAUTH_CLIENT_ID",
      "VERCEL_OAUTH_CLIENT_SECRET",
      "VERCEL_OAUTH_SLUG",
      "VERCEL_INTEGRATION_SLUG",
    ]) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    process.env.MCP_ENCRYPTION_KEY = "cle-de-test-de-chiffrement-oauth";
    process.env.MAI_OAUTH_REDIRECT_BASE_URL = "https://example.com";
    resetInstaboxCatalogCache();
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    vi.restoreAllMocks();
  });

  it("configure Vercel comme une intégration avec slug requis", async () => {
    process.env.VERCEL_OAUTH_CLIENT_ID = "client_123";
    process.env.VERCEL_OAUTH_CLIENT_SECRET = "secret_456";
    expect(getVercelOAuthSpec()).toBeNull();

    process.env.VERCEL_OAUTH_SLUG = "mai-connect";
    const spec = getVercelOAuthSpec();
    expect(spec).not.toBeNull();
    expect(spec?.authorizeUrl).toBe(
      "https://vercel.com/integrations/mai-connect/new"
    );
    expect(spec?.tokenUrl).toBe("https://api.vercel.com/v2/oauth/access_token");
    expect(spec?.integrationInstallFlow).toBe(true);
    expect(spec?.usePkce).toBe(false);

    if (spec) {
      const built = await buildConnectorAuthorizationUrl({
        protocol: "https:",
        requestedServices: [],
        requestUrl: "https://example.com/api/integration/vercel/oauth/connect",
        returnPath: "/tools/plugins/vercel",
        scopes: [],
        spec,
        userId: "user-1",
      });
      expect(built).not.toBeNull();
      const authUrl = new URL(built?.authorizeUrl ?? "");
      expect(authUrl.pathname).toBe("/integrations/mai-connect/new");
      expect(authUrl.searchParams.get("state")).toBeTruthy();
      expect(authUrl.searchParams.has("client_id")).toBe(false);
    }
  });

  it("regroupe tous les outils d'un plugin en une seule pastille compacte", () => {
    const chips = groupPendingToolsForChips(
      [
        "getGithubRepositories",
        "getGithubRepositoryDetails",
        "searchGithubCode",
        "webSearch",
        "mcp:srv-1",
      ],
      [
        {
          id: "srv-1",
          name: "Mon Serveur",
        } as never,
      ]
    );

    expect(chips).toHaveLength(3);
    expect(chips[0].label).toBe("GitHub");
    expect(chips[0].plugin?.id).toBe("github");
    expect(chips[0].toolIds).toEqual([
      "getGithubRepositories",
      "getGithubRepositoryDetails",
      "searchGithubCode",
    ]);
    expect(chips[1].key).toBe("webSearch");
    expect(chips[2].label).toBe("Mon Serveur");
  });

  it("retire uniquement les balises XML <plan_source> de l'affichage", () => {
    const raw =
      "Exécute ce plan.\n\n<plan_source>\n1. Lire le fichier\n2. Corriger\n</plan_source>";
    expect(stripPlanSourceTags(raw)).toBe(
      "Exécute ce plan.\n\n1. Lire le fichier\n2. Corriger"
    );
    expect(stripPlanSourceTags("Texte normal sans balise")).toBe(
      "Texte normal sans balise"
    );
  });

  it("journalise une seule fois une panne Instabox puis son rétablissement", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    const failingClient = {
      models: {
        list: vi.fn().mockRejectedValue(new Error("Connection error.")),
      },
    } as unknown as OpenAI;

    await fetchLiveInstaboxModels({
      client: failingClient,
      forceRefresh: true,
    });
    await fetchLiveInstaboxModels({
      client: failingClient,
      forceRefresh: true,
    });
    expect(warnSpy).toHaveBeenCalledTimes(1);

    const workingClient = {
      models: {
        list: vi.fn().mockResolvedValue({ data: [{ id: "mAI-1-Light" }] }),
      },
    } as unknown as OpenAI;

    await fetchLiveInstaboxModels({
      client: workingClient,
      forceRefresh: true,
    });
    expect(infoSpy).toHaveBeenCalledTimes(1);
  });

  it("partage la pause de panne Instabox via Redis entre instances", async () => {
    const savedRedisUrl = process.env.REDIS_URL;
    const savedMaiKey = process.env.MAI_API_KEY;
    process.env.REDIS_URL = "redis://localhost:6379";
    process.env.MAI_API_KEY = "test-key";
    try {
      const failingClient = {
        models: {
          list: vi.fn().mockRejectedValue(new Error("Connection error.")),
        },
      } as unknown as OpenAI;
      vi.spyOn(console, "warn").mockImplementation(() => {});

      await fetchLiveInstaboxModels({
        client: failingClient,
        forceRefresh: true,
      });
      await Promise.resolve();
      await Promise.resolve();
      expect(mockRedis.set).toHaveBeenCalledWith(
        "ai:instabox:models-down",
        expect.any(String),
        expect.objectContaining({ EX: expect.any(Number) })
      );

      resetInstaboxCatalogCache();
      const result = await fetchLiveInstaboxModels();
      expect(result).toBeNull();
    } finally {
      if (savedRedisUrl === undefined) {
        delete process.env.REDIS_URL;
      } else {
        process.env.REDIS_URL = savedRedisUrl;
      }
      if (savedMaiKey === undefined) {
        delete process.env.MAI_API_KEY;
      } else {
        process.env.MAI_API_KEY = savedMaiKey;
      }
    }
  });

  it("charge le script de repli du démon navigateur en base64", () => {
    expect(getFallbackDaemonPath()).toBe("/tmp/may-live/runtime/daemon.mjs");
    const encoded = getFallbackBrowserDaemonBase64();
    expect(encoded).not.toBeNull();
    expect(Buffer.from(encoded ?? "", "base64").toString("utf8")).toContain(
      "playwright-core"
    );
  });
});
