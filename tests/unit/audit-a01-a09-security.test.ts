import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// ── Mocks partagés pour A-01 / A-04 / A-06 / A-09 ──
const hoisted = vi.hoisted(() => ({
  botIdResult: { isBot: false } as { isBot: boolean },
  checkKeyedRateLimit: vi.fn(async (..._args: unknown[]) => ({
    allowed: true,
    retryAfterSeconds: 0,
  })),
  fetchOpenRouter: vi.fn(),
  getInternalModelId: vi.fn(
    async (..._args: unknown[]) => "primary/model:free"
  ),
  getSessionIdentityStrict: vi.fn(async () => ({
    userId: "1",
  })),
  neonRows: vi.fn(
    async (_strings: TemplateStringsArray, ..._values: unknown[]) =>
      [] as Record<string, unknown>[]
  ),
  rateLimitShared: vi.fn(async (..._args: unknown[]) => true),
  requireChatModel: vi.fn(),
  reserveWeeklyTokens: vi.fn(async (..._args: unknown[]) => ({
    ok: true,
    used: 300,
  })),
  sendHtmlEmail: vi.fn(async (..._args: unknown[]) => true),
  settleWeeklyTokens: vi.fn(async (..._args: unknown[]) => undefined),
  sqlCalls: [] as Array<{ query: string; values: unknown[] }>,
  sqlHandler: vi.fn(
    async (_query: string, _values: unknown[]) =>
      [] as Record<string, unknown>[]
  ),
  streamText: vi.fn(),
  txCalls: [] as Array<{ query: string; values: unknown[] }>,
  txCommitted: false,
}));

vi.mock("botid/server", () => ({
  checkBotId: vi.fn(async () => hoisted.botIdResult),
}));

vi.mock("@/lib/ratelimit", () => ({
  checkKeyedRateLimit: (...args: unknown[]) =>
    hoisted.checkKeyedRateLimit(...(args as [])),
}));

vi.mock("@/lib/ai/internal-models", () => ({
  getInternalModelId: (...args: unknown[]) =>
    hoisted.getInternalModelId(...(args as [])),
}));

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    streamText: (...args: unknown[]) => hoisted.streamText(...(args as [])),
  };
});

vi.mock("@neondatabase/serverless", () => ({
  neon: () => hoisted.neonRows,
}));

vi.mock("@/lib/site/session-auth", () => ({
  getSessionIdentityStrict: () => hoisted.getSessionIdentityStrict(),
}));

vi.mock("@/lib/auth/admin-policy", () => ({
  isAdminUser: () => true,
}));

vi.mock("@/lib/site/email", () => ({
  sendHtmlEmail: (...args: unknown[]) => hoisted.sendHtmlEmail(...(args as [])),
}));

vi.mock("@/lib/auth/account-state", () => ({
  bumpAccountTokenVersion: vi.fn(async () => undefined),
}));

vi.mock("@/lib/code/cli-session-service", () => ({
  revokeAllCliSessionsAfterAccountChange: vi.fn(async () => undefined),
}));

vi.mock("@/lib/vibe/server/api/backend/openrouter-fetch", () => ({
  fetchOpenRouter: (...args: unknown[]) =>
    hoisted.fetchOpenRouter(...(args as [])),
}));

vi.mock(
  "@/lib/vibe/server/api/backend/openrouter-models",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/lib/vibe/server/api/backend/openrouter-models")
      >();
    return {
      ...actual,
      requireChatModel: (...args: unknown[]) =>
        hoisted.requireChatModel(...(args as [])),
    };
  }
);

vi.mock("@/lib/vibe/server/api/backend/vibe-mai-chat-quota", () => ({
  reserveWeeklyTokens: (...args: unknown[]) =>
    hoisted.reserveWeeklyTokens(...(args as [])),
  settleWeeklyTokens: (...args: unknown[]) =>
    hoisted.settleWeeklyTokens(...(args as [])),
}));

vi.mock("@/lib/vibe/server/api/backend/config", () => {
  const sql = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join("?").replace(/\s+/g, " ").trim();
    hoisted.sqlCalls.push({ query, values });
    return await hoisted.sqlHandler(query, values);
  };
  const tx = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join("?").replace(/\s+/g, " ").trim();
    hoisted.txCalls.push({ query, values });
    if (query.includes("INSERT INTO mai_messages")) {
      return [{ created_at: new Date().toISOString(), id: "msg-new" }];
    }
    return [];
  };
  return {
    extractToken: () => "valid-token",
    getDb: () => sql,
    getTierMaiTokenLimit: (tier: string) =>
      String(tier).toLowerCase() === "free" ? 1000 : 10_000,
    getUserQuotaBoost: async () => 0,
    getWeekData: () => ({
      nextResetIso: "2026-01-05T00:00:00.000Z",
      weekStartStr: "2025-12-29",
    }),
    isPaidTier: (tier: string) => String(tier).toLowerCase() !== "free",
    rateLimitShared: (...args: unknown[]) =>
      hoisted.rateLimitShared(...(args as [])),
    verifyToken: async () => ({ sub: "42" }),
    withTransaction: async (fn: (client: typeof tx) => Promise<unknown>) => {
      const res = await fn(tx);
      hoisted.txCommitted = true;
      return res;
    },
  };
});

vi.mock("@/lib/vibe/server/api/backend/vibe-tools", () => ({
  isToolEnabledForUser: async () => true,
  MAI_TOOLS_CATALOG: [{ enabled: true, id: "search_posts" }],
  TOOL_EXECUTORS: {
    search_posts: vi.fn(async () => ({ result: { posts: [] }, success: true })),
  },
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-mai-fleet", () => ({
  MAIAgentFleet: {
    executeTool: vi.fn(async () => ({ result: {}, success: true })),
    getUserDefaultModel: async () => "poolside/laguna-xs-2.1:free",
  },
  SENSITIVE_TOOLS: [],
}));

import { POST as siteAssistantPost } from "@/app/(chat)/api/site/assistant/route";
import { updateUserByAdmin } from "@/app/(chat)/site/actions/admin-users";
import { ModelAccessError } from "@/lib/vibe/server/api/backend/openrouter-models";
import { generateMAICommentAnswer } from "@/lib/vibe/server/api/backend/vibe-mai-chat-comment";
import { blocPersonnalisationCompte } from "@/lib/vibe/server/api/backend/vibe-mai-chat-context";
import { handleMAIChat } from "@/lib/vibe/server/api/backend/vibe-mai-chat-handler";
import { registerVibeMAIExecuteRoutes } from "@/lib/vibe/server/api/backend/vibe-mai-execute";
import { contentTypeAllowed, parseMimeType } from "@/lib/web/safe-fetch";

function createHonoCtx(body: unknown) {
  return {
    json: (data: unknown, status = 200) => ({ data, status }),
    req: {
      json: async () => body,
      raw: new Request("https://mai-officiel.vercel.app/api/vibe/mai/test", {
        headers: { Authorization: "Bearer valid-token" },
      }),
    },
  };
}

describe("A-01 & A-04 — Vibe mAI regenerate, execute-tool et /mai", () => {
  const routes = new Map<string, (c: any) => Promise<any>>();
  const prevOpenRouterKey = process.env.OPENROUTER_API_KEY;

  beforeEach(() => {
    routes.clear();
    registerVibeMAIExecuteRoutes({} as any, (method, paths, handler) => {
      for (const p of paths) {
        routes.set(`${method.toUpperCase()} ${p}`, handler);
      }
    });
    hoisted.sqlCalls.length = 0;
    hoisted.txCalls.length = 0;
    hoisted.txCommitted = false;
    hoisted.sqlHandler.mockReset();
    hoisted.rateLimitShared.mockReset().mockResolvedValue(true);
    hoisted.requireChatModel.mockReset();
    hoisted.reserveWeeklyTokens
      .mockReset()
      .mockResolvedValue({ ok: true, used: 300 });
    hoisted.settleWeeklyTokens.mockReset().mockResolvedValue(undefined);
    hoisted.fetchOpenRouter.mockReset();
    process.env.OPENROUTER_API_KEY = "sk-test-key";
  });

  afterEach(() => {
    if (prevOpenRouterKey === undefined) {
      delete process.env.OPENROUTER_API_KEY;
    } else {
      process.env.OPENROUTER_API_KEY = prevOpenRouterKey;
    }
  });

  it("A-01 : regenerate refuse un modèle payant ou arbitraire pour un compte Free via requireChatModel", async () => {
    hoisted.sqlHandler.mockImplementation(async (query: string) => {
      if (query.includes("SELECT tier FROM users")) return [{ tier: "Free" }];
      if (query.includes("FROM weekly_usage")) return [{ tokens_used: 0 }];
      if (query.includes("FROM mai_conversations")) {
        return [{ id: "11111111-1111-4111-8111-111111111111" }];
      }
      if (query.includes("sender_role = 'user'")) {
        return [
          {
            content: "Bonjour",
            created_at: "2026-01-01T10:00:00Z",
            id: "msg-user",
          },
        ];
      }
      return [];
    });
    hoisted.requireChatModel.mockRejectedValueOnce(
      new ModelAccessError(
        403,
        "model_access_denied",
        "Modèle réservé aux forfaits payants."
      )
    );

    const handler = routes.get("POST /api/vibe/mai/regenerate")!;
    const res = await handler(
      createHonoCtx({ model: "anthropic/claude-opus-5.6" })
    );

    expect(res.status).toBe(403);
    expect(hoisted.requireChatModel).toHaveBeenCalledWith(
      expect.any(Function),
      "anthropic/claude-opus-5.6",
      false
    );
    expect(hoisted.fetchOpenRouter).not.toHaveBeenCalled();
  });

  it("A-01 : regenerate applique rateLimitShared et bloque avant fournisseur si quota épuisé", async () => {
    hoisted.rateLimitShared.mockResolvedValueOnce(false);
    const handler = routes.get("POST /api/vibe/mai/regenerate")!;
    const limited = await handler(createHonoCtx({}));
    expect(limited.status).toBe(429);

    hoisted.rateLimitShared.mockResolvedValueOnce(true);
    hoisted.sqlHandler.mockImplementation(async (query: string) => {
      if (query.includes("SELECT tier FROM users")) return [{ tier: "Free" }];
      if (query.includes("FROM weekly_usage")) return [{ tokens_used: 1000 }];
      return [];
    });
    const exhausted = await handler(createHonoCtx({}));
    expect(exhausted.status).toBe(429);
    expect(exhausted.data.code).toBe("mai_quota_exceeded");
    expect(hoisted.fetchOpenRouter).not.toHaveBeenCalled();
  });

  it("A-04 : regenerate ne supprime aucune réponse assistant en cas d'échec fournisseur et restitue le quota", async () => {
    hoisted.sqlHandler.mockImplementation(async (query: string) => {
      if (query.includes("SELECT tier FROM users")) return [{ tier: "Free" }];
      if (query.includes("FROM weekly_usage")) return [{ tokens_used: 0 }];
      if (query.includes("FROM mai_conversations")) {
        return [{ id: "11111111-1111-4111-8111-111111111111" }];
      }
      if (query.includes("sender_role = 'user'")) {
        return [
          {
            content: "Question",
            created_at: "2026-01-01T10:00:00Z",
            id: "msg-user",
          },
        ];
      }
      return [];
    });
    hoisted.requireChatModel.mockResolvedValueOnce({
      id: "poolside/laguna-xs-2.1:free",
    });
    hoisted.fetchOpenRouter.mockResolvedValue(
      new Response("upstream down", { status: 503 })
    );

    const handler = routes.get("POST /api/vibe/mai/regenerate")!;
    const res = await handler(createHonoCtx({}));

    expect(res.status).toBe(502);
    expect(
      hoisted.sqlCalls.some((c) => c.query.includes("DELETE FROM mai_messages"))
    ).toBe(false);
    expect(hoisted.txCommitted).toBe(false);
    expect(hoisted.settleWeeklyTokens).toHaveBeenCalledWith(
      expect.any(Function),
      42,
      "2025-12-29",
      expect.any(Number)
    );
    const refundDelta = Number(hoisted.settleWeeklyTokens.mock.calls[0]?.[3]);
    expect(refundDelta).toBeLessThan(0);
  });

  it("A-04 : regenerate remplace atomiquement dans une transaction uniquement après succès fournisseur", async () => {
    hoisted.sqlHandler.mockImplementation(async (query: string) => {
      if (query.includes("SELECT tier FROM users")) return [{ tier: "Free" }];
      if (query.includes("FROM weekly_usage")) return [{ tokens_used: 0 }];
      if (query.includes("FROM mai_conversations")) {
        return [{ id: "11111111-1111-4111-8111-111111111111" }];
      }
      if (query.includes("sender_role = 'user'")) {
        return [
          {
            content: "Question",
            created_at: "2026-01-01T10:00:00Z",
            id: "msg-user",
          },
        ];
      }
      return [];
    });
    hoisted.requireChatModel.mockResolvedValueOnce({
      id: "poolside/laguna-xs-2.1:free",
    });
    hoisted.fetchOpenRouter.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Nouvelle réponse" } }],
          usage: { completion_tokens: 20, prompt_tokens: 10, total_tokens: 30 },
        }),
        { headers: { "content-type": "application/json" }, status: 200 }
      )
    );

    const handler = routes.get("POST /api/vibe/mai/regenerate")!;
    const res = await handler(createHonoCtx({}));

    expect(res.status).toBe(200);
    expect(res.data.reply).toBe("Nouvelle réponse");
    expect(hoisted.txCommitted).toBe(true);
    expect(
      hoisted.txCalls.some((c) => c.query.includes("DELETE FROM mai_messages"))
    ).toBe(true);
    expect(
      hoisted.txCalls.some((c) => c.query.includes("INSERT INTO mai_messages"))
    ).toBe(true);
  });

  it("regenerate annonce le modèle demandé, ou le secours s'il a répondu à sa place", async () => {
    hoisted.sqlHandler.mockImplementation(async (query: string) => {
      if (query.includes("SELECT tier FROM users")) return [{ tier: "Free" }];
      if (query.includes("FROM weekly_usage")) return [{ tokens_used: 0 }];
      if (query.includes("FROM mai_conversations")) {
        return [{ id: "11111111-1111-4111-8111-111111111111" }];
      }
      if (query.includes("sender_role = 'user'")) {
        return [
          {
            content: "Question",
            created_at: "2026-01-01T10:00:00Z",
            id: "msg-user",
          },
        ];
      }
      return [];
    });
    hoisted.requireChatModel.mockResolvedValue({ id: "interne/modele:free" });
    const success = () =>
      Response.json({ choices: [{ message: { content: "Réponse" } }] });
    const handler = routes.get("POST /api/vibe/mai/regenerate")!;

    hoisted.fetchOpenRouter.mockResolvedValueOnce(success());
    const primary = await handler(createHonoCtx({ model: "alias-demande" }));
    expect(primary.status).toBe(200);
    expect(primary.data.modelUsed).toBe("alias-demande");

    hoisted.fetchOpenRouter
      .mockResolvedValueOnce(new Response("indisponible", { status: 503 }))
      .mockResolvedValueOnce(success());
    const fallback = await handler(createHonoCtx({ model: "alias-demande" }));
    expect(fallback.status).toBe(200);
    expect(fallback.data.modelUsed).toBe("poolside/laguna-xs-2.1:free");
  });

  it("handleMAIChat annonce le modèle demandé, ou le secours s'il a répondu à sa place", async () => {
    hoisted.sqlHandler.mockImplementation(async (query: string) => {
      if (query.includes("SELECT username, tier FROM users")) {
        return [{ tier: "Free", username: "alice" }];
      }
      if (query.includes("FROM weekly_usage")) return [{ tokens_used: 0 }];
      if (query.includes("FROM mai_conversations")) {
        return [{ id: "11111111-1111-4111-8111-111111111111" }];
      }
      if (query.includes("INSERT INTO mai_messages")) {
        return [{ id: "msg-chat" }];
      }
      if (query.includes("COUNT(*)")) return [{ n: 1 }];
      return [];
    });
    hoisted.requireChatModel.mockResolvedValue({ id: "interne/modele:free" });
    const success = () =>
      Response.json({ choices: [{ message: { content: "Réponse" } }] });

    hoisted.fetchOpenRouter.mockResolvedValueOnce(success());
    const primary = await handleMAIChat(
      createHonoCtx({ message: "Bonjour", model: "alias-demande" })
    );
    expect(primary.status).toBe(200);
    expect(primary.data.modelUsed).toBe("alias-demande");

    hoisted.fetchOpenRouter
      .mockResolvedValueOnce(new Response("indisponible", { status: 503 }))
      .mockResolvedValueOnce(success());
    const fallback = await handleMAIChat(
      createHonoCtx({ message: "Bonjour", model: "alias-demande" })
    );
    expect(fallback.status).toBe(200);
    expect(fallback.data.modelUsed).toBe("poolside/laguna-xs-2.1:free");
  });

  it("A-01 : execute-tool applique rateLimitShared et refuse si quota hebdomadaire épuisé", async () => {
    const handler = routes.get("POST /api/vibe/mai/execute-tool")!;

    hoisted.rateLimitShared.mockResolvedValueOnce(false);
    const limited = await handler(createHonoCtx({ name: "search_posts" }));
    expect(limited.status).toBe(429);

    hoisted.rateLimitShared.mockResolvedValueOnce(true);
    hoisted.sqlHandler.mockImplementation(async (query: string) => {
      if (query.includes("SELECT tier FROM users")) return [{ tier: "Free" }];
      if (query.includes("FROM weekly_usage")) return [{ tokens_used: 1000 }];
      return [];
    });
    const exhausted = await handler(createHonoCtx({ name: "search_posts" }));
    expect(exhausted.status).toBe(429);
    expect(exhausted.data.code).toBe("mai_quota_exceeded");
  });

  it("A-01 : generateMAICommentAnswer n'appelle pas OpenRouter si le quota hebdomadaire est épuisé", async () => {
    const fakeSql = async (strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("SELECT tier FROM users")) return [{ tier: "Free" }];
      if (q.includes("FROM weekly_usage")) return [{ tokens_used: 1000 }];
      return [];
    };

    const result = await generateMAICommentAnswer(fakeSql, {
      postId: "11111111-1111-4111-8111-111111111111",
      question: "Résume ce post",
      requesterId: 42,
    });

    expect(result).toBeNull();
    expect(hoisted.fetchOpenRouter).not.toHaveBeenCalled();
  });
});

describe("A-02 — blocPersonnalisationCompte respecte CHAT_OWNER_LEGACY_MATCH", () => {
  afterEach(() => {
    delete process.env.CHAT_OWNER_LEGACY_MATCH;
  });

  it("n'interroge que userId canonique par défaut (aucune variante e-mail ni pseudonyme)", async () => {
    delete process.env.CHAT_OWNER_LEGACY_MATCH;
    const queries: Array<{ query: string; values: unknown[] }> = [];
    const sql = async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.join("?").replace(/\s+/g, " ").trim();
      queries.push({ query, values });
      if (query.includes('"UserMemory"')) {
        return [{ content: "Aime TypeScript" }];
      }
      if (query.includes('"user_preferences"')) {
        return [{ enabled: true, instructions: "Sois bref" }];
      }
      return [];
    };

    const block = await blocPersonnalisationCompte(sql, 42, "alice");
    expect(block).toContain("Aime TypeScript");
    expect(block).toContain("Sois bref");
    expect(
      queries.some((q) => q.query.includes("SELECT email FROM users"))
    ).toBe(false);
    for (const q of queries) {
      expect(q.query).not.toMatch(/\bOR\b/);
      expect(q.values).toEqual(["42"]);
    }
  });

  it("ajoute les variantes e-mail/pseudonyme uniquement si CHAT_OWNER_LEGACY_MATCH=true", async () => {
    process.env.CHAT_OWNER_LEGACY_MATCH = "true";
    const queries: Array<{ query: string; values: unknown[] }> = [];
    const sql = async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.join("?").replace(/\s+/g, " ").trim();
      queries.push({ query, values });
      if (query.includes("SELECT email FROM users")) {
        return [{ email: "alice@example.com" }];
      }
      return [];
    };

    await blocPersonnalisationCompte(sql, 42, "alice");
    expect(
      queries.some((q) => q.query.includes("SELECT email FROM users"))
    ).toBe(true);
    const memoryQuery = queries.find((q) => q.query.includes('"UserMemory"'));
    expect(memoryQuery?.values).toContain("alice@example.com");
    expect(memoryQuery?.values).toContain("alice");
  });
});

describe("A-06 — updateUserByAdmin : politique mot de passe, motif borné et zéro mot de passe en clair par e-mail", () => {
  const prevDbUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    process.env.DATABASE_URL = "postgres://user:pass@localhost:5432/mai";
    hoisted.neonRows.mockReset();
    hoisted.sendHtmlEmail.mockReset().mockResolvedValue(true);
    hoisted.neonRows.mockImplementation(
      async (strings: TemplateStringsArray) => {
        const q = strings.join("?");
        if (q.includes("to_jsonb(users)")) {
          return [{ email: "admin@example.com", role: "admin" }];
        }
        if (q.includes("SELECT id, username, email")) {
          return [
            {
              email: "user@example.com",
              id: 7,
              is_blocked: false,
              phone: null,
              tier: "Free",
              username: "bob",
            },
          ];
        }
        if (q.includes("SELECT crypt(")) {
          return [
            { hash: "$2b$12$abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH" },
          ];
        }
        return [];
      }
    );
  });

  afterEach(() => {
    if (prevDbUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = prevDbUrl;
    }
  });

  it("refuse un mot de passe de moins de 8 caractères (aligné sur PASSWORD_MIN_LENGTH)", async () => {
    const res = await updateUserByAdmin({
      password: "abc123",
      userId: 7,
    });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/8 caractères/);
  });

  it("refuse un motif d'audit dépassant 500 caractères", async () => {
    const res = await updateUserByAdmin({
      password: "ValidPassword123",
      reason: "x".repeat(501),
      userId: 7,
    });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/500 caractères/);
  });

  it("n'envoie jamais le mot de passe en clair dans l'e-mail de notification", async () => {
    const secretPassword = "SuperSecretPassword2026!";
    const res = await updateUserByAdmin({
      notify: true,
      password: secretPassword,
      reason: "Réinitialisation demandée",
      userId: 7,
    });
    expect(res.success).toBe(true);
    expect(hoisted.sendHtmlEmail).toHaveBeenCalledTimes(1);
    const htmlSent = String(hoisted.sendHtmlEmail.mock.calls[0]?.[2] ?? "");
    expect(htmlSent).not.toContain(secretPassword);
  });
});

describe("A-08 — safe-fetch contentTypeAllowed sans correspondance par sous-chaîne", () => {
  it("extrait uniquement le type MIME sans paramètres", () => {
    expect(parseMimeType("image/PNG; charset=binary")).toBe("image/png");
    expect(parseMimeType("text/html; x=image/png")).toBe("text/html");
  });

  it("refuse les types détournés via paramètres ou sous-chaînes", () => {
    expect(contentTypeAllowed("text/html; x=image/png", ["image/png"])).toBe(
      false
    );
    expect(contentTypeAllowed("image/svg+xml", ["application/xml"])).toBe(
      false
    );
    expect(contentTypeAllowed("text/html", ["image/"])).toBe(false);
    expect(contentTypeAllowed("", ["text/"])).toBe(false);
  });

  it("accepte les correspondances exactes et préfixes type/", () => {
    expect(contentTypeAllowed("image/png; charset=binary", ["image/png"])).toBe(
      true
    );
    expect(contentTypeAllowed("text/html; charset=utf-8", ["text/"])).toBe(
      true
    );
    expect(
      contentTypeAllowed("application/xhtml+xml; charset=utf-8", [
        "text/",
        "application/xhtml+xml",
      ])
    ).toBe(true);
  });
});

describe("A-09 — /api/site/assistant : anti-bot, plafond global fail-closed et secours gratuit borné", () => {
  const prevOpenRouterKey = process.env.OPENROUTER_API_KEY;

  beforeEach(() => {
    hoisted.botIdResult = { isBot: false };
    hoisted.checkKeyedRateLimit.mockReset().mockResolvedValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    hoisted.streamText.mockReset();
    process.env.OPENROUTER_API_KEY = "sk-test-site-assistant";
  });

  afterEach(() => {
    if (prevOpenRouterKey === undefined) {
      delete process.env.OPENROUTER_API_KEY;
    } else {
      process.env.OPENROUTER_API_KEY = prevOpenRouterKey;
    }
  });

  function makeAssistantRequest(headers: Record<string, string> = {}) {
    return new Request("http://localhost/api/site/assistant", {
      body: JSON.stringify({
        messages: [{ content: "Bonjour", role: "user" }],
      }),
      headers: { "content-type": "application/json", ...headers },
      method: "POST",
    });
  }

  it("refuse les requêtes marquées bot par x-is-human ou BotID", async () => {
    const resHeader = await siteAssistantPost(
      makeAssistantRequest({ "x-is-human": "false" })
    );
    expect(resHeader.status).toBe(403);

    hoisted.botIdResult = { isBot: true };
    const resBotId = await siteAssistantPost(makeAssistantRequest());
    expect(resBotId.status).toBe(403);
    expect(hoisted.streamText).not.toHaveBeenCalled();
  });

  it("refuse en 429 quand le plafond global de dépense est atteint", async () => {
    hoisted.checkKeyedRateLimit
      .mockResolvedValueOnce({ allowed: true, retryAfterSeconds: 0 })
      .mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 45 });

    const res = await siteAssistantPost(makeAssistantRequest());
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("45");
    expect(hoisted.streamText).not.toHaveBeenCalled();
  });

  it("échoue fermé en 503 si le compteur de plafond est indisponible", async () => {
    hoisted.checkKeyedRateLimit.mockRejectedValueOnce(
      new Error("Redis unavailable")
    );

    const res = await siteAssistantPost(makeAssistantRequest());
    expect(res.status).toBe(503);
    expect(hoisted.streamText).not.toHaveBeenCalled();
  });

  it("limite les tentatives à 2 modèles max sans modèle de secours payant", async () => {
    const triedModels: string[] = [];
    hoisted.streamText.mockImplementation(
      (opts: { model: { modelId?: string } }) => {
        triedModels.push(String(opts.model?.modelId ?? ""));
        return {
          fullStream: (async function* () {
            yield { type: "error" };
          })(),
        };
      }
    );

    const res = await siteAssistantPost(makeAssistantRequest());
    expect(res.status).toBe(200);
    await res.text();

    expect(triedModels.length).toBeLessThanOrEqual(2);
    expect(triedModels).not.toContain("google/gemini-2.5-flash");
  });
});
