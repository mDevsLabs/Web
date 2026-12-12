import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { dbMock, resetDbMock, state } = vi.hoisted(() => {
  const state = {
    chatsSelectCalledInsideTx: false,
    inTransaction: false,
    insertCalls: [] as Array<{
      hasOnConflict: boolean;
      table: unknown;
      values: unknown;
    }>,
    selectCalls: 0,
    updateReturningQueue: [] as Array<Array<{ id: string }>>,
  };

  function makeThenable<T extends Record<string, unknown>>(
    obj: T,
    run: () => Promise<unknown>
  ): T {
    return Object.assign(obj, {
      // biome-ignore lint/suspicious/noThenProperty: chaîne Drizzle intentionnellement thenable dans le mock
      then: (
        onFulfilled?: (v: unknown) => unknown,
        onRejected?: (e: unknown) => unknown
      ) => run().then(onFulfilled, onRejected),
    });
  }

  function makeInsertChain(table: unknown, values: unknown) {
    const call = { hasOnConflict: false, table, values };
    state.insertCalls.push(call);

    const resolveResult = async () => [values];
    const chain = makeThenable(
      {
        onConflictDoNothing: () => {
          call.hasOnConflict = true;
          return makeThenable({ returning: resolveResult }, () =>
            Promise.resolve([])
          );
        },
        onConflictDoUpdate: (config: { set?: unknown; target?: unknown }) => {
          call.hasOnConflict = true;
          return makeThenable(
            {
              returning: async () => [
                { ...(values as object), ...(config.set as object) },
              ],
            },
            () => Promise.resolve([])
          );
        },
        returning: async () => {
          if (!call.hasOnConflict) {
            throw Object.assign(new Error("23505 duplicate key"), {
              code: "23505",
            });
          }
          return [values];
        },
      },
      () =>
        call.hasOnConflict
          ? Promise.resolve([])
          : Promise.reject(
              Object.assign(new Error("23505 duplicate key"), { code: "23505" })
            )
    );
    return chain;
  }

  function makeUpdateChain() {
    const returningFn = async () =>
      state.updateReturningQueue.shift() ?? [{ id: "row-1" }];
    return {
      set: () => ({
        where: () =>
          makeThenable({ returning: returningFn }, () => Promise.resolve([])),
      }),
    };
  }

  function makeDeleteChain() {
    return {
      where: () =>
        makeThenable({ returning: async () => [{ id: "chat-1" }] }, () =>
          Promise.resolve([])
        ),
    };
  }

  function makeSelectChain() {
    state.selectCalls += 1;
    if (state.inTransaction) {
      state.chatsSelectCalledInsideTx = true;
    }
    const rows = state.inTransaction ? [{ id: "chat-1" }] : [];
    return {
      from: () => ({
        where: () =>
          makeThenable({ limit: async () => rows }, () =>
            Promise.resolve(rows)
          ),
      }),
    };
  }

  const dbMock: Record<string, unknown> = {
    delete: () => makeDeleteChain(),
    execute: vi.fn(async () => []),
    insert: (table: unknown) => ({
      values: (values: unknown) => makeInsertChain(table, values),
    }),
    select: () => makeSelectChain(),
    transaction: async (fn: (tx: typeof dbMock) => Promise<unknown>) => {
      state.inTransaction = true;
      try {
        return await fn(dbMock);
      } finally {
        state.inTransaction = false;
      }
    },
    update: () => makeUpdateChain(),
  };

  const resetDbMock = () => {
    state.chatsSelectCalledInsideTx = false;
    state.inTransaction = false;
    state.insertCalls = [];
    state.selectCalls = 0;
    state.updateReturningQueue = [];
    (dbMock.execute as ReturnType<typeof vi.fn>).mockClear();
  };

  return { dbMock, resetDbMock, state };
});

vi.mock("@/lib/db/queries/connection", () => ({
  _rawClient: null,
  dbReady: async () => dbMock,
  getDb: async () => dbMock,
  getRawClient: () => null,
}));

vi.mock("@/lib/projects/access", () => ({
  getProjectAccess: async () => ({
    project: { id: "proj-1", name: "Projet" },
    role: "owner",
  }),
}));

describe("S-13 — Upserts atomiques (ON CONFLICT) sans TOCTOU", () => {
  beforeEach(() => {
    resetDbMock();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("upsertUserPreferences utilise ON CONFLICT DO UPDATE (sans 23505 sur course)", async () => {
    const { upsertUserPreferences } = await import("@/lib/db/queries/users");
    const result = await upsertUserPreferences("user-1", { theme: "dark" });
    expect(result).toBeDefined();
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0].hasOnConflict).toBe(true);
  });

  it("upsertUserNotificationPrefs utilise ON CONFLICT DO UPDATE", async () => {
    const { upsertUserNotificationPrefs } = await import(
      "@/lib/db/queries/notifications"
    );
    const result = await upsertUserNotificationPrefs("user-1", {
      enabled: true,
    });
    expect(result).toBeDefined();
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0].hasOnConflict).toBe(true);
  });

  it("upsertMcpServerSecret utilise ON CONFLICT DO UPDATE", async () => {
    const { upsertMcpServerSecret } = await import("@/lib/db/queries/mcp");
    const result = await upsertMcpServerSecret({
      encryptedValue: "v2.v1.abc",
      key: "API_TOKEN",
      kind: "env",
      serverId: "srv-1",
      userId: "user-1",
    });
    expect(result).toBeDefined();
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0].hasOnConflict).toBe(true);
  });

  it("upsertUserMcpPrefs utilise ON CONFLICT DO UPDATE", async () => {
    const { upsertUserMcpPrefs } = await import("@/lib/db/queries/mcp");
    const result = await upsertUserMcpPrefs("user-1", {
      globalKillSwitch: true,
    });
    expect(result).toBeDefined();
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0].hasOnConflict).toBe(true);
  });

  it("activerPageShare utilise ON CONFLICT DO UPDATE", async () => {
    const { activerPageShare } = await import("@/lib/db/queries/pages");
    const result = await activerPageShare({ pageId: "page-1", rotate: false });
    expect(result).toBeDefined();
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0].hasOnConflict).toBe(true);
  });

  it("trackSkillUsage utilise ON CONFLICT DO UPDATE sur (skillId, userId)", async () => {
    const { trackSkillUsage } = await import("@/lib/db/queries/skills");
    await trackSkillUsage({ skillId: "skill-1", userId: "user-1" });
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0].hasOnConflict).toBe(true);
  });

  it("voteMessage utilise ON CONFLICT DO UPDATE sur (chatId, messageId)", async () => {
    const { voteMessage } = await import("@/lib/db/queries/chats");
    await voteMessage({ chatId: "chat-1", messageId: "msg-1", type: "up" });
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0].hasOnConflict).toBe(true);
  });
});

describe("F-02 — saveMessages transactionnel et idempotent (onConflictDoNothing)", () => {
  beforeEach(() => {
    resetDbMock();
  });

  it("exécute INSERT et UPDATE dans db.transaction avec onConflictDoNothing", async () => {
    const txSpy = vi.spyOn(
      dbMock as { transaction: (...a: unknown[]) => unknown },
      "transaction"
    );
    const { saveMessages } = await import("@/lib/db/queries/chats");

    await saveMessages({
      messages: [
        {
          attachments: [],
          chatId: "chat-1",
          createdAt: new Date(),
          id: "msg-dup",
          parts: [],
          role: "user",
        },
      ],
    });

    expect(txSpy).toHaveBeenCalledTimes(1);
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0].hasOnConflict).toBe(true);
    expect(dbMock.execute).toHaveBeenCalledTimes(1);
  });
});

describe("F-28 — bulkUpdateChats compte réel & deleteAllChatsByUserId lecture transactionnelle", () => {
  beforeEach(() => {
    resetDbMock();
  });

  it("bulkUpdateChats retourne le nombre réel de lignes affectées pour move/archive/unarchive/pin/unpin/tag([])", async () => {
    const { bulkUpdateChats } = await import("@/lib/db/queries/chats");
    const ids = ["owned-1", "foreign-2"];

    for (const payload of [
      { action: "move" as const, projectId: "proj-1" },
      { action: "archive" as const },
      { action: "unarchive" as const },
      { action: "pin" as const },
      { action: "unpin" as const },
      { action: "tag" as const, tags: [] },
    ]) {
      state.updateReturningQueue.push([{ id: "owned-1" }]);
      const res = await bulkUpdateChats({
        chatIds: ids,
        userId: "user-1",
        ...payload,
      });
      expect(res, `action ${payload.action}`).toEqual({ updated: 1 });
    }
  });

  it("deleteAllChatsByUserId lit les IDs à l'intérieur de la transaction", async () => {
    const { deleteAllChatsByUserId } = await import("@/lib/db/queries/chats");
    const result = await deleteAllChatsByUserId({ userId: "user-1" });
    expect(result).toEqual({ deletedCount: 1 });
    expect(state.chatsSelectCalledInsideTx).toBe(true);
  });
});
