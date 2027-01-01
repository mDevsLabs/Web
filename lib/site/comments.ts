import { z } from "zod";

/**
 * Contrats purs et validation partagée (client & serveur) pour les
 * commentaires d'articles `/site/news/[slug]`.
 *
 * Aucun import `server-only` ici : le composant client et les routes API
 * appliquent exactement les mêmes bornes.
 */

export const COMMENT_MIN_LENGTH = 2;
export const COMMENT_MAX_LENGTH = 2000;
export const COMMENT_PAGE_SIZE = 20;
export const COMMENT_MAX_PAGE_SIZE = 50;

export const COMMENT_SORT_OPTIONS = [
  "recent",
  "oldest",
  "helpful",
  "rating",
] as const;

export type CommentSort = (typeof COMMENT_SORT_OPTIONS)[number];

export const commentSortSchema = z.enum(COMMENT_SORT_OPTIONS);

export const commentIdSchema = z
  .string()
  .uuid("Identifiant de commentaire invalide.");

export const createCommentSchema = z.object({
  message: z
    .string()
    .trim()
    .min(
      COMMENT_MIN_LENGTH,
      `Le commentaire doit contenir au moins ${COMMENT_MIN_LENGTH} caractères.`
    )
    .max(
      COMMENT_MAX_LENGTH,
      `Le commentaire ne peut pas dépasser ${COMMENT_MAX_LENGTH} caractères.`
    ),
  parentId: z.string().uuid("Identifiant parent invalide.").nullish(),
  rating: z
    .number()
    .int("La note doit être un nombre entier.")
    .min(1, "La note doit être comprise entre 1 et 5.")
    .max(5, "La note doit être comprise entre 1 et 5.")
    .nullish(),
});

export const updateCommentSchema = z.object({
  message: z
    .string()
    .trim()
    .min(
      COMMENT_MIN_LENGTH,
      `Le commentaire doit contenir au moins ${COMMENT_MIN_LENGTH} caractères.`
    )
    .max(
      COMMENT_MAX_LENGTH,
      `Le commentaire ne peut pas dépasser ${COMMENT_MAX_LENGTH} caractères.`
    ),
  rating: z
    .number()
    .int("La note doit être un nombre entier.")
    .min(1, "La note doit être comprise entre 1 et 5.")
    .max(5, "La note doit être comprise entre 1 et 5.")
    .nullish(),
});

export const voteCommentSchema = z.object({
  vote: z.enum(["helpful", "unhelpful"]),
});

export type CommentVoteValue = z.infer<typeof voteCommentSchema>["vote"];

/**
 * Représentation publique d'un commentaire (sans adresse e-mail ni identifiant
 * interne d'utilisateur).
 */
export interface PublicArticleComment {
  articleSlug: string;
  authorAvatar: string | null;
  authorName: string;
  createdAt: string;
  editedAt: string | null;
  helpfulCount: number;
  id: string;
  isOwner: boolean;
  message: string;
  parentId: string | null;
  rating: number | null;
  replies?: PublicArticleComment[];
  replyCount?: number;
  unhelpfulCount: number;
  userVote: CommentVoteValue | null;
}

export interface ArticleCommentsResponse {
  comments: PublicArticleComment[];
  hasMore: boolean;
  ratingAverage: number | null;
  ratingCount: number;
  sort: CommentSort;
  totalCount: number;
  totalRootCount: number;
}

/**
 * Calcule la moyenne uniquement sur les commentaires qui portent une note
 * valide (1 à 5). L'ancienne implémentation divisait par le nombre total de
 * commentaires, faussant la moyenne dès qu'un avis était sans note.
 */
export function computeAverageRating(
  comments: ReadonlyArray<{ rating?: number | null }>
): { average: number | null; count: number } {
  let sum = 0;
  let count = 0;
  for (const comment of comments) {
    if (
      typeof comment.rating === "number" &&
      Number.isFinite(comment.rating) &&
      comment.rating >= 1 &&
      comment.rating <= 5
    ) {
      sum += comment.rating;
      count += 1;
    }
  }
  if (count === 0) {
    return { average: null, count: 0 };
  }
  return { average: Number((sum / count).toFixed(1)), count };
}

/**
 * Trie les commentaires racines selon le critère demandé.
 */
export function sortRootComments<
  T extends { createdAt: string; helpfulCount: number; rating: number | null },
>(comments: readonly T[], sort: CommentSort): T[] {
  const copy = [...comments];
  copy.sort((a, b) => {
    const timeA = new Date(a.createdAt).getTime() || 0;
    const timeB = new Date(b.createdAt).getTime() || 0;
    switch (sort) {
      case "oldest":
        return timeA - timeB;
      case "helpful":
        return b.helpfulCount - a.helpfulCount || timeB - timeA;
      case "rating": {
        const ratingA = a.rating ?? 0;
        const ratingB = b.rating ?? 0;
        return ratingB - ratingA || timeB - timeA;
      }
      default:
        return timeB - timeA;
    }
  });
  return copy;
}

/**
 * Valide qu'une URL d'avatar est affichable en toute sécurité (http/https ou
 * chemin relatif interne sans protocole dangereux ni double slash).
 */
export function safeAvatarUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Normalise le nom affiché côté serveur : jamais vide, jamais une adresse e-mail
 * complète si un nom d'utilisateur exploitable existe.
 */
export function normalizeCommentAuthorName(
  username: string | null | undefined,
  email: string | null | undefined
): string {
  const cleanUser = (username ?? "").trim();
  if (cleanUser) {
    return cleanUser.slice(0, 80);
  }
  const cleanEmail = (email ?? "").trim();
  const atIndex = cleanEmail.indexOf("@");
  if (atIndex > 0) {
    return cleanEmail.slice(0, atIndex).slice(0, 80);
  }
  return "Lecteur mAI";
}
