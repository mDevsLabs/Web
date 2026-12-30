import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatModel } from "@/lib/ai/models";

vi.mock("server-only", () => ({}));

describe("Lot 1 — C-01 : Planning (modèle retiré, tier abaissé, quota illisible, reasoning)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolvePlanningModel refuse un modèle retiré ou réservé après rétrogradation Free et choisit un repli explicite", {
    timeout: 30_000,
  }, async () => {
    const { resolvePlanningModel } = await import("@/lib/planning/generation");

    const freeCatalog: ChatModel[] = [
      {
        description: "Omni 3",
        id: "mai-3-omni",
        isFree: true,
        name: "mAI-3-Omni",
        provider: "mdevslabs",
      },
      {
        description: "Omni 2.5",
        id: "mai-2.5-omni",
        isFree: true,
        name: "mAI-2.5-Omni",
        provider: "mdevslabs",
      },
    ];

    // Modèle payant absent du catalogue Free -> repli visible
    const downgraded = resolvePlanningModel({
      catalogModels: freeCatalog,
      requestedModel: "anthropic/claude-4.5-sonnet",
      tier: "free",
    });
    expect(downgraded.effectiveModel).toBe("mai-3-omni");
    expect(downgraded.fallbackFromModel).toBe("anthropic/claude-4.5-sonnet");

    // Modèle retiré du catalogue
    const removed = resolvePlanningModel({
      catalogModels: freeCatalog,
      requestedModel: "vendor/retired-model",
      tier: "pro",
    });
    expect(removed.effectiveModel).toBe("mai-3-omni");
    expect(removed.fallbackFromModel).toBe("vendor/retired-model");

    // Modèle marqué isFree: false sur forfait Free -> refusé même s'il figurait dans la liste
    const paidEntryInList = resolvePlanningModel({
      catalogModels: [
        ...freeCatalog,
        {
          description: "Opal",
          id: "mai-3-opal",
          isFree: false,
          name: "mAI-3-Opal",
          provider: "mdevslabs",
        },
      ],
      requestedModel: "mai-3-opal",
      tier: "free",
    });
    expect(paidEntryInList.effectiveModel).toBe("mai-3-omni");
    expect(paidEntryInList.fallbackFromModel).toBe("mai-3-opal");
  });

  it("diffère l'exécution planifiée en fail-closed si le tier ou l'usage est illisible en base", {
    timeout: 30_000,
  }, async () => {
    const claimScheduledMessage = vi.fn(async () => ({
      agentId: null,
      chatId: null,
      cloudFileUrls: [],
      createMode: "new_chat",
      customInstructions: null,
      enabledTools: [],
      id: "sched-1",
      modelId: "mai-2-mini",
      prompt: "Bonjour",
      recurrence: "none",
      scheduledAt: new Date(),
      temperature: null,
      title: "Test",
      toolMode: "none",
      userId: "user-1",
    }));
    const releaseScheduledMessageClaim = vi.fn(async () => undefined);
    const getPersistedTier = vi.fn(async () => ({
      ok: false as const,
      reason: "unavailable" as const,
    }));
    const getWeeklyAiTokenUsage = vi.fn(async () => null);
    const generateText = vi.fn();

    vi.doMock("ai", async (importOriginal) => {
      const actual = await importOriginal<typeof import("ai")>();
      return { ...actual, generateText };
    });
    vi.doMock("@/lib/db/users", () => ({ getPersistedTier }));
    vi.doMock("@/lib/db/queries", () => ({
      claimScheduledMessage,
      createNotification: vi.fn(async () => undefined),
      getAgentById: vi.fn(async () => null),
      getChatById: vi.fn(async () => null),
      getChatSecurity: vi.fn(async () => null),
      getMessagesByChatId: vi.fn(async () => []),
      getPluginInstallationsByUserId: vi.fn(async () => []),
      getSkillById: vi.fn(async () => null),
      getWeeklyAiTokenUsage,
      recordTokenUsage: vi.fn(async () => ({ ok: true as const })),
      releaseScheduledMessageClaim,
      releaseWeeklyTokenUsage: vi.fn(async () => undefined),
      rescheduleRecurringMessage: vi.fn(async () => undefined),
      reserveWeeklyTokenUsage: vi.fn(async () => ({ allowed: null })),
      saveChat: vi.fn(async () => undefined),
      saveMessages: vi.fn(async () => undefined),
      setScheduledMessageStatus: vi.fn(async () => undefined),
    }));

    const { executeScheduledMessage } = await import("@/lib/planning/executor");
    const res1 = await executeScheduledMessage("sched-1");
    expect(res1).toEqual({ deferred: true, status: "quota_unavailable" });
    expect(releaseScheduledMessageClaim).toHaveBeenCalledTimes(1);
    expect(generateText).not.toHaveBeenCalled();

    // Tier lisible mais usage illisible (null) -> diffère aussi en fail-closed
    getPersistedTier.mockResolvedValueOnce({
      ok: true as const,
      tier: "free" as const,
    } as never);
    const res2 = await executeScheduledMessage("sched-1");
    expect(res2).toEqual({ deferred: true, status: "quota_unavailable" });
    expect(releaseScheduledMessageClaim).toHaveBeenCalledTimes(2);
    expect(generateText).not.toHaveBeenCalled();
  });

  it("notifie le repli de modèle et comptabilise les tokens de reasoning via resolveBillableTotal", {
    timeout: 30_000,
  }, async () => {
    const createNotification = vi.fn(async () => undefined);
    const recordTokenUsage = vi.fn(async () => undefined);
    const getLanguageModel = vi.fn((modelId: string) => ({ modelId }));

    vi.doMock("ai", async (importOriginal) => {
      const actual = await importOriginal<typeof import("ai")>();
      return {
        ...actual,
        generateText: vi.fn(async () => ({
          steps: [],
          text: "Réponse planifiée complète.",
          totalUsage: {
            inputTokens: 120,
            outputTokenDetails: { reasoningTokens: 300 },
            outputTokens: 380,
            totalTokens: 500,
          },
          usage: {
            inputTokens: 120,
            outputTokenDetails: { reasoningTokens: 300 },
            outputTokens: 380,
            totalTokens: 500,
          },
        })),
      };
    });
    vi.doMock("@/lib/ai/models.server", () => ({
      fetchModelsForUser: vi.fn(async () => [
        {
          description: "Mini",
          id: "mai-2-mini",
          isFree: true,
          name: "mAI-2-Mini",
          provider: "mdevslabs",
          supported_parameters: ["tools"],
        },
      ]),
    }));
    vi.doMock("@/lib/ai/providers", () => ({
      getLanguageModel,
      resolveTierCompatibleModelId: (id: string) => id,
    }));
    vi.doMock("@/lib/db/api-keys", () => ({
      getUserApiKey: vi.fn(async () => null),
    }));
    vi.doMock("@/lib/db/users", () => ({
      getPersistedTier: vi.fn(async () => ({ ok: true, tier: "free" })),
    }));
    vi.doMock("@/lib/db/queries/chats", () => ({
      getWeeklyAiTokenUsage: vi.fn(async () => 0),
      releaseWeeklyTokenUsage: vi.fn(async () => undefined),
      reserveWeeklyTokenUsage: vi.fn(async () => ({
        allowed: true as const,
        reservedTokens: 8192,
        used: 8192,
        weekStart: "2026-12-07",
      })),
    }));
    vi.doMock("@/lib/db/queries", () => ({
      claimScheduledMessage: vi.fn(async () => ({
        agentId: null,
        chatId: null,
        cloudFileUrls: [],
        createMode: "new_chat",
        customInstructions: null,
        enabledTools: [],
        id: "sched-2",
        modelId: "anthropic/claude-opus-4",
        prompt: "Analyse",
        recurrence: "none",
        scheduledAt: new Date("2026-12-10T12:00:00Z"),
        temperature: null,
        title: "Rapport",
        toolMode: "none",
        userId: "user-free",
      })),
      createNotification,
      getAgentById: vi.fn(async () => null),
      getChatById: vi.fn(async () => null),
      getChatSecurity: vi.fn(async () => null),
      getMessagesByChatId: vi.fn(async () => []),
      getPluginInstallationsByUserId: vi.fn(async () => []),
      getSkillById: vi.fn(async () => null),
      getWeeklyAiTokenUsage: vi.fn(async () => 0),
      recordTokenUsage,
      releaseScheduledMessageClaim: vi.fn(async () => undefined),
      releaseWeeklyTokenUsage: vi.fn(async () => undefined),
      rescheduleRecurringMessage: vi.fn(async () => undefined),
      reserveWeeklyTokenUsage: vi.fn(async () => ({
        allowed: true as const,
        reservedTokens: 8192,
        used: 8192,
        weekStart: "2026-12-07",
      })),
      saveChat: vi.fn(async () => undefined),
      saveMessages: vi.fn(async () => undefined),
      setScheduledMessageStatus: vi.fn(async () => undefined),
    }));

    const { executeScheduledMessage } = await import("@/lib/planning/executor");
    const res = await executeScheduledMessage("sched-2");

    expect(res).toMatchObject({
      effectiveModel: "mai-2-mini",
      fallbackFromModel: "anthropic/claude-opus-4",
      status: "completed",
      success: true,
    });
    expect(getLanguageModel).toHaveBeenCalledWith(
      "mai-2-mini",
      expect.objectContaining({ userId: "user-free" })
    );
    expect(createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Modèle de planification remplacé",
        userId: "user-free",
      })
    );
    expect(recordTokenUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        inputTokens: 120,
        model: "mai-2-mini",
        outputTokens: 380,
        reasoningTokens: 300,
        totalTokens: 500,
        userId: "user-free",
      })
    );
  });
});

describe("Lot 1 — C-02 : Titres bornés à 12s, tier validé et usage décompté", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("interrompt un appel titre bloqué au-delà de 12 s via AbortSignal et rend le repli texte", async () => {
    vi.useFakeTimers();
    const { generateConversationTitleWithModel, TITLE_GENERATION_TIMEOUT_MS } =
      await import("@/lib/ai/title-generator");
    expect(TITLE_GENERATION_TIMEOUT_MS).toBe(12_000);

    const promise = generateConversationTitleWithModel({
      assistantText: "",
      generate: (({ abortSignal }: { abortSignal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          abortSignal?.addEventListener("abort", () => {
            reject(new Error("aborted_by_timeout"));
          });
        })) as never,
      instructions: "title",
      modelId: "mai-2-mini",
      resolveModel: (id) => ({ modelId: id }) as never,
      userText: "Mon sujet urgent",
    });

    // Deux tentatives potentielles (primaire + mai-2.5-omni), chacune bornée à 12s
    await vi.advanceTimersByTimeAsync(12_050);
    await vi.advanceTimersByTimeAsync(12_050);

    const title = await promise;
    expect(title).toBe("Mon sujet urgent");
  });

  it("enregistre l'usage de génération de titre dans weekly_usage via recordTokenUsage", async () => {
    const recordTokenUsage = vi.fn(async () => undefined);
    const getTitleModel = vi.fn(() => ({ modelId: "mai-2-mini" }));

    vi.doMock("next/headers", () => ({ cookies: vi.fn(async () => ({})) }));
    vi.doMock("@/app/(auth)/auth", () => ({ auth: vi.fn(async () => null) }));
    vi.doMock("@/lib/auth/session", () => ({
      getMaiSessionToken: vi.fn(async () => "tok"),
      getMaiUser: vi.fn(async () => ({
        email: "free@example.com",
        id: "user-free",
        limit: 20_000_000,
        tier: "Free",
        tokensUsed: 0,
        username: "free",
      })),
    }));
    vi.doMock("@/lib/chat/auth", () => ({
      resolveEffectiveUserTier: vi.fn(async () => ({
        ok: true,
        tier: "free",
      })),
    }));
    vi.doMock("@/lib/db/api-keys", () => ({
      getUserApiKey: vi.fn(async () => null),
    }));
    vi.doMock("@/lib/db/queries", () => ({
      deleteMessagesByChatIdAfterTimestamp: vi.fn(),
      getChatById: vi.fn(),
      getMessageById: vi.fn(),
      getWeeklyAiTokenUsage: vi.fn(async () => 100),
      recordTokenUsage,
      updateChatVisibilityById: vi.fn(),
    }));
    vi.doMock("@/lib/ai/providers", () => ({
      getLanguageModel: vi.fn((id: string) => ({ modelId: id })),
      getTitleModel,
      resolveTierCompatibleModelId: vi.fn(() => "mai-2-mini"),
    }));
    vi.doMock("ai", () => ({
      generateText: vi.fn(async () => ({
        text: "Titre synthétique",
        usage: {
          inputTokens: 40,
          outputTokenDetails: { reasoningTokens: 10 },
          outputTokens: 20,
          totalTokens: 60,
        },
      })),
    }));

    const { generateTitleFromConversation } = await import(
      "@/app/(chat)/actions"
    );
    const title = await generateTitleFromConversation({
      assistantText: "Réponse",
      modelId: "anthropic/claude-opus-4",
      sessionToken: "tok",
      userId: "user-free",
      userText: "Question",
    });

    expect(title).toBe("Titre synthétique");
    expect(getTitleModel).toHaveBeenCalledWith(
      expect.objectContaining({ tier: "free", userId: "user-free" })
    );
    expect(recordTokenUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        inputTokens: 40,
        model: "mai-2-mini",
        outputTokens: 20,
        reasoningTokens: 10,
        totalTokens: 60,
        userId: "user-free",
      })
    );
  });
});

describe("Lot 1 — C-03 : Timeout OpenRouter 120s sans couper un flux actif", () => {
  beforeEach(() => {
    vi.doUnmock("ai");
    vi.doUnmock("@/lib/ai/providers");
    vi.resetModules();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("interrompt un provider muet à 120 s (TECHNICAL_TIMEOUTS_MS.modelCall)", async () => {
    vi.useFakeTimers();
    const { fetchWithModelCallTimeout } = await import("@/lib/ai/providers");
    const { TECHNICAL_TIMEOUTS_MS } = await import(
      "@/lib/plans/tier-capabilities"
    );
    expect(TECHNICAL_TIMEOUTS_MS.modelCall).toBe(120_000);

    const silentFetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new Error("aborted"));
          });
        })
    );

    const reqPromise = fetchWithModelCallTimeout(
      "https://openrouter.ai/api/v1/chat/completions",
      {},
      { fetchFn: silentFetch as unknown as typeof fetch }
    );
    const caught = reqPromise.catch((err: unknown) => err);

    await vi.advanceTimersByTimeAsync(120_001);
    const err = await caught;
    expect(err).toBeInstanceOf(DOMException);
    expect((err as DOMException).name).toBe("TimeoutError");
  });

  it("laisse un flux streaming actif dépasser 120 s sans coupure prématurée", async () => {
    vi.useFakeTimers();
    const { fetchWithModelCallTimeout } = await import("@/lib/ai/providers");

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        setTimeout(() => {
          controller.enqueue(encoder.encode('data: {"a":1}\n\n'));
        }, 70_000);
        setTimeout(() => {
          controller.enqueue(encoder.encode('data: {"a":2}\n\n'));
        }, 140_000);
        setTimeout(() => {
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        }, 190_000);
      },
    });

    const activeFetch = vi.fn(
      async () =>
        new Response(stream, {
          headers: { "content-type": "text/event-stream" },
          status: 200,
        })
    );

    const res = await fetchWithModelCallTimeout(
      "https://openrouter.ai/api/v1/chat/completions",
      {},
      { fetchFn: activeFetch as unknown as typeof fetch, timeoutMs: 100_000 }
    );

    const readAll = res.text();
    await vi.advanceTimersByTimeAsync(200_000);
    const body = await readAll;
    expect(body).toContain("data: [DONE]");
  });
});

describe("Lot 1 — C-04 : QStash wakeScheduled et alerte observabilité", () => {
  const ORIG_CRON = process.env.CRON_EVENT_DRIVEN;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    if (ORIG_CRON === undefined) {
      delete process.env.CRON_EVENT_DRIVEN;
    } else {
      process.env.CRON_EVENT_DRIVEN = ORIG_CRON;
    }
    vi.restoreAllMocks();
  });

  it("expose wakeScheduled:false et logue une erreur unique quand CRON_EVENT_DRIVEN=on échoue", async () => {
    process.env.CRON_EVENT_DRIVEN = "on";
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    vi.doMock("@/lib/auth/require-user", () => ({
      requireUser: async () => ({
        user: { email: "a@b.fr", id: "u1", tier: "Pro", username: "a" },
        userId: "u1",
      }),
    }));
    vi.doMock("@/lib/cron/schedule", () => ({
      planifierReveil: vi.fn(async () => ({
        reason: "missing_config" as const,
        scheduled: false as const,
      })),
    }));
    vi.doMock("@/lib/db/queries", () => ({
      createScheduledMessage: vi.fn(async () => ({
        id: "plan-1",
        scheduledAt: new Date("2030-01-01T10:00:00Z"),
        status: "pending",
      })),
      getAgentById: vi.fn(async () => null),
      getScheduledMessagesByUserId: vi.fn(async () => []),
    }));

    const { POST } = await import("@/app/(chat)/api/planning/route");
    const response = await POST(
      new Request("https://mai.example.com/api/planning", {
        body: JSON.stringify({
          prompt: "Ping",
          scheduledAt: new Date("2030-01-01T10:00:00Z").toISOString(),
          title: "Ping",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );

    expect(response.status).toBe(201);
    const payload = await response.json();
    expect(payload.wakeScheduled).toBe(false);
    expect(payload.wakeReason).toBe("missing_config");
    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(String(errSpy.mock.calls[0]?.[0])).toContain(
      "cron_wake_unscheduled"
    );
  });
});

describe("Lot 1 — I-02 : Scheduler Agent résout sur Neon sans FALLBACK_MODELS", () => {
  beforeEach(() => {
    vi.doUnmock("ai");
    vi.doUnmock("@/lib/ai/providers");
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("refuse fermement et notifie l'utilisateur si le modèle du schedule n'est plus autorisé dans le catalogue Neon", {
    timeout: 30_000,
  }, async () => {
    const createNotification = vi.fn(async () => undefined);
    const createAgentRun = vi.fn();

    vi.doMock("@/lib/agent/flags", () => ({
      getAgentFlags: () => ({
        "agent.approvals": true,
        "agent.enabled": true,
        "agent.mcp": false,
        "agent.plugins": false,
      }),
    }));
    vi.doMock("@/lib/db/users", () => ({
      getPersistedTier: vi.fn(async () => ({ ok: true, tier: "plus" })),
    }));
    vi.doMock("@/lib/db/api-keys", () => ({
      getUserApiKey: vi.fn(async () => null),
    }));
    vi.doMock("@/lib/ai/models.server", () => ({
      fetchModelsForUser: vi.fn(async () => [
        {
          description: "Mini",
          id: "mai-2-mini",
          isFree: true,
          name: "mAI-2-Mini",
          provider: "mdevslabs",
          supported_parameters: ["tools"],
        },
      ]),
    }));
    vi.doMock("@/lib/agent/settings", () => ({
      loadAgentSettings: vi.fn(async () => null),
      toToolCategories: () => [],
    }));
    vi.doMock("@/lib/db/agent-queries", () => ({
      claimAgentRunExecution: vi.fn(),
      createAgentRun,
      getActiveAgentRunByChatId: vi.fn(async () => null),
      getAgentRunById: vi.fn(async () => null),
      releaseAgentRunExecution: vi.fn(),
      updateAgentRunStatus: vi.fn(),
    }));
    vi.doMock("@/lib/db/agent-foundation-queries", () => ({
      startOccurrence: vi.fn(),
    }));
    vi.doMock("@/lib/db/queries", () => ({
      createNotification,
      getAgentById: vi.fn(async () => null),
      getChatById: vi.fn(async () => ({
        id: "chat-sched-1",
        userId: "user-plus",
      })),
      getChatSecurity: vi.fn(async () => null),
      getMcpServersByUserId: vi.fn(async () => []),
      getMessagesByChatId: vi.fn(async () => []),
      getSkillById: vi.fn(async () => null),
      getWeeklyAiTokenUsage: vi.fn(async () => 0),
      saveChat: vi.fn(),
      saveMessages: vi.fn(),
    }));

    const { executeScheduledRun } = await import(
      "@/lib/agent/scheduler/execute"
    );
    const res = await executeScheduledRun({
      occurrence: null,
      schedule: {
        agentId: null,
        config: {
          autonomy: "standard",
          enabledCategories: null,
          reasoningLevel: "medium",
        },
        createdAt: new Date(),
        deletedAt: null,
        id: "sched-agent-1",
        instructions: "Fais une veille",
        lastError: null,
        lastRunAt: null,
        modelId: "mai-2.5-opal",
        nextDueAt: new Date(),
        projectId: null,
        revision: 1,
        rule: { kind: "once" },
        status: "active",
        timezone: "Europe/Paris",
        title: "Veille quotidienne",
        updatedAt: new Date(),
        userId: "user-plus",
      },
    });

    expect(res.outcome).toBe("no_tools");
    expect(createAgentRun).not.toHaveBeenCalled();
    expect(createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Tâche Agent planifiée refusée",
        type: "agent_run_failed",
        userId: "user-plus",
      })
    );
  });
});
