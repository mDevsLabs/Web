import { NextResponse } from "next/server";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/require-user";
import {
  deleteArticleComment,
  updateArticleComment,
} from "@/lib/db/queries/site-comments";
import { commentIdSchema, updateCommentSchema } from "@/lib/site/comments";
import {
  getNewsArticle,
  isPublishedNewsDate,
  isSafeNewsSlug,
} from "@/lib/site/news";

function resolvePublishedArticle(slug: string) {
  if (!isSafeNewsSlug(slug)) {
    return null;
  }
  const article = getNewsArticle(slug);
  if (
    !article ||
    article.visibility === "hidden" ||
    !isPublishedNewsDate(article.date)
  ) {
    return null;
  }
  return article;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ commentId: string; slug: string }> }
): Promise<Response> {
  const { commentId, slug } = await params;
  if (!resolvePublishedArticle(slug)) {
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
      message: "Connectez-vous pour modifier votre commentaire.",
    });
  }

  const limited = await enforceApiRateLimit({
    action: "article_comment",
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

  const parsed = updateCommentSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message:
        parsed.error.issues[0]?.message ?? "Données de modification invalides.",
    });
  }

  try {
    const result = await updateArticleComment({
      commentId,
      message: parsed.data.message,
      rating: parsed.data.rating,
      slug,
      userId: auth.userId,
    });

    if (!result.ok) {
      return result.reason === "forbidden"
        ? errorResponse("access_denied", {
            message: "Vous ne pouvez modifier que vos propres commentaires.",
          })
        : errorResponse("not_found", {
            message: "Commentaire introuvable.",
          });
    }

    return NextResponse.json(
      { comment: result.comment },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    logError("PATCH /api/site/news/[slug]/comments/[commentId]", error);
    return errorResponse("internal_error", {
      message: "Impossible de mettre à jour votre commentaire.",
    });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ commentId: string; slug: string }> }
): Promise<Response> {
  const { commentId, slug } = await params;
  if (!resolvePublishedArticle(slug)) {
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
      message: "Connectez-vous pour supprimer votre commentaire.",
    });
  }

  const limited = await enforceApiRateLimit({
    action: "article_comment",
    request,
    userId: auth.userId,
  });
  if (limited) {
    return limited;
  }

  try {
    const result = await deleteArticleComment({
      commentId,
      slug,
      userId: auth.userId,
    });

    if (!result.ok) {
      return result.reason === "forbidden"
        ? errorResponse("access_denied", {
            message: "Vous ne pouvez supprimer que vos propres commentaires.",
          })
        : errorResponse("not_found", {
            message: "Commentaire introuvable.",
          });
    }

    return NextResponse.json(
      { deleted: true, id: commentId },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    logError("DELETE /api/site/news/[slug]/comments/[commentId]", error);
    return errorResponse("internal_error", {
      message: "Impossible de supprimer votre commentaire.",
    });
  }
}
