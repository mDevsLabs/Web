import { describe, expect, it, vi } from "vitest";

// BUG-L14 : `bookmarks_count` gonflait quand deux insertions concurrentes
// étaient absorbées par `ON CONFLICT`. BUG-L15 : un parent de commentaire d'un
// autre post était accepté. Les deux corrections vivent dans le SQL du handler,
// on capture donc les handlers enregistrés et on les exécute contre un client
// SQL simulé.

const state = vi.hoisted(() => ({
  bookmarkConflict: false,
  bookmarks: new Map<string, string>(),
  bookmarksCount: 0,
  deleteMiss: false,
  executed: [] as string[],
  handlers: [] as {
    method: string;
    paths: string[];
    handler: (context: any) => Promise<any>;
  }[],
  parentRows: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/vibe/server/api/backend/config", () => {
  const text = (strings: TemplateStringsArray) =>
    strings.join(" ? ").replace(/\s+/g, " ").trim().toUpperCase();
  const tx = async (strings: TemplateStringsArray, ...values: any[]) => {
    const query = text(strings);
    state.executed.push(query);
    const key = `${values[0]}:${String(values[1] ?? "").replace("::uuid", "")}`;

    if (query.startsWith("SELECT ID FROM BOOKMARKS")) {
      const id = state.bookmarks.get(key);
      return id ? [{ id }] : [];
    }
    if (query.startsWith("DELETE FROM BOOKMARKS")) {
      if (state.deleteMiss) {
        return [];
      }
      const [bookmarkKey, id] = [...state.bookmarks.entries()].find(
        ([, value]) => value === String(values[0])
      ) ?? [null, null];
      if (!bookmarkKey || !id) {
        return [];
      }
      state.bookmarks.delete(bookmarkKey);
      return [{ id }];
    }
    if (query.startsWith("INSERT INTO BOOKMARKS")) {
      if (state.bookmarkConflict || state.bookmarks.has(key)) {
        return [];
      }
      state.bookmarks.set(key, "bookmark-1");
      return [{ id: "bookmark-1" }];
    }
    if (query.includes("BOOKMARKS_COUNT = BOOKMARKS_COUNT + 1")) {
      state.bookmarksCount += 1;
      return [];
    }
    if (query.includes("BOOKMARKS_COUNT = GREATEST")) {
      state.bookmarksCount = Math.max(0, state.bookmarksCount - 1);
      return [];
    }
    return [];
  };
  const sql = async (strings: TemplateStringsArray, ..._values: any[]) => {
    const query = text(strings);
    state.executed.push(query);
    // Seule requête dont ce test a besoin hors transaction : le parent.
    if (query.startsWith("SELECT ID, DEPTH, PARENT_COMMENT_ID FROM COMMENTS")) {
      return state.parentRows;
    }
    return [];
  };
  return {
    extractToken: () => "token",
    getDb: () => sql,
    getTierMaiTokenLimit: () => 20_000_000,
    getUserQuotaBoost: async () => 0,
    getWeekData: () => ({
      nextResetIso: "2026-01-05T00:00:00.000Z",
      weekStartStr: "2025-12-29",
    }),
    isPaidTier: () => true,
    rateLimit: () => true,
    rateLimitShared: async () => true,
    verifyToken: async () => ({ sub: "1" }),
    withTransaction: async (fn: (transaction: typeof tx) => Promise<unknown>) =>
      fn(tx),
  };
});

vi.mock("@/lib/vibe/server/api/backend/realtime", () => ({
  pushRealtimeEvent: async () => undefined,
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-circle", () => ({
  ensureCircleTable: async () => undefined,
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-common", () => ({
  isBlockEitherWay: async () => false,
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-dms", () => ({
  ensureMAIAccount: async () => undefined,
  getMAIUserId: async () => null,
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-mai", () => ({
  generateMAICommentAnswer: async () => null,
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-mai-fleet", () => ({
  MAIAgentFleet: {},
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-posts-core", () => ({
  canInteractWithPost: async () => true,
  canViewPost: async () => true,
  ensurePostColumns: async () => undefined,
  ensureProfilePinnedPostsTable: async () => undefined,
  isUuid: () => true,
  stripHtmlTags: (value: string) => value,
}));

import { registerPostEngagementRoutes } from "@/lib/vibe/server/api/backend/vibe-posts-engage";

registerPostEngagementRoutes((method, paths, handler) => {
  state.handlers.push({ handler, method, paths });
});

const POST_ID = "11111111-1111-4111-8111-111111111111";
const PARENT_ID = "22222222-2222-4222-8222-222222222222";

function makeContext(body: unknown) {
  return {
    json: (payload: unknown, status = 200) => ({ payload, status }),
    req: {
      json: async () => body,
      param: () => POST_ID,
      raw: new Request("https://test.local/api/vibe/posts"),
    },
  };
}

function handlerFor(fragment: string, method = "post") {
  const found = state.handlers.find(
    ({ method: registered, paths }) =>
      registered === method && paths.some((path) => path.endsWith(fragment))
  );
  if (!found) {
    throw new Error(`Handler introuvable pour ${fragment}`);
  }
  return found.handler;
}

function reset() {
  state.bookmarkConflict = false;
  state.bookmarks.clear();
  state.bookmarksCount = 0;
  state.deleteMiss = false;
  state.executed = [];
  state.parentRows = [];
}

describe("Signets Vibe atomiques (BUG-L14)", () => {
  it("n'incrémente pas le compteur quand l'INSERT est absorbé par un conflit", async () => {
    reset();
    state.bookmarkConflict = true;

    const response = await handlerFor("/bookmark")(makeContext({}));

    expect(response.status).toBe(200);
    expect(response.payload.bookmarked).toBe(true);
    expect(state.bookmarks.size).toBe(0);
    expect(state.bookmarksCount).toBe(0);
  });

  it("incrémente exactement de +1 quand le signet est réellement créé", async () => {
    reset();

    const response = await handlerFor("/bookmark")(makeContext({}));

    expect(response.payload.bookmarked).toBe(true);
    expect(state.bookmarks.size).toBe(1);
    expect(state.bookmarksCount).toBe(1);
  });

  it("ne décrémente pas quand le DELETE ne supprime aucune ligne", async () => {
    reset();
    state.bookmarks.set(`1:${POST_ID}`, "bookmark-1");
    state.bookmarksCount = 1;
    state.deleteMiss = true;

    const response = await handlerFor("/bookmark")(
      makeContext({ desired_state: false })
    );

    expect(response.payload.bookmarked).toBe(false);
    expect(state.bookmarksCount).toBe(1);
  });
});

describe("Réponse à un commentaire Vibe (BUG-L15)", () => {
  it("filtre le parent sur le post ciblé et refuse un parent absent", async () => {
    reset();
    state.parentRows = [];

    const response = await handlerFor("/comments")(
      makeContext({
        content: "Réponse",
        parent_comment_id: PARENT_ID,
      })
    );

    expect(response.status).toBe(404);
    expect(response.payload.error).toContain("invalide pour cette publication");
    const parentQuery = state.executed.find((query) =>
      query.startsWith("SELECT ID, DEPTH, PARENT_COMMENT_ID FROM COMMENTS")
    );
    expect(parentQuery).toContain("AND POST_ID =");
    expect(
      state.executed.some((query) => query.startsWith("INSERT INTO COMMENTS"))
    ).toBe(false);
  });

  it("refuse un média de commentaire externe avant toute écriture", async () => {
    reset();

    const response = await handlerFor("/comments")(
      makeContext({
        content: "Avec une image",
        media_assets: [
          {
            media_type: "image/svg+xml",
            url: "data:image/svg+xml;base64,PHN2Zz4=",
          },
        ],
      })
    );

    expect(response.status).toBe(400);
    expect(
      state.executed.some((query) => query.startsWith("INSERT INTO COMMENTS"))
    ).toBe(false);
  });
});
