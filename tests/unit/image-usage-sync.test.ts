import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// PNG minimal VALIDE : en-tête magique + remplissage pour dépasser le seuil de
// 64 octets du contrôle binaire appliqué avant persistance.
const PNG_BASE64 = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64),
]).toString("base64");

const {
  confirmImageMock,
  countTodayImagesMock,
  deleteImageMock,
  getMaiSessionTokenMock,
  getMaiUserMock,
  getUserCloudStorageMock,
  getWeeklySpeechUsageMock,
  invalidateMaiUserCacheMock,
  mutateMock,
} = vi.hoisted(() => ({
  confirmImageMock: vi.fn(async () => undefined),
  countTodayImagesMock: vi.fn(async () => 0),
  deleteImageMock: vi.fn(async () => ({ count: 1, success: true })),
  getMaiSessionTokenMock: vi.fn(async () => "session-token-1"),
  getMaiUserMock: vi.fn(async () => ({
    email: "plus@test.local",
    id: "user-plus-1",
    limit: 40_000_000,
    tier: "Plus",
    tokensUsed: 100,
    username: "plus_user",
  })),
  getUserCloudStorageMock: vi.fn(async () => ({
    bytes_limit: 20 * 1024 * 1024 * 1024,
    bytes_used: 0,
    files_count: 0,
    over_limit: false,
    percent_used: 0,
    tier: "Plus",
  })),
  getWeeklySpeechUsageMock: vi.fn(async () => ({
    requestsCount: 0,
    tokensUsed: 0,
  })),
  invalidateMaiUserCacheMock: vi.fn(),
  mutateMock: vi.fn(
    async (_key: unknown, dataOrFn: unknown, _options?: unknown) => {
      if (typeof dataOrFn === "function") {
        return await (dataOrFn as () => Promise<unknown>)();
      }
      return dataOrFn;
    }
  ),
}));

const hoistedMocks = vi.hoisted(() => ({
  releaseImageMock: vi.fn(async () => undefined),
  reserveImageMock: vi.fn(async () => ({
    limit: 10,
    ok: true as const,
    reservationId: "res-img-sync-1",
    used: 1,
  })),
}));

vi.mock("server-only", () => ({}));

vi.mock("swr", () => ({
  default: vi.fn(() => ({
    data: undefined,
    error: undefined,
    isLoading: false,
  })),
  mutate: mutateMock,
}));

vi.mock("@/lib/db/users", () => ({
  getPersistedTier: async () => ({
    ok: true as const,
    tier: "plus" as const,
  }),
}));

vi.mock("@/lib/auth/session", () => ({
  getMaiSessionToken: getMaiSessionTokenMock,
  getMaiUser: getMaiUserMock,
  invalidateMaiUserCache: invalidateMaiUserCacheMock,
}));

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: async () => {
    const user = await getMaiUserMock();
    return { user, userId: user.id || user.email };
  },
}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforceApiRateLimit: async () => null,
}));

vi.mock("@/lib/ai/catalog/media-models", () => ({
  resolveCometImageModelForRequest: async () => ({
    model: { id: "gpt-image-1-mini" },
    ok: true as const,
  }),
}));

// La persistance est bloquante : sans stockage objet configuré, la route
// libère la réservation et renvoie 503. On la simule donc disponible pour que
// le test porte sur la synchronisation du cache, pas sur l'infrastructure.
vi.mock("@/lib/images/storage", () => ({
  persistGeneratedImage: vi.fn(async () => ({
    ok: true as const,
    url: "https://cdn.test.local/generations/test.png",
  })),
}));

vi.mock("@/lib/db/queries", () => ({
  getUserPreferences: vi.fn(async () => ({
    defaultImageModel: "gpt-image-1-mini",
    defaultImageSize: "1024x1024",
  })),
}));

vi.mock("@/lib/db/queries/storage", () => ({
  getUserCloudStorage: getUserCloudStorageMock,
}));

vi.mock("@/lib/db/queries/generations", () => ({
  confirmImageGenerationReservation: confirmImageMock,
  countTodayImageGenerations: countTodayImagesMock,
  deleteImageGeneration: deleteImageMock,
  getImageGenerations: vi.fn(async () => ({ items: [], total: 0 })),
  getUtcWeekStart: () => new Date(Date.UTC(2026, 10, 30)),
  getWeeklySpeechUsage: getWeeklySpeechUsageMock,
  releaseImageGenerationReservation: hoistedMocks.releaseImageMock,
  reserveDailyImageQuota: hoistedMocks.reserveImageMock,
  updateImageGeneration: vi.fn(),
}));

import { POST as postImage } from "@/app/(chat)/api/images/generations/route";
import { DELETE as deleteImageHistory } from "@/app/(chat)/api/images/history/route";
import { GET as getSettings } from "@/app/(chat)/api/settings/route";
import { refreshSettingsForce, resolveImagesUsage } from "@/hooks/use-settings";
import { invalidateSettingsCache } from "@/lib/account/settings-cache";
import { fetchUsageBundle } from "@/lib/account/usage";
import { generateImageViaMai } from "@/lib/ai/generators/image";

function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relativePath), "utf8");
}

describe("Synchronisation de la consommation d'images (Site / Paramètres / Création)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env.COMET_API_KEY = "test-comet-key";
    invalidateSettingsCache("session-token-1");
    countTodayImagesMock.mockReset();
    countTodayImagesMock.mockResolvedValue(0);
    confirmImageMock.mockClear();
    deleteImageMock.mockClear();
    hoistedMocks.releaseImageMock.mockClear();
    hoistedMocks.reserveImageMock.mockClear();
    invalidateMaiUserCacheMock.mockClear();
    mutateMock.mockClear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("invalide le cache de /api/settings après POST /api/images/generations", async () => {
    // 1. Premier GET /api/settings : 0 image utilisée (mise en cache serveur)
    const initialRes = await getSettings(
      new NextRequest("https://test.local/api/settings")
    );
    const initialBody = await initialRes.json();
    expect(initialBody.imagesUsage.usedToday).toBe(0);
    expect(initialBody.imagesUsage.dailyLimit).toBe(10);

    // 2. Génération d'image via Création : la base passe à 1 (10 % sur Plus)
    countTodayImagesMock.mockResolvedValue(1);
    globalThis.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [{ b64_json: PNG_BASE64 }] }), {
          headers: { "content-type": "application/json" },
          status: 200,
        })
    ) as typeof fetch;

    const genRes = await postImage(
      new NextRequest("https://test.local/api/images/generations", {
        body: JSON.stringify({ prompt: "Un paysage montagneux" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(genRes.status).toBe(200);

    // 3. Le GET /api/settings suivant (même sans ?force=true) ne sert plus 0 %
    const refreshedRes = await getSettings(
      new NextRequest("https://test.local/api/settings")
    );
    const refreshedBody = await refreshedRes.json();
    expect(refreshedBody.imagesUsage.usedToday).toBe(1);
    expect(refreshedBody.imagesUsage.dailyLimit).toBe(10);
  });

  it("contourne le cache serveur et session lors d'un appel /api/settings?force=true", async () => {
    countTodayImagesMock.mockResolvedValueOnce(0);
    const first = await (
      await getSettings(new NextRequest("https://test.local/api/settings"))
    ).json();
    expect(first.imagesUsage.usedToday).toBe(0);

    // Simule une écriture sur une autre instance serverless (sans invalidation locale)
    countTodayImagesMock.mockResolvedValueOnce(1);

    const stale = await (
      await getSettings(new NextRequest("https://test.local/api/settings"))
    ).json();
    expect(stale.imagesUsage.usedToday).toBe(0);

    const forced = await (
      await getSettings(
        new NextRequest("https://test.local/api/settings?force=true")
      )
    ).json();
    expect(forced.imagesUsage.usedToday).toBe(1);
    expect(invalidateMaiUserCacheMock).toHaveBeenCalledWith("session-token-1");
  });

  it("invalide le cache de /api/settings après suppression d'une image", async () => {
    countTodayImagesMock.mockResolvedValueOnce(1);
    const before = await (
      await getSettings(new NextRequest("https://test.local/api/settings"))
    ).json();
    expect(before.imagesUsage.usedToday).toBe(1);

    countTodayImagesMock.mockResolvedValueOnce(0);
    const delRes = await deleteImageHistory(
      new NextRequest(
        "https://test.local/api/images/history?id=11111111-1111-4111-8111-111111111111",
        { method: "DELETE" }
      )
    );
    expect(delRes.status).toBe(200);

    const after = await (
      await getSettings(new NextRequest("https://test.local/api/settings"))
    ).json();
    expect(after.imagesUsage.usedToday).toBe(0);
  });

  it("invalide le cache de /api/settings après génération via generateImageViaMai (Chat / Agent)", async () => {
    countTodayImagesMock.mockResolvedValueOnce(0);
    const before = await (
      await getSettings(new NextRequest("https://test.local/api/settings"))
    ).json();
    expect(before.imagesUsage.usedToday).toBe(0);

    countTodayImagesMock.mockResolvedValueOnce(1);
    globalThis.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [{ b64_json: PNG_BASE64 }] }), {
          headers: { "content-type": "application/json" },
          status: 200,
        })
    ) as typeof fetch;

    const generated = await generateImageViaMai({
      request: { prompt: "Un chat dans l'espace" },
      resolveToken: async () => "session-token-1",
      userId: "user-plus-1",
    });
    expect(generated.error).toBeUndefined();
    expect(generated.image_url).toBeTruthy();

    const after = await (
      await getSettings(new NextRequest("https://test.local/api/settings"))
    ).json();
    expect(after.imagesUsage.usedToday).toBe(1);
  });

  it("fetchUsageBundle retombe sur l'e-mail si user.id est absent et interroge [id, email]", async () => {
    countTodayImagesMock.mockResolvedValueOnce(1);
    const bundle = await fetchUsageBundle({
      fallbackUser: {
        email: "plus@test.local",
        id: "",
        limit: 40_000_000,
        tier: "Plus",
        tokensUsed: 0,
        username: "plus_user",
      },
      sessionToken: "session-token-1",
    });

    expect(countTodayImagesMock).toHaveBeenCalledWith([
      "plus@test.local",
      "plus@test.local",
    ]);
    expect(bundle.imagesUsage?.usedToday).toBe(1);
    expect(bundle.imagesUsage?.dailyLimit).toBe(10);
  });

  it("refreshSettingsForce appelle ?force=true et déduplique les montages simultanés", async () => {
    const fetchSpy = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            imagesUsage: { dailyLimit: 10, plan: "Plus", usedToday: 1 },
            user: {
              email: "plus@test.local",
              tier: "Plus",
              username: "plus_user",
            },
          }),
          { headers: { "content-type": "application/json" }, status: 200 }
        )
    );
    vi.stubGlobal("fetch", fetchSpy);

    const [a, b] = await Promise.all([
      refreshSettingsForce({ coalesce: true, windowMs: 500 }),
      refreshSettingsForce({ coalesce: true, windowMs: 500 }),
    ]);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith("/api/settings?force=true");
    expect(a?.imagesUsage?.usedToday).toBe(1);
    expect(b?.imagesUsage?.usedToday).toBe(1);

    // Une mutation explicite (coalesce: false) déclenche toujours un appel frais.
    await refreshSettingsForce({ coalesce: false });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("resolveImagesUsage résout correctement 10 % sur un forfait Plus et gère dailyLimit <= 0", () => {
    const resolved = resolveImagesUsage({
      imagesUsage: { dailyLimit: 10, plan: "Plus", usedToday: 1 },
      user: { email: "plus@test.local", tier: "Plus", username: "plus_user" },
    });
    expect(resolved.usedToday).toBe(1);
    expect(resolved.dailyLimit).toBe(10);
    expect(Math.round((resolved.usedToday / resolved.dailyLimit) * 100)).toBe(
      10
    );

    const fallbackLimit = resolveImagesUsage({
      imagesUsage: { dailyLimit: 0, plan: "Plus", usedToday: 1 },
    });
    expect(fallbackLimit.dailyLimit).toBe(10);
  });

  it("les écrans Paramètres, Création, Chat et Agent utilisent les hooks de rafraîchissement forcé", () => {
    const usageTab = readSource("components/settings/usage-tab.tsx");
    const imageWorkspace = readSource(
      "components/creation/image-workspace.tsx"
    );
    const streamHandler = readSource("components/chat/data-stream-handler.tsx");
    const agentHook = readSource("hooks/use-agent-chat.ts");
    const imageGenerator = readSource("lib/ai/generators/image.ts");

    expect(usageTab).toContain("useFreshSettings");
    expect(imageWorkspace).toContain("useImagesUsage");
    expect(streamHandler).toContain("refreshSettingsForce");
    expect(agentHook).toContain("refreshSettingsForce");
    expect(imageGenerator).toContain("invalidateSettingsCache");
  });
});
