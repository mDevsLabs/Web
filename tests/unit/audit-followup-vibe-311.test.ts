import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { mockSql, mockWithTransaction, mockVibeSql } = vi.hoisted(() => ({
  mockSql: vi.fn(),
  mockVibeSql: vi.fn(),
  mockWithTransaction: vi.fn(),
}));

vi.mock("@/lib/vibe/server/api/backend/config", () => ({
  extractToken: () => "valid-token",
  getDb: () => mockSql,
  isPaidTier: () => false,
  rateLimit: () => true,
  verifyToken: async () => ({ sub: "1" }),
  withTransaction: mockWithTransaction,
}));

vi.mock("@/lib/vibe/server/db", () => ({
  vibeSql: () => mockVibeSql,
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-posts-core", () => ({
  attachBookRefs: async () => {},
  attachPollsAndCollabs: async () => {},
  attachQuotedPosts: async () => {},
  canInteractWithPost: async () => false,
  ensurePostColumns: async () => {},
  extractBookRefIds: () => [],
  fetchPostMedia: async () => {},
  isUuid: (v: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),
  publishDuePosts: async () => {},
  stripHtmlTags: (s: string) => s,
  syncPostBookRefs: async () => {},
  visibilityFilter: () => "",
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-circle", () => ({
  ensureCircleTable: async () => {},
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-books", () => ({
  ensureBooksTables: async () => {},
}));

vi.mock("@/lib/vibe/server/api/backend/vibe-mai-fleet", () => ({
  MAIAgentFleet: {
    assessContentSafety: () => ({ isSafe: true, toxicityScore: 0 }),
  },
}));

vi.mock("@/lib/vibe/server/api/backend/realtime", () => ({
  pushRealtimeEvent: async () => {},
}));

import { registerPostCrudCoreRoutes } from "@/lib/vibe/server/api/backend/posts-crud/create-and-stats";
import { registerPostCrudManageRoutes } from "@/lib/vibe/server/api/backend/posts-crud/manage-and-drafts";
import { registerVibeUsersReadRoutes } from "@/lib/vibe/server/api/backend/users/read";
import {
  isBlockEitherWay,
  resolveHiddenUserIds,
} from "@/lib/vibe/server/api/backend/vibe-common";
import { registerVibeFeedRoutes } from "@/lib/vibe/server/api/backend/vibe-feed";
import { resolveHiddenUserIds as resolveHiddenUserIdsServer } from "@/lib/vibe/server/queries/hidden-users";

function createContext(options: {
  body?: unknown;
  params?: Record<string, string>;
  query?: Record<string, string>;
}) {
  return {
    json: (data: unknown, status = 200) => ({ data, status }),
    req: {
      json: async () => options.body ?? {},
      param: (name: string) => options.params?.[name] ?? "",
      query: (name: string) => options.query?.[name] ?? "",
      raw: new Request("https://mai-officiel.vercel.app/api/vibe/test"),
    },
  };
}

describe("Audit 3.1.1 — Vibe (C-05 fail-closed blocages & N-01 mutations atomiques)", () => {
  beforeEach(() => {
    mockSql.mockReset();
    mockVibeSql.mockReset();
    mockWithTransaction.mockReset();
  });

  describe("C-05 : resolveHiddenUserIds et recherches Vibe", () => {
    it("propage l'erreur DB au lieu de renvoyer des listes vides et échoue fermé sur isBlockEitherWay", async () => {
      mockSql.mockRejectedValueOnce(
        new Error("relation blocked_users missing")
      );
      await expect(resolveHiddenUserIds(1)).rejects.toThrow("blocked_users");

      mockVibeSql.mockRejectedValueOnce(new Error("permission denied"));
      await expect(resolveHiddenUserIdsServer(1)).rejects.toThrow(
        "permission denied"
      );

      mockSql.mockRejectedValueOnce(new Error("sql error"));
      await expect(isBlockEitherWay(1, 2)).resolves.toBe(true);
    });

    it("filtre les blocages A→B et B→A et répond 503/500 lors d'une panne de lecture des relations", async () => {
      const routes = new Map<string, (c: any) => Promise<any>>();
      const registerMulti = (method: string, paths: string[], handler: any) => {
        for (const p of paths) {
          routes.set(`${method.toUpperCase()} ${p}`, handler);
        }
      };
      registerVibeUsersReadRoutes({} as any, registerMulti);
      registerVibeFeedRoutes({} as any, registerMulti);

      const searchUsers = routes.get("GET /v1/search/users")!;
      const searchPosts = routes.get("GET /v1/search/posts")!;
      const topPosts = routes.get("GET /v1/posts/top")!;

      // Cas nominal : comptes 2 (A->B) et 3 (B->A) bloqués
      mockSql.mockImplementation(async (strings: TemplateStringsArray) => {
        const text = strings.join("?");
        if (text.includes("FROM muted_users")) return [];
        if (text.includes("FROM blocked_users")) {
          return [{ blocked_user_id: 2 }, { blocked_user_id: 3 }];
        }
        if (text.includes("FROM users u")) {
          return [
            { id: 2, username: "blocked_by_me" },
            { id: 3, username: "blocked_me" },
            { id: 4, username: "visible_user" },
          ];
        }
        if (text.includes("FROM posts p")) {
          return [
            { author_id: 2, id: "p2" },
            { author_id: 3, id: "p3" },
            { author_id: 4, id: "p4" },
          ];
        }
        return [];
      });

      const userOk = await searchUsers(createContext({ query: { q: "user" } }));
      expect(userOk.status).toBe(200);
      expect(userOk.data.users.map((u: any) => u.id)).toEqual([4]);

      const topOk = await topPosts(createContext({}));
      expect(topOk.status).toBe(200);
      expect(topOk.data.posts.map((p: any) => p.author_id)).toEqual([4]);

      // Panne SQL sur blocked_users : jamais de 200 silencieux
      mockSql.mockImplementation(async (strings: TemplateStringsArray) => {
        const text = strings.join("?");
        if (text.includes("FROM blocked_users")) {
          throw new Error("blocked_users unavailable");
        }
        return [{ author_id: 2, id: "p2" }];
      });

      const userErr = await searchUsers(
        createContext({ query: { q: "user" } })
      );
      expect(userErr.status).toBe(503);

      const postsErr = await searchPosts(createContext({ query: { q: "hi" } }));
      expect(postsErr.status).toBe(500);

      const topErr = await topPosts(createContext({}));
      expect(topErr.status).toBe(503);
    });
  });

  describe("N-01 : validation des médias avant mutation et rollback transactionnel", () => {
    it("POST refuse une URL média interdite sans ouvrir de transaction ni écrire en base", async () => {
      const routes = new Map<string, (c: any) => Promise<any>>();
      registerPostCrudCoreRoutes((method, paths, handler) => {
        for (const p of paths)
          routes.set(`${method.toUpperCase()} ${p}`, handler);
      });
      const createPost = routes.get("POST /v1/posts")!;

      mockSql.mockImplementation(async (strings: TemplateStringsArray) => {
        const text = strings.join("?");
        if (text.includes("SELECT tier FROM users")) return [{ tier: "free" }];
        return [];
      });

      const res = await createPost(
        createContext({
          body: {
            content: "Bonjour",
            media_url: "https://evil.example/payload.png",
          },
        })
      );
      expect(res.status).toBe(400);
      expect(mockWithTransaction).not.toHaveBeenCalled();
    });

    it("PATCH refuse une URL média interdite sans modifier texte, statut, audience ni médias", async () => {
      const postId = "11111111-1111-4111-8111-111111111111";
      const routes = new Map<string, (c: any) => Promise<any>>();
      registerPostCrudManageRoutes((method, paths, handler) => {
        for (const p of paths)
          routes.set(`${method.toUpperCase()} ${p}`, handler);
      });
      const updatePost = routes.get("PATCH /v1/posts/:id")!;

      mockSql.mockImplementation(async (strings: TemplateStringsArray) => {
        const text = strings.join("?");
        if (text.includes("FROM posts WHERE id =")) {
          return [
            {
              author_id: 1,
              id: postId,
              scheduled_at: null,
              status: "published",
            },
          ];
        }
        if (text.includes("SELECT tier FROM users")) return [{ tier: "free" }];
        return [];
      });

      const res = await updatePost(
        createContext({
          body: {
            content: "Modifié",
            media_assets: [{ url: "data:image/png;base64,AAAA" }],
            visibility: "private",
          },
          params: { id: postId },
        })
      );
      expect(res.status).toBe(400);
      expect(mockWithTransaction).not.toHaveBeenCalled();
    });

    it("rollback complet si l'insertion media_assets échoue après validation", async () => {
      const routes = new Map<string, (c: any) => Promise<any>>();
      registerPostCrudCoreRoutes((method, paths, handler) => {
        for (const p of paths)
          routes.set(`${method.toUpperCase()} ${p}`, handler);
      });
      const createPost = routes.get("POST /v1/posts")!;

      mockSql.mockImplementation(async (strings: TemplateStringsArray) => {
        const text = strings.join("?");
        if (text.includes("SELECT tier FROM users")) return [{ tier: "free" }];
        return [];
      });

      let committed = false;
      let rolledBack = false;
      const insertedPosts: string[] = [];
      mockWithTransaction.mockImplementation(
        async (fn: (tx: any) => Promise<any>) => {
          const tx = async (strings: TemplateStringsArray) => {
            const text = strings.join("?");
            if (text.includes("INSERT INTO posts")) {
              insertedPosts.push("draft");
              return [{ id: "22222222-2222-4222-8222-222222222222" }];
            }
            if (text.includes("INSERT INTO media_assets")) {
              throw new Error("constraint violation");
            }
            return [];
          };
          try {
            const out = await fn(tx);
            committed = true;
            return out;
          } catch (err) {
            rolledBack = true;
            insertedPosts.length = 0;
            throw err;
          }
        }
      );

      const res = await createPost(
        createContext({
          body: {
            content: "Avec média autorisé",
            media_url: "https://s3.z1storage.com/mai-storage-1/photo.png",
          },
        })
      );
      expect(res.status).toBe(500);
      expect(committed).toBe(false);
      expect(rolledBack).toBe(true);
      expect(insertedPosts).toEqual([]);
    });
  });
});
