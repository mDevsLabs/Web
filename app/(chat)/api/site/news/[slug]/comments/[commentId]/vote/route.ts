import { NextResponse } from "next/server";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/require-user";
import { toggleArticleCommentVote } from "@/lib/db/queries/site-comments";
import { commentIdSchema, voteCommentSchema } from "@/lib/site/comments";
import {
  getNewsArticle,
  isPublishedNewsDate,
  isSafeNewsSlug,
} from "@/lib/site/news";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ commentId: string; slug: string }> }
): Promise<Response> {
  const { commentId, slug } = await params;
  if (!isSafeNewsSlug(slug)) {
    return errorResponse("not_found", { message: "Article introuvable." });
  }
  const article = getNewsArticle(slug);
  if (
    !article ||
    article.visibility === "hidden" ||
    !isPublishedNewsDate(article.date)
  ) {
    return errorResponse("not_found", { message: "Article introuvable." });
  }
  if (!commentIdSchema.safeParse(commentId).success) {
    return errorResponse("invalid_request", {
      message: "Identifiant de commentaire invalide.",
    });
  }

  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour voter sur un commentaire.",
    });
  }

  const limited = await enforceApiRateLimit({
    action: "article_comment_vote",
    request,
    userId: auth.userId,
  });
  if (limited) {
    return limited;
  }

  const bodyResult = await readBoundedJsonBody(
    request,
    BODY_LIMITS.SIMPLE_ACTION
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const parsed = voteCommentSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: "Vote invalide.",
    });
  }

  try {
    const result = await toggleArticleCommentVote({
      commentId,
      slug,
      userId: auth.userId,
      vote: parsed.data.vote,
    });

    if (!result.ok) {
      return errorResponse("not_found", {
        message: "Commentaire introuvable.",
      });
    }

    return NextResponse.json(
      {
        commentId: result.commentId,
        helpfulCount: result.helpfulCount,
        unhelpfulCount: result.unhelpfulCount,
        userVote: result.userVote,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    logError("POST /api/site/news/[slug]/comments/[commentId]/vote", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer votre vote pour le moment.",
    });
  }
}
