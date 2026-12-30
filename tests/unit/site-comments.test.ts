import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COMMENT_MAX_LENGTH,
  COMMENT_MIN_LENGTH,
  computeAverageRating,
  createCommentSchema,
  normalizeCommentAuthorName,
  safeAvatarUrl,
  sortRootComments,
  updateCommentSchema,
  voteCommentSchema,
} from "@/lib/site/comments";

const mocks = vi.hoisted(() => ({
  createArticleComment: vi.fn(),
  deleteArticleComment: vi.fn(),
  enforceApiRateLimit: vi.fn(async () => null),
  getMaiSessionToken: vi.fn(async () => null),
  getMaiUser: vi.fn(async () => null),
  getNewsArticle: vi.fn(),
  listArticleComments: vi.fn(),
  requireUser: vi.fn(),
  toggleArticleCommentVote: vi.fn(),
  updateArticleComment: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforceApiRateLimit: mocks.enforceApiRateLimit,
}));

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: mocks.requireUser,
}));

vi.mock("@/lib/auth/session", () => ({
  getMaiSessionToken: mocks.getMaiSessionToken,
  getMaiUser: mocks.getMaiUser,
}));

vi.mock("@/lib/db/queries/site-comments", () => ({
  createArticleComment: mocks.createArticleComment,
  deleteArticleComment: mocks.deleteArticleComment,
  listArticleComments: mocks.listArticleComments,
  toggleArticleCommentVote: mocks.toggleArticleCommentVote,
  updateArticleComment: mocks.updateArticleComment,
}));

vi.mock("@/lib/site/news", () => ({
  getNewsArticle: mocks.getNewsArticle,
  isPublishedNewsDate: (date: string) => date <= "2026-12-30",
  isSafeNewsSlug: (slug: string) =>
    /^[a-z0-9][a-z0-9._-]*$/i.test(slug) && !slug.includes(".."),
}));

import {
  DELETE as deleteComment,
  PATCH as patchComment,
} from "@/app/(chat)/api/site/news/[slug]/comments/[commentId]/route";
import { POST as voteComment } from "@/app/(chat)/api/site/news/[slug]/comments/[commentId]/vote/route";
import {
  GET as getComments,
  POST as postComment,
} from "@/app/(chat)/api/site/news/[slug]/comments/route";

const VALID_ID = "11111111-1111-4111-8111-111111111111";
const PARENT_ID = "22222222-2222-4222-8222-222222222222";

describe("lib/site/comments — validation et calculs purs", () => {
  it("calcule la moyenne uniquement sur les commentaires notés", () => {
    expect(computeAverageRating([])).toEqual({ average: null, count: 0 });
    expect(
      computeAverageRating([{ rating: null }, { rating: undefined }])
    ).toEqual({ average: null, count: 0 });
    expect(
      computeAverageRating([
        { rating: 5 },
        { rating: null },
        { rating: 4 },
        { rating: undefined },
      ])
    ).toEqual({ average: 4.5, count: 2 });
  });

  it("valide les bornes de longueur, note et vote", () => {
    expect(
      createCommentSchema.safeParse({
        message: "a".repeat(COMMENT_MIN_LENGTH - 1),
      }).success
    ).toBe(false);
    expect(
      createCommentSchema.safeParse({
        message: "a".repeat(COMMENT_MAX_LENGTH + 1),
      }).success
    ).toBe(false);
    expect(
      createCommentSchema.safeParse({ message: "Super article !", rating: 6 })
        .success
    ).toBe(false);
    expect(
      createCommentSchema.safeParse({ message: "Super article !", rating: 5 })
        .success
    ).toBe(true);
    expect(
      updateCommentSchema.safeParse({ message: "Texte modifié", rating: null })
        .success
    ).toBe(true);
    expect(voteCommentSchema.safeParse({ vote: "helpful" }).success).toBe(true);
    expect(voteCommentSchema.safeParse({ vote: "spam" }).success).toBe(false);
  });

  it("trie les commentaires racines selon le critère demandé", () => {
    const items = [
      {
        createdAt: "2026-12-01T10:00:00Z",
        helpfulCount: 1,
        id: "a",
        rating: 3,
      },
      {
        createdAt: "2026-12-03T10:00:00Z",
        helpfulCount: 2,
        id: "b",
        rating: null,
      },
      {
        createdAt: "2026-12-02T10:00:00Z",
        helpfulCount: 8,
        id: "c",
        rating: 5,
      },
    ];
    expect(sortRootComments(items, "recent").map((i) => i.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
    expect(sortRootComments(items, "oldest").map((i) => i.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
    expect(sortRootComments(items, "helpful").map((i) => i.id)).toEqual([
      "c",
      "b",
      "a",
    ]);
    expect(sortRootComments(items, "rating").map((i) => i.id)).toEqual([
      "c",
      "a",
      "b",
    ]);
  });

  it("rejette les URL d'avatar dangereuses et n'expose jamais d'e-mail brut", () => {
    expect(safeAvatarUrl("javascript:alert(1)")).toBeNull();
    expect(safeAvatarUrl("//evil.example/a.png")).toBeNull();
    expect(safeAvatarUrl("https://cdn.example.com/a.png")).toBe(
      "https://cdn.example.com/a.png"
    );
    expect(safeAvatarUrl("/images/avatar.png")).toBe("/images/avatar.png");
    expect(normalizeCommentAuthorName("alice", "alice@example.com")).toBe(
      "alice"
    );
    expect(normalizeCommentAuthorName("", "bob@example.com")).toBe("bob");
    expect(normalizeCommentAuthorName("", "")).toBe("Lecteur mAI");
  });
});

describe("Routes API /api/site/news/[slug]/comments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getNewsArticle.mockReturnValue({
      date: "2026-12-20",
      slug: "introducing-mai-3",
      visibility: "standard",
    });
    mocks.enforceApiRateLimit.mockResolvedValue(null);
    mocks.getMaiSessionToken.mockResolvedValue(null);
    mocks.getMaiUser.mockResolvedValue(null);
    mocks.requireUser.mockResolvedValue({
      user: {
        avatarUrl: "https://cdn.example.com/alice.png",
        email: "alice@example.com",
        id: "42",
        username: "alice",
      },
      userId: "42",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("GET autorise les visiteurs anonymes avec cache privé sans exposer d'e-mail", async () => {
    mocks.listArticleComments.mockResolvedValue({
      comments: [
        {
          articleSlug: "introducing-mai-3",
          authorAvatar: null,
          authorName: "alice",
          createdAt: "2026-12-21T10:00:00.000Z",
          editedAt: null,
          helpfulCount: 3,
          id: VALID_ID,
          isOwner: false,
          message: "Très clair !",
          parentId: null,
          rating: 5,
          replies: [],
          replyCount: 0,
          unhelpfulCount: 0,
          userVote: null,
        },
      ],
      hasMore: false,
      ratingAverage: 5,
      ratingCount: 1,
      sort: "recent",
      totalCount: 1,
      totalRootCount: 1,
    });

    const res = await getComments(
      new Request(
        "https://m-ai.fr/api/site/news/introducing-mai-3/comments?sort=helpful&limit=10"
      ),
      { params: Promise.resolve({ slug: "introducing-mai-3" }) }
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(
      "private, max-age=30, stale-while-revalidate=60"
    );
    const json = (await res.json()) as {
      comments: Record<string, unknown>[];
    };
    expect(json.comments[0]?.authorName).toBe("alice");
    expect(json.comments[0]?.email).toBeUndefined();
    expect(mocks.listArticleComments).toHaveBeenCalledWith({
      limit: 10,
      offset: 0,
      slug: "introducing-mai-3",
      sort: "helpful",
      viewerUserId: null,
    });
  });

  it("refuse un article masqué, futur ou un slug traversé (404)", async () => {
    mocks.getNewsArticle.mockReturnValue({
      date: "2027-02-01",
      slug: "future-post",
      visibility: "standard",
    });
    const futureRes = await getComments(
      new Request("https://m-ai.fr/api/site/news/future-post/comments"),
      { params: Promise.resolve({ slug: "future-post" }) }
    );
    expect(futureRes.status).toBe(404);

    const traversalRes = await getComments(
      new Request("https://m-ai.fr/api/site/news/../secret/comments"),
      { params: Promise.resolve({ slug: "../secret" }) }
    );
    expect(traversalRes.status).toBe(404);
  });

  it("POST exige une session, dérive l'auteur côté serveur et bloque l'imbrication > 1 niveau", async () => {
    mocks.requireUser.mockResolvedValueOnce(null);
    const unauth = await postComment(
      new Request("https://m-ai.fr/api/site/news/introducing-mai-3/comments", {
        body: JSON.stringify({ message: "Bonjour" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      }),
      { params: Promise.resolve({ slug: "introducing-mai-3" }) }
    );
    expect(unauth.status).toBe(401);

    mocks.createArticleComment.mockResolvedValueOnce({
      comment: {
        articleSlug: "introducing-mai-3",
        authorAvatar: "https://cdn.example.com/alice.png",
        authorName: "alice",
        createdAt: "2026-12-21T10:00:00.000Z",
        editedAt: null,
        helpfulCount: 0,
        id: VALID_ID,
        isOwner: true,
        message: "Bravo !",
        parentId: null,
        rating: 5,
        replies: [],
        replyCount: 0,
        unhelpfulCount: 0,
        userVote: null,
      },
      ok: true,
    });
    const created = await postComment(
      new Request("https://m-ai.fr/api/site/news/introducing-mai-3/comments", {
        body: JSON.stringify({
          authorName: "spoofed_admin",
          message: "Bravo !",
          rating: 5,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      }),
      { params: Promise.resolve({ slug: "introducing-mai-3" }) }
    );
    expect(created.status).toBe(201);
    expect(mocks.createArticleComment).toHaveBeenCalledWith(
      expect.objectContaining({
        authorName: "alice",
        message: "Bravo !",
        rating: 5,
        userId: "42",
      })
    );

    mocks.createArticleComment.mockResolvedValueOnce({
      ok: false,
      reason: "nested_reply_forbidden",
    });
    const nested = await postComment(
      new Request("https://m-ai.fr/api/site/news/introducing-mai-3/comments", {
        body: JSON.stringify({
          message: "Réponse imbriquée",
          parentId: PARENT_ID,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      }),
      { params: Promise.resolve({ slug: "introducing-mai-3" }) }
    );
    expect(nested.status).toBe(400);
  });

  it("PATCH et DELETE contrôlent l'appartenance (403 si autre compte)", async () => {
    mocks.updateArticleComment.mockResolvedValueOnce({
      ok: false,
      reason: "forbidden",
    });
    const patchRes = await patchComment(
      new Request(
        `https://m-ai.fr/api/site/news/introducing-mai-3/comments/${VALID_ID}`,
        {
          body: JSON.stringify({ message: "Piraté" }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }
      ),
      {
        params: Promise.resolve({
          commentId: VALID_ID,
          slug: "introducing-mai-3",
        }),
      }
    );
    expect(patchRes.status).toBe(403);

    mocks.deleteArticleComment.mockResolvedValueOnce({
      ok: false,
      reason: "forbidden",
    });
    const delRes = await deleteComment(
      new Request(
        `https://m-ai.fr/api/site/news/introducing-mai-3/comments/${VALID_ID}`,
        { method: "DELETE" }
      ),
      {
        params: Promise.resolve({
          commentId: VALID_ID,
          slug: "introducing-mai-3",
        }),
      }
    );
    expect(delRes.status).toBe(403);
  });

  it("POST vote valide l'entrée et renvoie les compteurs recalculés", async () => {
    mocks.toggleArticleCommentVote.mockResolvedValueOnce({
      commentId: VALID_ID,
      helpfulCount: 4,
      ok: true,
      unhelpfulCount: 1,
      userVote: "helpful",
    });
    const res = await voteComment(
      new Request(
        `https://m-ai.fr/api/site/news/introducing-mai-3/comments/${VALID_ID}/vote`,
        {
          body: JSON.stringify({ vote: "helpful" }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      ),
      {
        params: Promise.resolve({
          commentId: VALID_ID,
          slug: "introducing-mai-3",
        }),
      }
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      commentId: VALID_ID,
      helpfulCount: 4,
      unhelpfulCount: 1,
      userVote: "helpful",
    });
  });
});
