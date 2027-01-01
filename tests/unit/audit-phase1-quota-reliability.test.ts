import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  estimateQuotaReservationTokens,
  estimateTranslationReservationTokens,
} from "@/lib/chat/quota-estimate";
import { parseBucketMultiResults, parseIpMultiResults } from "@/lib/ratelimit";

vi.mock("server-only", () => ({}));

const ROOT = path.resolve(import.meta.dirname, "../..");

describe("Phase 1 — BUG-02 : estimation haute réaliste de réservation", () => {
  it("calcule entrée estimée + maxOutputTokens plutôt qu'une réserve symbolique", () => {
    const reserve = estimateQuotaReservationTokens({
      messages: [{ parts: [{ text: "a".repeat(4000), type: "text" }] }],
      modelMaxOutput: 8192,
    });
    expect(reserve).toBe(1000 + 8192);
  });

  it("fait croître la réserve de traduction avec la taille du texte", () => {
    const shortReserve = estimateTranslationReservationTokens("Bonjour");
    const longReserve = estimateTranslationReservationTokens("x".repeat(4000));
    expect(shortReserve).toBeGreaterThanOrEqual(512);
    expect(longReserve).toBeGreaterThan(2500);
  });
});

describe("Phase 1 — BUG-13 : parsing positionnel MULTI Redis", () => {
  it("lit le compteur IP à la position 2 et jamais le retour d'EXPIRE (position 1)", () => {
    // [INCR user, EXPIRE user, INCR ip, EXPIRE ip]
    const parsedTuples = parseIpMultiResults(
      [
        [null, 12],
        [null, 1],
        [null, 250],
        [null, 0],
      ],
      true,
      true
    );
    expect(parsedTuples).toEqual({ ipCount: 250, userCount: 12 });

    const parsedFlat = parseIpMultiResults([5, 1, 201, 0], true, true);
    expect(parsedFlat).toEqual({ ipCount: 201, userCount: 5 });
  });

  it("lit le TTL réel à la position 2 dans [INCR, EXPIRE, TTL]", () => {
    expect(parseBucketMultiResults([42, 1, 789], 900)).toEqual({
      count: 42,
      ttl: 789,
    });
    expect(
      parseBucketMultiResults(
        [
          [null, 7],
          [null, 0],
          [null, 321],
        ],
        600
      )
    ).toEqual({ count: 7, ttl: 321 });
  });
});

describe("Phase 1 — BUG-03 : getMayQuotaStatus fail-closed", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("refuse (unavailable: true, exhausted: true) quand getWeeklyAiTokenUsage renvoie null", async () => {
    vi.doMock("@/lib/db/queries/chats", () => ({
      getWeeklyAiTokenUsage: vi.fn(async () => null),
    }));
    vi.doMock("@/lib/may/settings", () => ({
      getMaySettings: vi.fn(async () => ({ quotaAlertPercent: 80 })),
    }));
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: vi.fn(async () => ({
        select: () => ({
          from: () => ({
            where: async () => [{ total: 0 }],
          }),
        }),
      })),
    }));

    const { getMayQuotaStatus } = await import("@/lib/may/quota");
    const status = await getMayQuotaStatus({ tier: "pro", userId: "42" });
    expect(status.unavailable).toBe(true);
    expect(status.exhausted).toBe(true);
  });
});

describe("Phase 1 — BUG-04 : libération/réconciliation sur la semaine d'origine", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("transmet la semaine d'origine à travers la frontière lundi 00:00 UTC", async () => {
    const queries: Array<{ params: unknown[]; sql: string }> = [];
    const fakeClient = {
      unsafe: vi.fn(async (sql: string, params: unknown[]) => {
        queries.push({ params, sql });
        if (sql.includes("RETURNING tokens_used")) {
          return [{ tokens_used: 1000 }];
        }
        return [];
      }),
    };
    vi.doMock("@/lib/db/queries/connection", () => ({
      _rawClient: fakeClient,
      dbReady: vi.fn(async () => ({})),
      getHttpSql: undefined,
      getRawClient: () => fakeClient,
    }));

    const mod = await import("@/lib/db/queries/chats/messages-and-usage");
    // Dimanche 2026-12-27 23:59 UTC → semaine 2026-12-21
    vi.setSystemTime(new Date("2026-12-27T23:59:00.000Z"));
    const res = await mod.reserveWeeklyTokenUsage({
      limit: 50_000,
      reserveTokens: 1000,
      userId: "42",
    });
    expect(res.allowed).toBe(true);
    if (!res.allowed) return;
    expect(res.weekStart).toBe("2026-12-21");

    // Lundi 2026-12-28 00:01 UTC → nouvelle semaine 2026-12-28
    vi.setSystemTime(new Date("2026-12-28T00:01:00.000Z"));
    await mod.releaseWeeklyTokenUsage({
      reservedTokens: 1000,
      userId: "42",
      weekStart: res.weekStart,
    });

    const releaseCall = queries.find((q) =>
      q.sql.includes("UPDATE weekly_usage")
    );
    expect(releaseCall?.params[1]).toBe("2026-12-21");
  });
});

describe("Phase 1 — BUG-05b : planner Deep Research conserve les tokens sur JSON invalide", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("retourne les tokens consommés même quand JSON.parse échoue", async () => {
    vi.doMock("@/lib/ai/internal-models", () => ({
      getInternalModelId: vi.fn(async () => "mai-3-omni"),
    }));
    vi.doMock("@/lib/ai/providers", () => ({
      getLanguageModel: vi.fn(() => ({ id: "mock" })),
    }));
    vi.doMock("ai", () => ({
      streamText: vi.fn(() => ({
        fullStream: (async function* () {
          yield { text: "{json invalide", type: "text-delta" };
        })(),
        usage: Promise.resolve({
          inputTokens: 150,
          outputTokens: 350,
          totalTokens: 500,
        }),
      })),
    }));

    const { generateInitialResearchPlan } = await import(
      "@/lib/research/planner"
    );
    const result = await generateInitialResearchPlan({
      config: {
        description: "Configuration de test",
        estimatedTokens: 5000,
        label: "Test",
        maxAngles: 3,
        maxDurationMs: 60_000,
        maxFollowupRounds: 0,
        maxParallelRequests: 2,
        maxQueries: 5,
        maxSourcesRead: 5,
        maxTokensBudget: 20_000,
      },
      query: "Sujet de test",
      userId: "42",
    });

    expect(result.tokensUsed).toBe(500);
    expect(result.usage.totalTokens).toBe(500);
    expect(result.angles.length).toBeGreaterThan(0);
  });
});

describe("Phase 1 — BUG-01, BUG-07, BUG-08 : compteurs dédiés et RETURNING", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("deleteImageGeneration renvoie count=0 et success=false si rien n'a été supprimé", async () => {
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: vi.fn(async () => ({
        delete: () => ({
          where: () => ({
            returning: async () => [],
          }),
        }),
      })),
    }));

    const { deleteImageGeneration } = await import(
      "@/lib/db/queries/generations"
    );
    const res = await deleteImageGeneration({
      id: "00000000-0000-0000-0000-000000000000",
      userId: "42",
    });
    expect(res).toEqual({ count: 0, success: false });
  });

  it("confirmImageGenerationReservation signale confirmed=false quand 0 ligne est mise à jour", async () => {
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: vi.fn(async () => ({
        update: () => ({
          set: () => ({
            where: () => ({
              returning: async () => [],
            }),
          }),
        }),
      })),
    }));

    const { confirmImageGenerationReservation } = await import(
      "@/lib/db/queries/generations"
    );
    const res = await confirmImageGenerationReservation({
      imageUrl: "https://cdn.test/img.png",
      reservationId: "res-1",
      userId: "42",
    });
    expect(res).toEqual({ confirmed: false });
  });

  it("reserveDailyTranscriptionQuota refuse le dépassement cumulé sur le jour UTC", async () => {
    const fakeTx = {
      execute: vi.fn(async () => undefined),
      insert: () => ({
        values: () => ({
          onConflictDoUpdate: async () => undefined,
        }),
      }),
      select: () => ({
        from: () => ({
          where: async () => [{ secondsUsed: "550" }],
        }),
      }),
    };
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: vi.fn(async () => ({
        transaction: async (cb: (tx: typeof fakeTx) => Promise<unknown>) =>
          cb(fakeTx),
      })),
    }));

    const { reserveDailyTranscriptionQuota } = await import(
      "@/lib/db/queries/generations"
    );
    const denied = await reserveDailyTranscriptionQuota({
      dailyLimitMinutes: 10, // 600 s
      seconds: 60,
      userId: "42",
      userKeys: ["42", "a@b.fr"],
    });
    expect(denied.ok).toBe(false);
    expect(denied.usedSeconds).toBe(550);
    expect(denied.limitSeconds).toBe(600);
    // Vérifie le verrouillage trié (42 avant a@b.fr)
    expect(fakeTx.execute).toHaveBeenCalledTimes(2);
  });
});

describe("Phase 1 — BUG-09 & BUG-53d : reset de récompense formulaire sur la vraie table", () => {
  it("cible mai_daily_image_usage en UTC explicite et utilise des upserts pour mai/audio", async () => {
    const executed: string[] = [];
    const { applyQuotaReset } = await import("@/lib/forms/queries");
    const executor = {
      execute: async (query: { queryChunks?: unknown[] }) => {
        executed.push(JSON.stringify(query.queryChunks ?? query));
      },
    };

    await applyQuotaReset("42", "images", executor as never);
    await applyQuotaReset("42", "mai", executor as never);
    await applyQuotaReset("42", "audio", executor as never);

    expect(executed[0]).toContain("mai_daily_image_usage");
    expect(executed[0]).not.toContain("mprojects_daily_image_usage");
    expect(executed[0]).not.toContain("CURRENT_DATE");
    expect(executed[1]).toContain("INSERT INTO weekly_usage");
    expect(executed[2]).toContain("INSERT INTO weekly_speech_usage");
  });
});

describe("Phase 1 — BUG-10 : cron mai-search-alerts distingue 503 vs 429", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("diffère sans pauser ni notifier quand le contrôle quota répond 503", async () => {
    const pauseMock = vi.fn(async () => undefined);
    const deferMock = vi.fn(async () => undefined);
    const notifMock = vi.fn(async () => undefined);

    vi.doMock("@/lib/security/cron-auth", () => ({
      authorizeCronRequestAsync: vi.fn(async () => ({ ok: true })),
    }));
    vi.doMock("@/lib/db/queries/search-alerts", () => ({
      claimDueSearchAlerts: vi.fn(async () => [
        {
          frequency: "daily",
          id: "alert-1",
          lang: "fr",
          lastDigestHashes: [],
          lastDigestPreview: [],
          query: "ia",
          resultCount: 10,
          sources: ["web"],
          timezone: "Europe/Paris",
          userId: "42",
        },
      ]),
      deferSearchAlert: deferMock,
      pauseSearchAlertWithReason: pauseMock,
      recordSearchAlertRun: vi.fn(),
    }));
    vi.doMock("@/lib/db/queries/connection", () => ({
      getRawClient: () => null,
    }));
    vi.doMock("@/lib/chat/auth", () => ({
      enforceWeeklyTokenQuota: vi.fn(async () =>
        Response.json({ error: "unavailable" }, { status: 503 })
      ),
    }));
    vi.doMock("@/lib/db/queries/notifications", () => ({
      createNotification: notifMock,
    }));
    vi.doMock("@/lib/cron/schedule", () => ({
      planifierReveil: vi.fn(async () => ({ scheduled: true })),
    }));

    const { POST } = await import("@/app/api/cron/mai-search-alerts/route");
    const res = await POST(
      new Request("https://test.local/api/cron/mai-search-alerts", {
        method: "POST",
      })
    );
    const body = (await res.json()) as { deferred: number; paused: number };

    expect(body.deferred).toBe(1);
    expect(body.paused).toBe(0);
    expect(pauseMock).not.toHaveBeenCalled();
    expect(notifMock).not.toHaveBeenCalled();
    expect(deferMock).toHaveBeenCalledTimes(1);
  });
});

describe("Phase 1 — BUG-16 : outils Vibe fail-closed sur erreur DB", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("retourne [] sans mettre en cache lorsque la base échoue", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const dbMock = vi.fn(() => {
      throw new Error("db_down");
    });
    vi.doMock("@/lib/vibe/server/api/backend/config", () => ({
      getDb: dbMock,
    }));

    const { loadUserEnabledTools } = await import(
      "@/lib/vibe/server/api/backend/vibe-tools"
    );
    const first = await loadUserEnabledTools("999999");
    const second = await loadUserEnabledTools("999999");

    expect(first).toEqual([]);
    expect(second).toEqual([]);
    // Non mis en cache : deuxième appel retente bien la DB.
    expect(dbMock).toHaveBeenCalledTimes(2);
    expect(errSpy).toHaveBeenCalled();
  });
});

describe("Phase 1 — BUG-17 : notification uniquement après persistance et completed", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("n'envoie aucune notification sur aborted/failed et déduplique sur completed", async () => {
    const order: string[] = [];
    const createNotif = vi.fn(async () => {
      order.push("notify");
      return { id: "n1" };
    });
    const saveMsgs = vi.fn(async () => {
      order.push("save");
      return [];
    });

    vi.doMock("@/lib/db/queries", () => ({
      createNotification: createNotif,
      createStreamId: vi.fn(),
      deleteMessagesAfterMessageId: vi.fn(),
      recordTokenUsage: vi.fn(),
      saveMessages: saveMsgs,
      updateMessage: vi.fn(),
    }));

    const { persistStreamEnd } = await import("@/lib/chat/stream");
    const baseCtx = {
      id: "chat-1",
      isGhostMode: false,
      isToolApprovalFlow: false,
      uiMessages: [],
      userId: "42",
    } as never;
    const msg = [
      {
        id: "msg-a1",
        parts: [{ text: "Réponse valide", type: "text" }],
        role: "assistant",
      },
    ] as never;

    await persistStreamEnd(baseCtx, msg, { outcomeStatus: "aborted" });
    await persistStreamEnd(baseCtx, msg, { outcomeStatus: "failed" });
    expect(createNotif).not.toHaveBeenCalled();

    order.length = 0;
    await persistStreamEnd(baseCtx, msg, { outcomeStatus: "completed" });
    expect(order).toEqual(["save", "notify"]);
    expect(createNotif).toHaveBeenCalledWith(
      expect.objectContaining({
        dedupeKey: "chat-reply:chat-1:msg-a1",
      })
    );
  });
});

describe("Phase 1 — BUG-14 : migration 0162 additive et journalisée", () => {
  it("crée les tables manquantes de façon idempotente sans DROP", () => {
    const sql = readFileSync(
      path.join(
        ROOT,
        "lib/db/migrations/0162_quota_reliability_and_counters.sql"
      ),
      "utf8"
    );
    const journal = JSON.parse(
      readFileSync(
        path.join(ROOT, "lib/db/migrations/meta/_journal.json"),
        "utf8"
      )
    ) as { entries: Array<{ tag: string; when: number }> };

    expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN)\b/i);
    for (const table of [
      "mai_daily_image_usage",
      "daily_transcription_usage",
      "quota_reconciliation_queue",
      "tier_change_outbox",
      "weekly_usage",
      "cloud_storage_usage",
      "cloud_files",
      "subscription_codes",
      "subscription_code_redemptions",
      "user_quota_boosts",
    ]) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`);
    }
    const entryIndex = journal.entries.findIndex(
      (e) => e.tag === "0162_quota_reliability_and_counters"
    );
    expect(entryIndex).toBeGreaterThanOrEqual(0);
    // Vérifie que la migration est bien insérée avec un `when` strictement
    // croissant (et reste valide quand des migrations additives suivent).
    for (let i = 1; i < journal.entries.length; i += 1) {
      expect(journal.entries[i].when).toBeGreaterThan(
        journal.entries[i - 1].when
      );
    }
  });
});
