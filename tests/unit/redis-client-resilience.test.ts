import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClientMock, clientInstances } = vi.hoisted(() => ({
  clientInstances: [] as Array<{
    connect: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    isReady: boolean;
    on: ReturnType<typeof vi.fn>;
  }>,
  createClientMock: vi.fn(),
}));

vi.mock("redis", () => ({
  createClient: (options: unknown) => createClientMock(options),
}));

import {
  getRedisClient,
  resetRedisClientForTests,
  resolveRedisUrl,
} from "@/lib/cache/redis-client";
import { checkApiRateLimit } from "@/lib/ratelimit";

describe("Résilience Redis et limitation mémoire de repli", () => {
  const savedRedisUrl = process.env.REDIS_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    clientInstances.length = 0;
    resetRedisClientForTests();
    delete process.env.REDIS_URL;
  });

  afterEach(() => {
    resetRedisClientForTests();
    if (savedRedisUrl === undefined) {
      delete process.env.REDIS_URL;
    } else {
      process.env.REDIS_URL = savedRedisUrl;
    }
  });

  it("normalise les URLs Upstash/Vercel KV en rediss:// et retire les guillemets", () => {
    expect(
      resolveRedisUrl('  "redis://default:pwd@sweet-emu-123.upstash.io:6379"  ')
    ).toBe("rediss://default:pwd@sweet-emu-123.upstash.io:6379");
    expect(resolveRedisUrl("redis://localhost:6379")).toBe(
      "redis://localhost:6379"
    );
    expect(resolveRedisUrl("")).toBeNull();
  });

  it("désactive reconnectStrategy, applique un cooldown sur Socket closed unexpectedly et replie checkApiRateLimit en mémoire", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      process.env.REDIS_URL =
        "rediss://default:pwd@broken-host.upstash.io:6379";

      createClientMock.mockImplementation(() => {
        const instance = {
          connect: vi.fn(async () => {
            throw new Error("Socket closed unexpectedly");
          }),
          destroy: vi.fn(),
          isReady: false,
          on: vi.fn(),
        };
        clientInstances.push(instance);
        return instance;
      });

      const first = await getRedisClient();
      expect(first).toBeNull();
      expect(createClientMock).toHaveBeenCalledTimes(1);
      expect(createClientMock.mock.calls[0]?.[0]).toMatchObject({
        socket: {
          connectTimeout: 2500,
          reconnectStrategy: false,
        },
        url: "rediss://default:pwd@broken-host.upstash.io:6379",
      });
      expect(clientInstances[0]?.destroy).toHaveBeenCalledTimes(1);

      // Pendant le cooldown, aucun nouvel essai TCP n'est lancé.
      const second = await getRedisClient();
      expect(second).toBeNull();
      expect(createClientMock).toHaveBeenCalledTimes(1);

      // Le rate-limiter utilise getRedisClient() (sans boucle de reconnexion)
      // et replie sur les seaux mémoire.
      const rl = await checkApiRateLimit({
        action: "image_generation",
        ip: "198.51.100.1",
        userId: "user-cooldown-test",
      });
      expect(rl.allowed).toBe(true);
      expect(createClientMock).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
