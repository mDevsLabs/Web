import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

describe("S-05 — Cloisonnement inter-comptes Documents & Suggestions", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("deux comptes partageant le même document id sont isolés sur lecture, mise à jour, suppression et suggestions", async () => {
    const docVersions = [
      {
        content: "Contenu privé de A",
        createdAt: new Date("2026-01-01T10:00:00Z"),
        id: "shared-doc-id",
        kind: "text",
        projectId: null,
        title: "Doc A",
        userId: "user-a",
      },
      {
        content: "Contenu privé de B",
        createdAt: new Date("2026-01-01T11:00:00Z"),
        id: "shared-doc-id",
        kind: "text",
        projectId: null,
        title: "Doc B",
        userId: "user-b",
      },
    ];
    const suggestionsStore = [
      {
        createdAt: new Date("2026-01-01T10:05:00Z"),
        description: "Suggestion A",
        documentCreatedAt: new Date("2026-01-01T10:00:00Z"),
        documentId: "shared-doc-id",
        id: "sug-a",
        isResolved: false,
        originalText: "orig A",
        suggestedText: "new A",
        userId: "user-a",
      },
      {
        createdAt: new Date("2026-01-01T11:05:00Z"),
        description: "Suggestion B",
        documentCreatedAt: new Date("2026-01-01T11:00:00Z"),
        documentId: "shared-doc-id",
        id: "sug-b",
        isResolved: false,
        originalText: "orig B",
        suggestedText: "new B",
        userId: "user-b",
      },
    ];

    // Capture les prédicats passés à Drizzle dans documents.ts : chaque requête
    // doit explicitement inclure la colonne `userId`.
    const whereClauses: string[] = [];
    const orderByClauses: number[] = [];

    function extractStrings(node: unknown, out: string[] = []): string[] {
      if (!node || typeof node !== "object") return out;
      if (
        "name" in node &&
        typeof (node as { name: unknown }).name === "string"
      ) {
        out.push((node as { name: string }).name);
      }
      if (
        "queryChunks" in node &&
        Array.isArray((node as { queryChunks: unknown[] }).queryChunks)
      ) {
        for (const chunk of (node as { queryChunks: unknown[] }).queryChunks) {
          extractStrings(chunk, out);
        }
      }
      return out;
    }

    function withThen<T extends Record<string, unknown>>(
      obj: T,
      rows: unknown[]
    ): T {
      return Object.assign(obj, {
        // biome-ignore lint/suspicious/noThenProperty: chaîne Drizzle intentionnellement thenable dans le mock
        then: (fn: (v: unknown) => unknown) => Promise.resolve(rows).then(fn),
      });
    }

    const dbMock: {
      delete: () => unknown;
      select: () => unknown;
      transaction: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown>;
      update: () => unknown;
    } = {
      delete: () => ({
        where: (expr: unknown) => {
          whereClauses.push(extractStrings(expr).join(","));
          return withThen({ returning: async () => [] }, []);
        },
      }),
      select: () => ({
        from: (tbl: unknown) => ({
          where: (expr: unknown) => {
            const cols = extractStrings(expr);
            whereClauses.push(cols.join(","));
            const isSuggestion =
              typeof tbl === "object" && tbl !== null && "originalText" in tbl;
            const rows = isSuggestion ? suggestionsStore : docVersions;
            const filtered = cols.includes("userId") ? [rows[0]] : rows;
            const makeResult = (list: unknown[]) =>
              withThen(
                {
                  limit: async () => list,
                  orderBy: (...args: unknown[]) => {
                    orderByClauses.push(args.length);
                    return withThen({ limit: async () => list }, list);
                  },
                },
                list
              );
            return makeResult(filtered);
          },
        }),
      }),
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(dbMock),
      update: () => ({
        set: () => ({
          where: (expr: unknown) => {
            whereClauses.push(extractStrings(expr).join(","));
            return {
              returning: async () => [docVersions[0]],
            };
          },
        }),
      }),
    };

    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: async () => dbMock,
    }));

    const docs = await import("@/lib/db/queries/documents");

    await docs.getDocumentsById({
      id: "shared-doc-id",
      userId: "user-a",
    } as never);
    await docs.getDocumentById({
      id: "shared-doc-id",
      userId: "user-a",
    } as never);
    await docs.updateDocumentContent({
      content: "Nouveau A",
      id: "shared-doc-id",
      userId: "user-a",
    } as never);
    await docs.deleteDocumentsByIdAfterTimestamp({
      id: "shared-doc-id",
      timestamp: new Date("2026-01-01T09:00:00Z"),
      userId: "user-a",
    });
    const sugs = await docs.getSuggestionsByDocumentId({
      documentId: "shared-doc-id",
      userId: "user-a",
    } as never);

    expect(sugs).toHaveLength(1);
    expect(sugs[0].userId).toBe("user-a");
    // Chaque WHERE (select, update, delete suggestion, delete document) filtre userId.
    expect(whereClauses.length).toBeGreaterThanOrEqual(6);
    for (const clause of whereClauses) {
      expect(clause).toContain("userId");
    }
    // getSuggestionsByDocumentId doit aussi appliquer ORDER BY.
    expect(orderByClauses.length).toBeGreaterThanOrEqual(4);
  });
});

describe("S-10 — Suppression complète de Chat.modeId dans le PATCH", () => {
  it("PATCH /api/chats/[id] et updateChatCustomInstructionsById n'écrivent plus modeId ni `as any`", () => {
    const chatsCode = readFileSync(
      path.join(ROOT, "lib/db/queries/chats.ts"),
      "utf8"
    );
    const fnSlice = chatsCode.slice(
      chatsCode.indexOf(
        "export async function updateChatCustomInstructionsById"
      ),
      chatsCode.indexOf("export async function bulkUpdateChats")
    );
    expect(fnSlice).not.toContain("modeId");
    expect(fnSlice).not.toContain("as any");

    const routeCode = readFileSync(
      path.join(ROOT, "app/(chat)/api/chats/[id]/route.ts"),
      "utf8"
    );
    expect(routeCode).not.toContain("modeId");
  });
});

describe("F-06 — notifications/route.ts aligné sur lib/auth/admin-policy.ts", () => {
  const ORIGINAL_IDS = process.env.MAI_ADMIN_USER_IDS;

  beforeEach(() => {
    vi.resetModules();
    process.env.MAI_ADMIN_USER_IDS = "admin-uuid-1";
  });

  afterEach(() => {
    if (ORIGINAL_IDS === undefined) {
      delete process.env.MAI_ADMIN_USER_IDS;
    } else {
      process.env.MAI_ADMIN_USER_IDS = ORIGINAL_IDS;
    }
    vi.restoreAllMocks();
  });

  it("autorise le broadcast pour un admin reconnu par MAI_ADMIN_USER_IDS via admin-policy.ts", async () => {
    const broadcastMock = vi.fn(async () => ({ count: 5 }));

    vi.doMock("@/lib/auth/require-user", () => ({
      requireUser: async () => ({
        user: {
          email: "admin-sans-allowlist-email@exemple.fr",
          id: "admin-uuid-1",
          tier: "Max",
          username: "admin",
        },
        userId: "admin-uuid-1",
      }),
    }));
    vi.doMock("@/lib/db/queries", () => ({
      broadcastNewsNotification: broadcastMock,
      createNotification: vi.fn(),
      getNotificationsByUserId: vi.fn(async () => []),
      getUnreadNotificationCount: vi.fn(async () => 0),
      markAllNotificationsRead: vi.fn(),
    }));

    const { POST } = await import("@/app/(chat)/api/notifications/route");
    const response = await POST(
      new Request("https://m-ai.fr/api/notifications", {
        body: JSON.stringify({ broadcast: true, title: "Nouveauté" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );

    expect(response.status).toBe(200);
    expect(broadcastMock).toHaveBeenCalledTimes(1);
  });
});

describe("F-26 — resolveUserIdByEmail sans polymorphisme", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejette un identifiant non-email (ex. '42') et ne fait jamais OR id::text = $1", async () => {
    const unsafeMock = vi.fn(async (..._args: unknown[]) => [{ id: "42" }]);
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: async () => ({}),
      getRawClient: () => ({ unsafe: unsafeMock }),
    }));
    vi.doMock("@/lib/db/queries", () => ({
      dbReady: async () => ({}),
      getRawClient: () => ({ unsafe: unsafeMock }),
    }));

    const { resolveUserIdByEmail } = await import("@/lib/db/users");

    expect(await resolveUserIdByEmail("42")).toBeNull();
    expect(unsafeMock).not.toHaveBeenCalled();

    unsafeMock.mockResolvedValueOnce([{ id: "user-uuid-1" }]);
    expect(await resolveUserIdByEmail("Alice@Exemple.fr")).toBe("user-uuid-1");
    expect(unsafeMock).toHaveBeenCalledTimes(1);
    const sqlText = String(unsafeMock.mock.calls[0]?.[0] ?? "");
    expect(sqlText).not.toMatch(/OR\s+id::text/i);
    expect(sqlText).not.toMatch(/LOWER\(username\)/i);
  });
});

describe("F-29 — getProjectChats / GET /api/projects/[id] ne fuit jamais d'e-mail", () => {
  beforeEach(() => {
    vi.doUnmock("@/lib/db/queries");
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("masque ou canonise un chat.userId contenant un e-mail dans la réponse API projet", async () => {
    vi.doMock("@/lib/auth/require-user", () => ({
      requireUser: async () => ({
        user: {
          email: "viewer@exemple.fr",
          id: "viewer-id",
          tier: "Pro",
          username: "viewer",
        },
        userId: "viewer-id",
      }),
    }));
    vi.doMock("@/lib/projects/access", () => ({
      getProjectAccess: async () => ({
        project: { id: "proj-1", name: "Projet partagé" },
        role: "member",
      }),
      hasProjectManageAccess: () => false,
    }));
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: async () => ({
        select: () => ({
          from: () => ({
            leftJoin: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: async () => [
                    {
                      agentColor: null,
                      agentIcon: null,
                      agentId: null,
                      agentName: null,
                      archivedAt: null,
                      createdAt: new Date("2026-01-01T00:00:00Z"),
                      customInstructions: null,
                      id: "chat-1",
                      isArchived: false,
                      isSecure: false,
                      lastMessageAt: new Date("2026-01-01T00:00:00Z"),
                      mode: "chat",
                      ownerVariant: "auteur.secret@exemple.fr",
                      pinned: false,
                      projectId: "proj-1",
                      skillId: null,
                      tags: [],
                      temperatureOverride: null,
                      title: "Discussion partagée",
                      userId: "auteur.secret@exemple.fr",
                      visibility: "private",
                    },
                  ],
                }),
              }),
            }),
            where: () => ({
              orderBy: async () => [],
            }),
          }),
        }),
      }),
      getRawClient: () => null,
    }));

    const { GET } = await import("@/app/(chat)/api/projects/[id]/route");
    const response = await GET(
      new Request("https://m-ai.fr/api/projects/proj-1"),
      {
        params: Promise.resolve({ id: "proj-1" }),
      }
    );
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(text).not.toContain("auteur.secret@exemple.fr");
  });
});

describe("F-30 — Validation d'agentId à la création et modification d'une planification", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejette (404) la création d'une planification avec l'agentId d'un tiers", async () => {
    const createScheduledMessage = vi.fn();
    const getAgentById = vi.fn(async () => null);

    vi.doMock("@/lib/auth/require-user", () => ({
      requireUser: async () => ({
        user: {
          email: "alice@exemple.fr",
          id: "user-alice",
          tier: "Pro",
          username: "alice",
        },
        userId: "user-alice",
      }),
    }));
    vi.doMock("@/lib/cron/schedule", () => ({
      planifierReveil: vi.fn(async () => {}),
    }));
    vi.doMock("@/lib/db/queries", () => ({
      createScheduledMessage,
      getAgentById,
      getScheduledMessagesByUserId: vi.fn(async () => []),
    }));

    const { POST } = await import("@/app/(chat)/api/planning/route");
    const future = new Date(Date.now() + 3_600_000).toISOString();
    const response = await POST(
      new Request("https://m-ai.fr/api/planning", {
        body: JSON.stringify({
          agentId: "11111111-1111-4111-8111-111111111111",
          prompt: "Résumé quotidien",
          scheduledAt: future,
          title: "Test planning",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );

    expect([403, 404]).toContain(response.status);
    expect(getAgentById).toHaveBeenCalledWith({
      id: "11111111-1111-4111-8111-111111111111",
      userId: "user-alice",
    });
    expect(createScheduledMessage).not.toHaveBeenCalled();
  });
});
