import type { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const TEST_NODE = {
  accessKeyId: "ak-test",
  bucket: "mai-storage-1",
  endpoint: "https://storage.example.test",
  id: 1,
  publicUrl: "https://cdn.example.test",
  region: "auto",
  secretAccessKey: "sk-test",
};

const { buildS3ClientMock, findStorageNodeForRecordMock, getDbMock } =
  vi.hoisted(() => ({
    buildS3ClientMock: vi.fn(),
    findStorageNodeForRecordMock: vi.fn(),
    getDbMock: vi.fn(),
  }));

vi.mock("@/lib/vibe/server/api/backend/storage", () => ({
  buildS3Client: buildS3ClientMock,
  findStorageNodeForRecord: findStorageNodeForRecordMock,
  formatQuotaBytes: (bytes: number) =>
    `${Math.round(bytes / (1024 * 1024))} Mo`,
  getStorageNodes: () => [TEST_NODE],
}));

vi.mock("@/lib/vibe/server/api/backend/config", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/vibe/server/api/backend/config")
    >();
  return {
    ...actual,
    extractToken: () => "test-token",
    getDb: getDbMock,
    verifyToken: async () => ({ sub: "42" }),
  };
});

import {
  getTierDailyStoryLimit,
  getTierMediaUploadLimitBytes,
  MEDIA_UPLOAD_LIMITS_BYTES,
  TIER_DAILY_STORY_LIMITS,
} from "@/lib/vibe/server/api/backend/config";
import {
  getMsUntilStoryReset,
  getStoryDayKey,
  resolveStoryMediaLocation,
  STORY_MEDIA_MAX_BYTES,
} from "@/lib/vibe/server/api/backend/stories/helpers";
import { registerVibeStoriesRoutes } from "@/lib/vibe/server/api/backend/stories/routes";

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

type RouteHandler = (c: {
  body: (value: null, status: number) => Response;
  json: (data: unknown, status?: number) => Response;
  req: {
    json: () => Promise<unknown>;
    param: (key: string) => string;
    raw: Request;
  };
}) => Promise<Response>;

function captureCreateStoryHandler(): RouteHandler {
  let handler: RouteHandler | null = null;
  registerVibeStoriesRoutes(
    {} as Hono,
    (method: string, paths: string[], fn: RouteHandler) => {
      if (method === "post" && paths.includes("/v1/stories")) {
        handler = fn;
      }
    }
  );
  if (!handler) {
    throw new Error("Handler POST /v1/stories introuvable.");
  }
  return handler;
}

function makeFakeContext(body: unknown) {
  return {
    body: (value: null, status: number) => new Response(value, { status }),
    json: (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), {
        headers: { "content-type": "application/json" },
        status,
      }),
    req: {
      json: async () => body,
      param: () => "",
      raw: new Request("https://mai.example/api/vibe/stories", {
        method: "POST",
      }),
    },
  };
}

describe("Stories Vibe — plafonds média distincts et origine contrôlée", () => {
  beforeEach(() => {
    buildS3ClientMock.mockReset();
    findStorageNodeForRecordMock.mockReset();
    getDbMock.mockReset();
    findStorageNodeForRecordMock.mockReturnValue({ node: TEST_NODE });
  });

  it("maintient deux plafonds média distincts (50 Mo story vs 1 Go upload payant)", () => {
    expect(STORY_MEDIA_MAX_BYTES).toBe(50 * MIB);

    expect(MEDIA_UPLOAD_LIMITS_BYTES.Free).toBe(50 * MIB);
    expect(MEDIA_UPLOAD_LIMITS_BYTES.Plus).toBe(GIB);
    expect(MEDIA_UPLOAD_LIMITS_BYTES.Pro).toBe(GIB);
    expect(MEDIA_UPLOAD_LIMITS_BYTES.Max).toBe(GIB);

    expect(getTierMediaUploadLimitBytes("Free")).toBe(50 * MIB);
    expect(getTierMediaUploadLimitBytes("Pro")).toBe(GIB);
    expect(getTierMediaUploadLimitBytes("Max")).toBe(GIB);
    expect(getTierMediaUploadLimitBytes("inconnu")).toBe(50 * MIB);

    // Non-unicité contractuelle : le plafond d'upload payant dépasse celui des stories.
    expect(MEDIA_UPLOAD_LIMITS_BYTES.Plus).toBeGreaterThan(
      STORY_MEDIA_MAX_BYTES
    );
  });

  it("vérifie l'origine exacte (URL.origin) et la propriété du pathname", () => {
    expect(
      resolveStoryMediaLocation(
        "https://cdn.example.test/uploads/42/story.jpg",
        "uploads/42/story.jpg",
        42
      )
    ).toEqual({
      node: TEST_NODE,
      pathname: "uploads/42/story.jpg",
      url: "https://cdn.example.test/uploads/42/story.jpg",
    });

    // Hôte tiers ou préfixe usurpé.
    expect(
      resolveStoryMediaLocation(
        "https://evil.example/uploads/42/story.jpg",
        "uploads/42/story.jpg",
        42
      )
    ).toBeNull();
    expect(
      resolveStoryMediaLocation(
        "https://cdn.example.test.evil.tld/uploads/42/story.jpg",
        "uploads/42/story.jpg",
        42
      )
    ).toBeNull();

    // Chemin d'un autre compte ou hors namespace uploads/.
    expect(
      resolveStoryMediaLocation(
        "https://cdn.example.test/uploads/99/story.jpg",
        "uploads/99/story.jpg",
        42
      )
    ).toBeNull();
    expect(
      resolveStoryMediaLocation(
        "https://cdn.example.test/private/42/story.jpg",
        "private/42/story.jpg",
        42
      )
    ).toBeNull();
    expect(
      resolveStoryMediaLocation(
        "javascript:alert(1)",
        "uploads/42/story.jpg",
        42
      )
    ).toBeNull();
  });

  it("rejette en 413 une story dépassant STORY_MEDIA_MAX_BYTES d'après le HEAD serveur (même en Max avec taille falsifiée)", async () => {
    const sqlMock = vi.fn(async (strings: TemplateStringsArray) => {
      const query = strings.join(" ");
      if (query.includes("SELECT tier FROM users")) {
        return [{ tier: "Max" }];
      }
      if (
        query.includes("SELECT stories_created FROM vibe_story_usage_daily")
      ) {
        return [{ stories_created: 0 }];
      }
      return [];
    });
    getDbMock.mockReturnValue(sqlMock);

    const headFetch = vi.fn(
      async () =>
        new Response(null, {
          headers: { "content-length": String(STORY_MEDIA_MAX_BYTES + 1) },
          status: 200,
        })
    );
    buildS3ClientMock.mockResolvedValue({ fetch: headFetch });

    const handler = captureCreateStoryHandler();
    const res = await handler(
      makeFakeContext({
        items: [
          {
            // Taille client falsifiée : le serveur doit relire le HEAD.
            file_size_bytes: 128,
            media_type: "video",
            pathname: "uploads/42/clip.mp4",
            url: "https://cdn.example.test/uploads/42/clip.mp4",
          },
        ],
      })
    );

    expect(headFetch).toHaveBeenCalledWith(
      "https://storage.example.test/mai-storage-1/uploads/42/clip.mp4",
      { method: "HEAD" }
    );
    expect(res.status).toBe(413);
    const payload = (await res.json()) as { error: string };
    expect(typeof payload.error).toBe("string");
    expect(payload.error).toContain("50 Mo");
  });

  it("refuse en 400 une story dont l'objet est injoignable au HEAD (fail-closed)", async () => {
    const sqlMock = vi.fn(async (strings: TemplateStringsArray) => {
      const query = strings.join(" ");
      if (query.includes("SELECT tier FROM users")) {
        return [{ tier: "Free" }];
      }
      if (
        query.includes("SELECT stories_created FROM vibe_story_usage_daily")
      ) {
        return [{ stories_created: 0 }];
      }
      return [];
    });
    getDbMock.mockReturnValue(sqlMock);
    buildS3ClientMock.mockResolvedValue({
      fetch: vi.fn(async () => new Response(null, { status: 404 })),
    });

    const handler = captureCreateStoryHandler();
    const res = await handler(
      makeFakeContext({
        items: [
          {
            media_type: "image",
            pathname: "uploads/42/missing.jpg",
            url: "https://cdn.example.test/uploads/42/missing.jpg",
          },
        ],
      })
    );

    expect(res.status).toBe(400);
    const payload = (await res.json()) as { error: string };
    expect(payload.error).toContain("introuvable");
  });
});

describe("Stories Vibe — fuseau Europe/Paris et contrat de quota", () => {
  it("calcule usage_date en Europe/Paris (hiver +1 h, été +2 h)", () => {
    // 23:30 UTC le 15 janvier = 00:30 CET le 16 janvier à Paris.
    expect(getStoryDayKey(new Date("2026-01-15T23:30:00Z"))).toBe("2026-01-16");
    // 22:30 UTC le 15 juillet = 00:30 CEST le 16 juillet à Paris.
    expect(getStoryDayKey(new Date("2026-07-15T22:30:00Z"))).toBe("2026-07-16");
    // 21:30 UTC le 15 juillet = 23:30 CEST le 15 juillet à Paris.
    expect(getStoryDayKey(new Date("2026-07-15T21:30:00Z"))).toBe("2026-07-15");

    const remaining = getMsUntilStoryReset(new Date("2026-01-15T22:00:00Z"));
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThanOrEqual(24 * 3600 * 1000);
  });

  it("conserve les valeurs de référence TIER_DAILY_STORY_LIMITS et reflète le retrait actuel des quotas", () => {
    // Table de référence produit conservée telle quelle.
    expect(TIER_DAILY_STORY_LIMITS).toEqual({
      Free: 1,
      Max: null,
      Plus: 5,
      Pro: 10,
    });
    // Comportement actuel intentionnel (cf. config.ts : « Limite quotidienne
    // de stories — retirée ») : null = illimité tant que le blocage reste levé.
    expect(getTierDailyStoryLimit("Free")).toBeNull();
    expect(getTierDailyStoryLimit("Plus")).toBeNull();
    expect(getTierDailyStoryLimit("Pro")).toBeNull();
    expect(getTierDailyStoryLimit("Max")).toBeNull();
  });
});
