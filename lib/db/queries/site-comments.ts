import "server-only";

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  type SiteArticleComment,
  siteArticleComment,
  siteArticleCommentVote,
} from "@/lib/db/schema/site-comments";
import {
  type ArticleCommentsResponse,
  COMMENT_MAX_PAGE_SIZE,
  COMMENT_PAGE_SIZE,
  type CommentSort,
  type CommentVoteValue,
  type PublicArticleComment,
  safeAvatarUrl,
} from "@/lib/site/comments";

function toPublicComment(
  row: SiteArticleComment,
  viewerUserId: string | null,
  voteMap: Map<string, CommentVoteValue>
): PublicArticleComment {
  return {
    articleSlug: row.articleSlug,
    authorAvatar: safeAvatarUrl(row.authorAvatar),
    authorName: row.authorName,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    helpfulCount: row.helpfulCount,
    id: row.id,
    isOwner: Boolean(viewerUserId && row.userId === viewerUserId),
    message: row.message,
    parentId: row.parentId ?? null,
    rating: row.rating ?? null,
    unhelpfulCount: row.unhelpfulCount,
    userVote: voteMap.get(row.id) ?? null,
  };
}

function rootOrderBy(sort: CommentSort) {
  switch (sort) {
    case "oldest":
      return [asc(siteArticleComment.createdAt), asc(siteArticleComment.id)];
    case "helpful":
      return [
        desc(siteArticleComment.helpfulCount),
        desc(siteArticleComment.createdAt),
        desc(siteArticleComment.id),
      ];
    case "rating":
      return [
        sql`COALESCE(${siteArticleComment.rating}, 0) DESC`,
        desc(siteArticleComment.createdAt),
        desc(siteArticleComment.id),
      ];
    default:
      return [desc(siteArticleComment.createdAt), desc(siteArticleComment.id)];
  }
}

/**
 * Liste paginée des commentaires d'un article avec réponses (1 niveau) et
 * agrégats de notation calculés directement en base (Fluid CPU).
 */
export async function listArticleComments(params: {
  limit?: number;
  offset?: number;
  slug: string;
  sort?: CommentSort;
  viewerUserId?: string | null;
}): Promise<ArticleCommentsResponse> {
  const db = await dbReady();
  const sort: CommentSort = params.sort ?? "recent";
  const viewerUserId = params.viewerUserId ?? null;
  const limit =
    typeof params.limit === "number" && Number.isFinite(params.limit)
      ? Math.min(COMMENT_MAX_PAGE_SIZE, Math.max(1, Math.floor(params.limit)))
      : COMMENT_PAGE_SIZE;
  const offset =
    typeof params.offset === "number" && Number.isFinite(params.offset)
      ? Math.max(0, Math.floor(params.offset))
      : 0;

  const [statsRows, rootRows] = await Promise.all([
    db
      .select({
        ratingAverage: sql<
          string | null
        >`ROUND(AVG(${siteArticleComment.rating}) FILTER (WHERE ${siteArticleComment.parentId} IS NULL AND ${siteArticleComment.rating} BETWEEN 1 AND 5)::numeric, 1)::text`,
        ratingCount: sql<number>`COUNT(${siteArticleComment.rating}) FILTER (WHERE ${siteArticleComment.parentId} IS NULL AND ${siteArticleComment.rating} BETWEEN 1 AND 5)::int`,
        totalCount: sql<number>`COUNT(*)::int`,
        totalRootCount: sql<number>`COUNT(*) FILTER (WHERE ${siteArticleComment.parentId} IS NULL)::int`,
      })
      .from(siteArticleComment)
      .where(eq(siteArticleComment.articleSlug, params.slug)),
    db
      .select()
      .from(siteArticleComment)
      .where(
        and(
          eq(siteArticleComment.articleSlug, params.slug),
          sql`${siteArticleComment.parentId} IS NULL`
        )
      )
      .orderBy(...rootOrderBy(sort))
      .limit(limit + 1)
      .offset(offset),
  ]);

  const hasMore = rootRows.length > limit;
  const pageRoots = hasMore ? rootRows.slice(0, limit) : rootRows;
  const rootIds = pageRoots.map((row) => row.id);

  const replyRows =
    rootIds.length > 0
      ? await db
          .select()
          .from(siteArticleComment)
          .where(
            and(
              eq(siteArticleComment.articleSlug, params.slug),
              inArray(siteArticleComment.parentId, rootIds)
            )
          )
          .orderBy(
            asc(siteArticleComment.createdAt),
            asc(siteArticleComment.id)
          )
      : [];

  const allIds = [...rootIds, ...replyRows.map((row) => row.id)];
  const voteMap = new Map<string, CommentVoteValue>();

  if (viewerUserId && allIds.length > 0) {
    const votes = await db
      .select({
        commentId: siteArticleCommentVote.commentId,
        vote: siteArticleCommentVote.vote,
      })
      .from(siteArticleCommentVote)
      .where(
        and(
          eq(siteArticleCommentVote.userId, viewerUserId),
          inArray(siteArticleCommentVote.commentId, allIds)
        )
      );
    for (const row of votes) {
      voteMap.set(row.commentId, row.vote);
    }
  }

  const repliesByParent = new Map<string, PublicArticleComment[]>();
  for (const reply of replyRows) {
    if (!reply.parentId) continue;
    const list = repliesByParent.get(reply.parentId) ?? [];
    list.push(toPublicComment(reply, viewerUserId, voteMap));
    repliesByParent.set(reply.parentId, list);
  }

  const comments: PublicArticleComment[] = pageRoots.map((root) => {
    const replies = repliesByParent.get(root.id) ?? [];
    return {
      ...toPublicComment(root, viewerUserId, voteMap),
      replies,
      replyCount: replies.length,
    };
  });

  const stats = statsRows[0];
  const parsedAvg = stats?.ratingAverage ? Number(stats.ratingAverage) : null;

  return {
    comments,
    hasMore,
    ratingAverage:
      parsedAvg !== null && Number.isFinite(parsedAvg) ? parsedAvg : null,
    ratingCount: Number(stats?.ratingCount ?? 0),
    sort,
    totalCount: Number(stats?.totalCount ?? 0),
    totalRootCount: Number(stats?.totalRootCount ?? 0),
  };
}

export type CreateCommentResult =
  | { comment: PublicArticleComment; ok: true }
  | { ok: false; reason: "nested_reply_forbidden" | "parent_not_found" };

export async function createArticleComment(params: {
  authorAvatar: string | null;
  authorName: string;
  message: string;
  parentId?: string | null;
  rating?: number | null;
  slug: string;
  userId: string;
}): Promise<CreateCommentResult> {
  const db = await dbReady();
  const parentId = params.parentId ?? null;

  if (parentId) {
    const [parent] = await db
      .select({
        articleSlug: siteArticleComment.articleSlug,
        id: siteArticleComment.id,
        parentId: siteArticleComment.parentId,
      })
      .from(siteArticleComment)
      .where(
        and(
          eq(siteArticleComment.id, parentId),
          eq(siteArticleComment.articleSlug, params.slug)
        )
      )
      .limit(1);

    if (!parent) {
      return { ok: false, reason: "parent_not_found" };
    }
    if (parent.parentId !== null) {
      return { ok: false, reason: "nested_reply_forbidden" };
    }
  }

  // Les réponses ne portent jamais de note : seule une racine évalue l'article.
  const effectiveRating = parentId ? null : (params.rating ?? null);
  const [inserted] = await db
    .insert(siteArticleComment)
    .values({
      articleSlug: params.slug,
      authorAvatar: safeAvatarUrl(params.authorAvatar),
      authorName: params.authorName.slice(0, 80),
      message: params.message,
      parentId,
      rating: effectiveRating,
      userId: params.userId,
    })
    .returning();

  return {
    comment: {
      ...toPublicComment(inserted, params.userId, new Map()),
      replies: parentId ? undefined : [],
      replyCount: parentId ? undefined : 0,
    },
    ok: true,
  };
}

export type MutateCommentResult =
  | { comment: PublicArticleComment; ok: true }
  | { ok: false; reason: "forbidden" | "not_found" };

export async function updateArticleComment(params: {
  commentId: string;
  message: string;
  rating?: number | null;
  slug: string;
  userId: string;
}): Promise<MutateCommentResult> {
  const db = await dbReady();
  const [existing] = await db
    .select({
      id: siteArticleComment.id,
      parentId: siteArticleComment.parentId,
      userId: siteArticleComment.userId,
    })
    .from(siteArticleComment)
    .where(
      and(
        eq(siteArticleComment.id, params.commentId),
        eq(siteArticleComment.articleSlug, params.slug)
      )
    )
    .limit(1);

  if (!existing) {
    return { ok: false, reason: "not_found" };
  }
  if (existing.userId !== params.userId) {
    return { ok: false, reason: "forbidden" };
  }

  const now = new Date();
  const nextRating =
    existing.parentId === null
      ? params.rating === undefined
        ? undefined
        : params.rating
      : null;

  const [updated] = await db
    .update(siteArticleComment)
    .set({
      editedAt: now,
      message: params.message,
      ...(nextRating === undefined ? {} : { rating: nextRating }),
      updatedAt: now,
    })
    .where(
      and(
        eq(siteArticleComment.id, params.commentId),
        eq(siteArticleComment.userId, params.userId)
      )
    )
    .returning();

  if (!updated) {
    return { ok: false, reason: "not_found" };
  }

  const [voteRow] = await db
    .select({ vote: siteArticleCommentVote.vote })
    .from(siteArticleCommentVote)
    .where(
      and(
        eq(siteArticleCommentVote.commentId, updated.id),
        eq(siteArticleCommentVote.userId, params.userId)
      )
    )
    .limit(1);

  const voteMap = new Map<string, CommentVoteValue>();
  if (voteRow) {
    voteMap.set(updated.id, voteRow.vote);
  }

  return {
    comment: toPublicComment(updated, params.userId, voteMap),
    ok: true,
  };
}

export async function deleteArticleComment(params: {
  commentId: string;
  slug: string;
  userId: string;
}): Promise<{ ok: true } | { ok: false; reason: "forbidden" | "not_found" }> {
  const db = await dbReady();
  const [existing] = await db
    .select({
      id: siteArticleComment.id,
      userId: siteArticleComment.userId,
    })
    .from(siteArticleComment)
    .where(
      and(
        eq(siteArticleComment.id, params.commentId),
        eq(siteArticleComment.articleSlug, params.slug)
      )
    )
    .limit(1);

  if (!existing) {
    return { ok: false, reason: "not_found" };
  }
  if (existing.userId !== params.userId) {
    return { ok: false, reason: "forbidden" };
  }

  await db
    .delete(siteArticleComment)
    .where(
      and(
        eq(siteArticleComment.id, params.commentId),
        eq(siteArticleComment.userId, params.userId)
      )
    );

  return { ok: true };
}

export type VoteCommentResult =
  | {
      commentId: string;
      helpfulCount: number;
      ok: true;
      unhelpfulCount: number;
      userVote: CommentVoteValue | null;
    }
  | { ok: false; reason: "not_found" };

export async function toggleArticleCommentVote(params: {
  commentId: string;
  slug: string;
  userId: string;
  vote: CommentVoteValue;
}): Promise<VoteCommentResult> {
  const db = await dbReady();

  return await db.transaction(async (tx) => {
    const [comment] = await tx
      .select({ id: siteArticleComment.id })
      .from(siteArticleComment)
      .where(
        and(
          eq(siteArticleComment.id, params.commentId),
          eq(siteArticleComment.articleSlug, params.slug)
        )
      )
      .limit(1);

    if (!comment) {
      return { ok: false, reason: "not_found" };
    }

    const [existing] = await tx
      .select({ vote: siteArticleCommentVote.vote })
      .from(siteArticleCommentVote)
      .where(
        and(
          eq(siteArticleCommentVote.commentId, params.commentId),
          eq(siteArticleCommentVote.userId, params.userId)
        )
      )
      .limit(1);

    let nextVote: CommentVoteValue | null = params.vote;
    if (existing?.vote === params.vote) {
      await tx
        .delete(siteArticleCommentVote)
        .where(
          and(
            eq(siteArticleCommentVote.commentId, params.commentId),
            eq(siteArticleCommentVote.userId, params.userId)
          )
        );
      nextVote = null;
    } else if (existing) {
      await tx
        .update(siteArticleCommentVote)
        .set({ updatedAt: new Date(), vote: params.vote })
        .where(
          and(
            eq(siteArticleCommentVote.commentId, params.commentId),
            eq(siteArticleCommentVote.userId, params.userId)
          )
        );
    } else {
      await tx.insert(siteArticleCommentVote).values({
        commentId: params.commentId,
        userId: params.userId,
        vote: params.vote,
      });
    }

    // Recomputé dans la même transaction : zéro dérive de compteur sous concurrence.
    const [counts] = await tx
      .select({
        helpfulCount: sql<number>`COUNT(*) FILTER (WHERE ${siteArticleCommentVote.vote} = 'helpful')::int`,
        unhelpfulCount: sql<number>`COUNT(*) FILTER (WHERE ${siteArticleCommentVote.vote} = 'unhelpful')::int`,
      })
      .from(siteArticleCommentVote)
      .where(eq(siteArticleCommentVote.commentId, params.commentId));

    const helpfulCount = Number(counts?.helpfulCount ?? 0);
    const unhelpfulCount = Number(counts?.unhelpfulCount ?? 0);

    await tx
      .update(siteArticleComment)
      .set({ helpfulCount, unhelpfulCount, updatedAt: new Date() })
      .where(eq(siteArticleComment.id, params.commentId));

    return {
      commentId: params.commentId,
      helpfulCount,
      ok: true,
      unhelpfulCount,
      userVote: nextVote,
    };
  });
}
