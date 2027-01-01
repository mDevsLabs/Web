import { NextResponse } from "next/server";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken, getMaiUser } from "@/lib/auth/session";
import {
  createArticleComment,
  listArticleComments,
} from "@/lib/db/queries/site-comments";
import {
  COMMENT_MAX_PAGE_SIZE,
  COMMENT_PAGE_SIZE,
  commentSortSchema,
  createCommentSchema,
  normalizeCommentAuthorName,
  safeAvatarUrl,
} from "@/lib/site/comments";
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

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
): Promise<Response> {
  const { slug } = await params;
  if (!resolvePublishedArticle(slug)) {
    return errorResponse("not_found", {
      message: "Article introuvable.",
    });
  }

  const url = new URL(request.url);
  const sortParsed = commentSortSchema.safeParse(
    url.searchParams.get("sort") ?? "recent"
  );
  const sort = sortParsed.success ? sortParsed.data : "recent";

  const rawLimit = Number(url.searchParams.get("limit"));
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(COMMENT_MAX_PAGE_SIZE, Math.floor(rawLimit))
      : COMMENT_PAGE_SIZE;

  const rawOffset = Number(url.searchParams.get("offset"));
  const offset =
    Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;

  try {
    // Lecture de session douce : zéro appel auth/DB pour un visiteur anonyme.
    const token = await getMaiSessionToken();
    const viewer = token ? await getMaiUser(token) : null;
    const viewerUserId = viewer?.id ?? null;

    const data = await listArticleComments({
      limit,
      offset,
      slug,
      sort,
      viewerUserId,
    });

    return NextResponse.json(data, {
      headers: {
        // `private` systématique sur une route qui inspecte la session
        // (évite tout partage inter-utilisateur d'états `isOwner`/`userVote`).
        "Cache-Control": viewerUserId
          ? "private, no-store"
          : "private, max-age=30, stale-while-revalidate=60",
      },
    });
  } catch (error) {
    logError("GET /api/site/news/[slug]/comments", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger les commentaires pour le moment.",
    });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
): Promise<Response> {
  const { slug } = await params;
  if (!resolvePublishedArticle(slug)) {
    return errorResponse("not_found", {
      message: "Article introuvable.",
    });
  }

  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour publier un commentaire.",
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

  const parsed = createCommentSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message:
        parsed.error.issues[0]?.message ?? "Données de commentaire invalides.",
    });
  }

  try {
    const result = await createArticleComment({
      authorAvatar: safeAvatarUrl(auth.user.avatarUrl),
      authorName: normalizeCommentAuthorName(
        auth.user.username,
        auth.user.email
      ),
      message: parsed.data.message,
      parentId: parsed.data.parentId ?? null,
      rating: parsed.data.rating ?? null,
      slug,
      userId: auth.userId,
    });

    if (!result.ok) {
      if (result.reason === "parent_not_found") {
        return errorResponse("not_found", {
          message: "Le commentaire parent est introuvable.",
        });
      }
      return errorResponse("invalid_request", {
        message: "Les réponses sont limitées à un seul niveau.",
      });
    }

    return NextResponse.json(
      { comment: result.comment },
      { headers: { "Cache-Control": "private, no-store" }, status: 201 }
    );
  } catch (error) {
    logError("POST /api/site/news/[slug]/comments", error);
    return errorResponse("internal_error", {
      message: "Impossible de publier votre commentaire pour le moment.",
    });
  }
}
