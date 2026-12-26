import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const redisStore = new Map<string, string>();
const mockRedis = {
  del: vi.fn(async (key: string) => {
    redisStore.delete(key);
    return 1;
  }),
  get: vi.fn(async (key: string) => redisStore.get(key) ?? null),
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

import {
  getYouRaceTelemetry,
  isYouKeyCoolingDown,
  recordYouAttemptFailure,
  recordYouHttpError,
  resetYouKeyCooldowns,
  resetYouRaceTelemetry,
  syncYouKeyCooldownsFromRedis,
  YOU_RACE_CANCELLED_REASON,
} from "@/lib/search/you/race";

describe("You.com — réduction du bruit race_cancelled et cooldown Redis partagé", () => {
  const savedRedisUrl = process.env.REDIS_URL;
  const savedDebug = process.env.MAI_DEBUG_SEARCH;

  beforeEach(() => {
    redisStore.clear();
    resetYouKeyCooldowns();
    resetYouRaceTelemetry();
    process.env.REDIS_URL = "redis://localhost:6379";
    delete process.env.MAI_DEBUG_SEARCH;
  });

  afterEach(() => {
    if (savedRedisUrl === undefined) {
      delete process.env.REDIS_URL;
    } else {
      process.env.REDIS_URL = savedRedisUrl;
    }
    if (savedDebug === undefined) {
      delete process.env.MAI_DEBUG_SEARCH;
    } else {
      process.env.MAI_DEBUG_SEARCH = savedDebug;
    }
    vi.restoreAllMocks();
  });

  it("n'émet pas de console.info pour race_cancelled par défaut mais conserve la télémétrie", () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const raceController = new AbortController();
    raceController.abort(YOU_RACE_CANCELLED_REASON);
    const timeoutController = new AbortController();

    recordYouAttemptFailure({
      error: new Error("aborted"),
      label: "https://ydc-index.io/v1/search",
      raceSignal: raceController.signal,
      timeoutSignal: timeoutController.signal,
    });

    expect(infoSpy).not.toHaveBeenCalled();
    expect(getYouRaceTelemetry().raceCancelled).toBe(1);
  });

  it("persiste une pause HTTP 402 dans Redis et l'hydrate après vidage du cache local", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const key = "you-key-test-402";
    const endpoint = "https://ydc-index.io/v1/search";

    recordYouHttpError({ endpoint, key, status: 402 });
    // Attendre la persistance asynchrone fire-and-forget.
    await Promise.resolve();
    await Promise.resolve();

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(mockRedis.set).toHaveBeenCalledTimes(1);

    // Simule un cold start serverless : cache mémoire vidé.
    resetYouKeyCooldowns();
    expect(isYouKeyCoolingDown(key, endpoint)).toBe(false);

    await syncYouKeyCooldownsFromRedis([key], endpoint);
    expect(isYouKeyCoolingDown(key, endpoint)).toBe(true);
  });
});
