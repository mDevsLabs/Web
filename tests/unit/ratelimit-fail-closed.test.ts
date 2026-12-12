import { afterEach, describe, expect, it, vi } from "vitest";

// BUG-L07 (CWE-770) : en production, les seaux mémoire vivent dans chaque
// instance serverless. Les utiliser comme repli silencieux multiplie la limite
// par le nombre d'instances. Redis est donc obligatoire en production pour les
// routes coûteuses, et les autres routes n'acceptent qu'un plafond de secours
// resserré.

async function loadRateLimitWithRedisDown() {
  vi.resetModules();
  vi.doMock("@/lib/cache/redis-client", () => ({
    getRedisClient: async () => null,
  }));
  return await import("@/lib/ratelimit");
}

describe("Rate limiting distribué — fail-closed en production", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock("@/lib/cache/redis-client");
    vi.resetModules();
  });

  it("refuse le chat IA quand Redis est indisponible (503, pas de quota élargi)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const mod = await loadRateLimitWithRedisDown();

    await expect(
      mod.checkIpRateLimit("203.0.113.10", "user-chat-1")
    ).rejects.toBeInstanceOf(mod.RateLimitUnavailableError);
  });

  it("refuse la génération d'images quand Redis est indisponible", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const mod = await loadRateLimitWithRedisDown();

    await expect(
      mod.checkApiRateLimit({
        action: "image_generation",
        ip: "203.0.113.11",
        userId: "user-image-1",
      })
    ).rejects.toBeInstanceOf(mod.RateLimitUnavailableError);
  });

  it("refuse le contournement de maintenance quand Redis est indisponible", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const mod = await loadRateLimitWithRedisDown();

    await expect(
      mod.checkMaintenanceBypassAttempt("203.0.113.12")
    ).rejects.toBeInstanceOf(mod.RateLimitUnavailableError);
  });

  it("applique un plafond de secours conservateur aux routes non critiques", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const mod = await loadRateLimitWithRedisDown();

    // Politique normale de `web_search` : 120/h. Le repli doit borner à 5,
    // jamais élargir.
    const results: boolean[] = [];
    for (let index = 0; index < 7; index += 1) {
      const result = await mod.checkApiRateLimit({
        action: "web_search",
        ip: "203.0.113.13",
        userId: "user-search-1",
      });
      results.push(result.allowed);
    }

    expect(results).toEqual([true, true, true, true, true, false, false]);
  });
});
