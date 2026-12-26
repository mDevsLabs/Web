import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("Lot 2 (I-04, I-05) — Cache mAI Search déterministe & annulation des courses", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.YOU_API_KEY_1 = "key_slow";
    process.env.YOU_API_KEY_2 = "key_fast";
    process.env.YOU_API_KEY_3 = "key_other";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("I-05 : re-slice une entrée cachée à 50 vers 26 avec recalcul de truncated, puis gère 26 -> 50 sans sous-livraison", async () => {
    const { clearMaiSearchCache, executeMaiSearch } = await import(
      "@/lib/search/you-client"
    );
    clearMaiSearchCache();

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_url, init) => {
        const bodyText = typeof init?.body === "string" ? init.body : "{}";
        const parsed = JSON.parse(bodyText) as { count?: number };
        const n = parsed.count ?? 40;
        // Renvoie au plus 35 résultats (ainsi 50 est tronqué mais 26 ne l'est pas)
        const returned = Math.min(n, 35);
        return new Response(
          JSON.stringify({
            hits: Array.from({ length: returned }, (_, idx) => ({
              description: `Description ${idx}`,
              title: `Titre ${idx}`,
              url: `https://exemple-${idx}.fr/page`,
            })),
          }),
          { headers: { "Content-Type": "application/json" }, status: 200 }
        );
      });

    // 1. Requête 50 puis 26 (même seau 50)
    const res50 = await executeMaiSearch({
      count: 50,
      query: "quantique",
      sources: ["web"],
    });
    expect(res50.results).toHaveLength(35);
    expect(res50.truncated).toBe(true);
    expect(res50.cached).toBeUndefined();

    const callsAfterFirst = fetchSpy.mock.calls.length;
    const res26 = await executeMaiSearch({
      count: 26,
      query: "quantique",
      sources: ["web"],
    });
    expect(res26.cached).toBe(true);
    expect(res26.results).toHaveLength(26);
    expect(res26.truncated).toBe(false);
    expect(fetchSpy.mock.calls.length).toBe(callsAfterFirst);

    // 2. Ordre inverse sur une autre requête : 26 d'abord, puis 50
    clearMaiSearchCache();
    fetchSpy.mockImplementation(async (_url, init) => {
      const bodyText = typeof init?.body === "string" ? init.body : "{}";
      const parsed = JSON.parse(bodyText) as { count?: number };
      const n = Math.min(parsed.count ?? 26, 50);
      return new Response(
        JSON.stringify({
          hits: Array.from({ length: n }, (_, idx) => ({
            description: `Inverse ${idx}`,
            title: `Inv ${idx}`,
            url: `https://inv-${idx}.fr/page`,
          })),
        }),
        { headers: { "Content-Type": "application/json" }, status: 200 }
      );
    });

    const first26 = await executeMaiSearch({
      count: 26,
      query: "ordre-inverse",
      sources: ["web"],
    });
    expect(first26.results).toHaveLength(26);
    expect(first26.truncated).toBe(false);

    const second50 = await executeMaiSearch({
      count: 50,
      query: "ordre-inverse",
      sources: ["web"],
    });
    // Ne réutilise PAS le cache de 26 comme suffisant : livre bien 50 !
    expect(second50.results).toHaveLength(50);
    expect(second50.truncated).toBe(false);
  });

  it("I-04 : raceFirst annule immédiatement les perdantes et distingue race_cancelled vs timeout", async () => {
    const {
      YOU_RACE_CANCELLED_REASON,
      getYouRaceTelemetry,
      raceFirst,
      resetYouRaceTelemetry,
    } = await import("@/lib/search/you-client");

    resetYouRaceTelemetry();
    const observedSignals: AbortSignal[] = [];

    const winner = await raceFirst([
      async (signal) => {
        observedSignals.push(signal);
        await new Promise((resolve) => {
          signal.addEventListener("abort", () => resolve(null), { once: true });
        });
        return null;
      },
      async (signal) => {
        observedSignals.push(signal);
        return "fast-ok";
      },
      async (signal) => {
        observedSignals.push(signal);
        await new Promise((resolve) => {
          signal.addEventListener("abort", () => resolve(null), { once: true });
        });
        return null;
      },
    ]);

    expect(winner).toBe("fast-ok");
    expect(observedSignals).toHaveLength(3);
    expect(observedSignals[0]?.aborted).toBe(true);
    expect(observedSignals[0]?.reason).toBe(YOU_RACE_CANCELLED_REASON);
    expect(observedSignals[1]?.aborted).toBe(false);
    expect(observedSignals[2]?.aborted).toBe(true);
    expect(observedSignals[2]?.reason).toBe(YOU_RACE_CANCELLED_REASON);

    // Exécution réelle d'une course avec fetch : les tentatives perdantes sont
    // abortées et comptabilisées comme `raceCancelled`, distinct des `timeouts`.
    // La journalisation `race_cancelled` étant opt-in (`MAI_DEBUG_SEARCH=1`),
    // on l'active le temps de l'assertion puis on restaure l'environnement.
    const previousDebugSearch = process.env.MAI_DEBUG_SEARCH;
    process.env.MAI_DEBUG_SEARCH = "1";
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    resetYouRaceTelemetry();

    const raceFetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url, init) => {
        const urlStr = String(url);
        if (!urlStr.includes("you.com") && !urlStr.includes("ydc-index.io")) {
          return new Response("", { status: 503 });
        }
        const key = (init?.headers as Record<string, string>)?.["X-API-Key"];
        if (key === "key_fast") {
          return new Response(
            JSON.stringify({
              hits: [
                {
                  description: "Ok",
                  title: "Win",
                  url: "https://win.example/1",
                },
              ],
            }),
            { headers: { "Content-Type": "application/json" }, status: 200 }
          );
        }
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => {
              reject(new DOMException("Annulé par la course", "AbortError"));
            },
            { once: true }
          );
        });
      });

    try {
      const { clearMaiSearchCache, executeMaiSearch } = await import(
        "@/lib/search/you-client"
      );
      clearMaiSearchCache();

      const res = await executeMaiSearch({
        count: 1,
        query: "test-abort-perdantes",
        sources: ["web"],
      });
      expect(res.results).toHaveLength(1);
      await new Promise((r) => setTimeout(r, 20));
      const snapshot = getYouRaceTelemetry();
      expect(snapshot.wins).toBeGreaterThanOrEqual(1);
      expect(snapshot.raceCancelled).toBeGreaterThanOrEqual(1);
      expect(snapshot.timeouts).toBe(0);
      expect(warnSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('"outcome":"timeout"')
      );
      expect(infoSpy).toHaveBeenCalledWith(
        expect.stringContaining('"outcome":"race_cancelled"')
      );
    } finally {
      if (previousDebugSearch === undefined) {
        delete process.env.MAI_DEBUG_SEARCH;
      } else {
        process.env.MAI_DEBUG_SEARCH = previousDebugSearch;
      }
      raceFetchSpy.mockRestore();
    }
  });
});

describe("Lot 2 (C-07) — Utilitaires de déduplication déterministe des identités", () => {
  it("produit des e-mails et pseudonymes uniques non numériques valides", async () => {
    const { buildDeduplicatedEmail, buildDeduplicatedUsername } = await import(
      "../../scripts/repair-identity-indexes.mjs"
    );
    const takenEmails = new Set(["alice@example.com"]);
    const takenUsernames = new Set(["alice"]);

    const e1 = buildDeduplicatedEmail("Alice@example.com", "42", takenEmails);
    const e2 = buildDeduplicatedEmail("alice@example.com", "42", takenEmails);
    expect(e1).not.toBe(e2);
    expect(e1.toLowerCase()).toContain("+dup-42@example.com");

    const u1 = buildDeduplicatedUsername("Alice", "42", takenUsernames);
    const u2 = buildDeduplicatedUsername("Alice", "42", takenUsernames);
    expect(u1).not.toBe(u2);
    expect(u1).toMatch(/^(?=.*[a-z_])[a-z0-9_]{2,30}$/);
    expect(u2).toMatch(/^(?=.*[a-z_])[a-z0-9_]{2,30}$/);
  });
});

describe("Lot 2 (I-01) — Verdict de session depuis Redis sans réveiller Neon", () => {
  it("lit auth:account-state:* dans Redis (0 SQL sur lecture ordinaire, résiste à une panne Neon)", async () => {
    vi.resetModules();
    const redisStore = new Map<string, string>();
    let sqlQueries = 0;

    process.env.REDIS_URL = "redis://127.0.0.1:6379";
    process.env.TEST_WITH_REAL_DB = "1";

    vi.doMock("@/lib/cache/redis-client", () => ({
      getRedisClient: vi.fn(async () => ({
        get: vi.fn(async (key: string) => redisStore.get(key) ?? null),
        isReady: true,
        set: vi.fn(async (key: string, val: string) => {
          redisStore.set(key, val);
          return "OK";
        }),
      })),
    }));

    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: vi.fn(async () => undefined),
      getRawClient: () => () => {
        sqlQueries += 1;
        throw new Error("Neon temporairement injoignable");
      },
    }));

    const { publishAccountStateInRedis } = await import(
      "@/lib/auth/session-revocation"
    );
    const {
      ACCOUNT_STATE_TTL_MS,
      evaluateSessionAuthority,
      invalidateAccountState,
    } = await import("@/lib/auth/account-state");

    expect(ACCOUNT_STATE_TTL_MS).toBe(60_000);
    invalidateAccountState("u-redis-only");

    // Publie l'état dans Redis (comme le fait login / mutation).
    const published = await publishAccountStateInRedis("u-redis-only", {
      blocked: false,
      tokenVersion: 3,
    });
    expect(published).toBe(true);

    // Même avec Neon en panne, Redis tranche et 0 requête SQL n'est émise !
    const verdict = await evaluateSessionAuthority({
      tokenVersion: 3,
      userId: "u-redis-only",
    });
    expect(verdict).toBe("ok");
    expect(sqlQueries).toBe(0);

    // Une version périmée est refusée sans requête SQL.
    invalidateAccountState("u-redis-only");
    expect(
      await evaluateSessionAuthority({
        tokenVersion: 2,
        userId: "u-redis-only",
      })
    ).toBe("refused");
    expect(sqlQueries).toBe(0);

    delete process.env.REDIS_URL;
    delete process.env.TEST_WITH_REAL_DB;
  });
});
