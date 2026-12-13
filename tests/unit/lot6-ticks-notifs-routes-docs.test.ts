import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const ROOT = path.resolve(import.meta.dirname, "..", "..");

describe("Lot 6 (I-03) — Tick Planning : deadline, concurrence bornée et reliquat QStash", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exécute en concurrence bornée (<= 3), s'arrête avant deadline, libère le claim et replanifie le reliquat", {
    // Import à froid de executor.ts sous contention parallèle de démarrage.
    timeout: 60_000,
  }, async () => {
    const items = Array.from({ length: 5 }, (_, idx) => ({
      agentId: null,
      chatId: `chat-${idx}`,
      createdAt: new Date(),
      dayOfMonth: null,
      dayOfWeek: null,
      executedAt: null,
      hour: null,
      id: `sched-${idx}`,
      lastError: null,
      minute: null,
      modelId: "openai/gpt-4o-mini",
      monthlyPolicy: null,
      prompt: "Bonjour",
      recurrence: "none",
      resultChatId: null,
      scheduledAt: new Date(Date.now() - 10_000),
      skillId: null,
      status: "pending",
      temperature: null,
      timezone: "UTC",
      title: `Tâche ${idx}`,
      toolMode: "none",
      updatedAt: new Date(),
      userId: "user-1",
      cloudFileUrls: [],
    }));

    const releasedIds: string[] = [];
    const claimedIds = new Set<string>();
    const planifierReveilMock = vi.fn(async () => ({
      messageId: "msg-overflow-1",
      scheduled: true as const,
    }));

    vi.doMock("@/lib/cron/schedule", () => ({
      planifierReveil: planifierReveilMock,
    }));

    vi.doMock("@/lib/cron/wake-observer", () => ({
      observeWakeScheduleResult: vi.fn((r) => ({ wakeScheduled: r.scheduled })),
    }));

    let inFlight = 0;
    let maxInFlight = 0;

    vi.doMock("@/lib/db/users", () => ({
      getPersistedTier: vi.fn(async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        // Pause suffisante pour déclencher le dépassement de budget à 1 s
        await new Promise((r) => setTimeout(r, 450));
        inFlight -= 1;
        return { ok: false, reason: "unavailable" as const };
      }),
    }));

    vi.doMock("@/lib/db/queries", () => ({
      claimScheduledMessage: vi.fn(async ({ id }: { id: string }) => {
        if (claimedIds.has(id)) return null;
        claimedIds.add(id);
        return items.find((i) => i.id === id) ?? null;
      }),
      createNotification: vi.fn(async () => null),
      getAgentById: vi.fn(async () => null),
      getChatById: vi.fn(async () => null),
      getChatSecurity: vi.fn(async () => null),
      getDueScheduledMessages: vi.fn(async () => items),
      getMessagesByChatId: vi.fn(async () => []),
      getPluginInstallationsByUserId: vi.fn(async () => []),
      getSkillById: vi.fn(async () => null),
      getWeeklyAiTokenUsage: vi.fn(async () => 0),
      recordTokenUsage: vi.fn(async () => undefined),
      releaseScheduledMessageClaim: vi.fn(async ({ id }: { id: string }) => {
        releasedIds.push(id);
        claimedIds.delete(id);
      }),
      rescheduleRecurringMessage: vi.fn(async () => undefined),
      saveChat: vi.fn(async () => undefined),
      saveMessages: vi.fn(async () => undefined),
      setScheduledMessageStatus: vi.fn(async () => undefined),
    }));

    const { runPlanningTick } = await import("@/lib/planning/executor");
    const report = await runPlanningTick({
      budgetMs: 1000,
      concurrency: 2,
      deadlineBufferMs: 650,
    });

    expect(maxInFlight).toBeLessThanOrEqual(2);
    expect(report.stoppedEarly).toBe(true);
    expect(report.remainingCount).toBeGreaterThan(0);
    expect(planifierReveilMock).toHaveBeenCalledWith(
      expect.objectContaining({
        route: "/api/cron/planning",
      })
    );
    expect(report.wakeScheduled).toBe(true);
  });
});

describe("Lot 6 (C-10) — Réplication notifications Vibe : convergence lu & caps/catch visibles", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("synchronise l'état lu Vibe -> mAI en lecture seule sur Vibe et trace les plafonds / erreurs", async () => {
    const sqlStatements: string[] = [];
    const markedReadCalls: unknown[] = [];

    vi.doMock("@/lib/db/users", () => ({
      resolveUserIdByEmail: vi.fn(async () => "user-host-1"),
    }));

    vi.doMock("@/lib/db/queries/notifications", () => ({
      listHostEmailsWithUnreadNotifications: vi.fn(async () => [
        "alice@example.com",
      ]),
      listUnreadReplicatedSourceIds: vi.fn(async () => ["vibe-notif-10"]),
      markReplicatedNotificationsRead: vi.fn(async (args) => {
        markedReadCalls.push(args);
        return args.sourceIds.length;
      }),
      replicateNotificationsBatch: vi.fn(async () => 0),
    }));

    vi.doMock("@/lib/vibe/server/db", () => ({
      vibeSql: () => {
        const sqlFn = async (strings: TemplateStringsArray) => {
          const text = strings.join(" ");
          sqlStatements.push(text);
          // 1ère requête : non lues sur Vibe -> aucune (100 atteinte testée en dessous)
          if (text.includes("AND NOT n.is_read")) {
            return [];
          }
          // 2ème requête : notifications déjà lues dans Vibe correspondant à sourceId hôte
          if (text.includes("AND n.is_read = TRUE")) {
            return [{ id: "vibe-notif-10" }];
          }
          return [];
        };
        return sqlFn;
      },
    }));

    const { listVibeRecipients, replicateVibeNotifications } = await import(
      "@/lib/notifications/replication"
    );

    const recipients = await listVibeRecipients();
    expect(recipients).toContain("alice@example.com");

    const replicated = await replicateVibeNotifications("alice@example.com");
    expect(replicated).toBe(0);
    expect(markedReadCalls).toEqual([
      {
        origin: "vibe",
        sourceIds: ["vibe-notif-10"],
        userId: "user-host-1",
      },
    ]);

    // Aucune écriture SQL vers les tables Vibe
    for (const stmt of sqlStatements) {
      expect(stmt.toUpperCase()).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/);
    }
  });

  it("émet un warning explicite lorsque le plafond 100/compte est atteint et propage l'erreur SQL", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    vi.doMock("@/lib/db/users", () => ({
      resolveUserIdByEmail: vi.fn(async () => "user-host-2"),
    }));
    const batchMock = vi.fn(async () => 100);
    vi.doMock("@/lib/db/queries/notifications", () => ({
      listHostEmailsWithUnreadNotifications: vi.fn(async () => []),
      listUnreadReplicatedSourceIds: vi.fn(async () => []),
      markReplicatedNotificationsRead: vi.fn(async () => 0),
      replicateNotificationsBatch: batchMock,
    }));

    let shouldThrow = false;
    vi.doMock("@/lib/vibe/server/db", () => ({
      vibeSql: () => async () => {
        if (shouldThrow) {
          throw new Error("vibe db error");
        }
        return Array.from({ length: 100 }, (_, i) => ({
          created_at: new Date().toISOString(),
          id: i + 1,
          message: `Msg ${i}`,
          post_id: null,
          type: "like",
        }));
      },
    }));

    const { replicateVibeNotifications } = await import(
      "@/lib/notifications/replication"
    );
    const count = await replicateVibeNotifications("bob@example.com");
    expect(count).toBe(100);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("notifications_replication_cap_reached")
    );

    shouldThrow = true;
    await expect(
      replicateVibeNotifications("bob@example.com")
    ).rejects.toThrow();
    expect(errSpy).toHaveBeenCalledWith(
      expect.stringContaining("notifications_replication_query_failed")
    );
  });
});

describe("Lot 6 (I-10, I-08) — Routes API propres et documentation alignée", () => {
  it("I-10 : les routes mortes sont supprimées et les alias publics maintenus exportent GET", async () => {
    expect(
      existsSync(path.join(ROOT, "app/(chat)/api/suggestions/route.ts"))
    ).toBe(false);
    expect(
      existsSync(path.join(ROOT, "app/(chat)/api/site/ollama/chat/route.ts"))
    ).toBe(false);
    expect(
      existsSync(path.join(ROOT, "app/(chat)/api/site/ollama/status/route.ts"))
    ).toBe(false);

    const imageAlias = readFileSync(
      path.join(ROOT, "app/(chat)/api/models/image/route.ts"),
      "utf8"
    );
    const audioAlias = readFileSync(
      path.join(ROOT, "app/(chat)/api/models/audio/route.ts"),
      "utf8"
    );
    expect(imageAlias).toContain('export { GET } from "../images/route"');
    expect(audioAlias).toContain('export { GET } from "../speech/route"');

    const { apiEndpoints } = await import("@/lib/client/api-endpoints");
    expect(apiEndpoints.audioModels()).toBe("/api/models/audio");
  });

  it("I-08 : AI_AGENTS_API, BACKEND_API, README et docs/1-web/README reflètent le code réel", () => {
    const aiAgentsApi = readFileSync(
      path.join(ROOT, "docs/1-web/AI_AGENTS_API.md"),
      "utf8"
    );
    expect(aiAgentsApi).toContain("10 000 000");
    expect(aiAgentsApi).toContain("30 000 000");
    expect(aiAgentsApi).toContain("5 images");
    expect(aiAgentsApi).toContain("10 Gio");
    expect(aiAgentsApi).toContain("21474836480");
    expect(aiAgentsApi).not.toContain(".web.val.run");

    const backendApi = readFileSync(
      path.join(ROOT, "docs/1-web/BACKEND_API.md"),
      "utf8"
    );
    expect(backendApi).not.toContain("MAI_API_URL est supprimée");
    expect(backendApi).toContain(
      "app/(chat)/api/site/backend/[...path]/route.ts"
    );
    expect(backendApi).toContain("GET /api/models/image");
    expect(backendApi).toContain("GET /api/models/audio");

    const webReadme = readFileSync(
      path.join(ROOT, "docs/1-web/README.md"),
      "utf8"
    );
    expect(webReadme).toContain("cinq ticks");
    expect(webReadme).not.toContain("six ticks");
    expect(webReadme).not.toContain("lib/cron/lazy.ts");

    const rootReadme = readFileSync(path.join(ROOT, "README.md"), "utf8");
    // Depuis le bump 0.9.8, le README ne porte plus de numéro en dur : la
    // version est synchronisée depuis les package.json par admin-versions.ts.
    // Le contrat gardé ici est la mention de cette source dynamique.
    expect(rootReadme).toContain("synchronisée dynamiquement");
    expect(rootReadme).toContain("scripts/admin-versions.ts");
    expect(rootReadme).not.toMatch(/Version : \*\*\d+\.\d+\.\d+\*\*/);
  });
});
