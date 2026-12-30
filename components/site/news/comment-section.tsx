"use client";

import {
  AlertCircleIcon,
  CornerDownRightIcon,
  EditIcon,
  Loader2Icon,
  LogInIcon,
  MessageCircleIcon,
  SendIcon,
  StarIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  Trash2Icon,
  UserPlusIcon,
  XIcon,
} from "@mdevs/icons";
import Image from "next/image";
import { useCallback, useId, useState } from "react";
import useSWR from "swr";
import { useAuth } from "@/components/site/auth-provider";
import { HostLink } from "@/components/site/router";
import { toast } from "@/components/site/ui/toast-provider";
import { SITE_API_ROUTES } from "@/lib/site/api-routes";
import {
  type ArticleCommentsResponse,
  COMMENT_MAX_LENGTH,
  COMMENT_MIN_LENGTH,
  COMMENT_PAGE_SIZE,
  type CommentSort,
  type CommentVoteValue,
  type PublicArticleComment,
  safeAvatarUrl,
} from "@/lib/site/comments";
import { formatDisplayDate } from "@/lib/site/date-format";

const SORT_LABELS: ReadonlyArray<{ id: CommentSort; label: string }> = [
  { id: "recent", label: "Plus récents" },
  { id: "oldest", label: "Plus anciens" },
  { id: "helpful", label: "Plus utiles" },
  { id: "rating", label: "Mieux notés" },
];

async function fetchComments(url: string): Promise<ArticleCommentsResponse> {
  const response = await fetch(url, { credentials: "same-origin" });
  const data = (await response.json().catch(() => null)) as
    | (ArticleCommentsResponse & { message?: string })
    | null;
  if (!response.ok || !data) {
    throw new Error(data?.message || "Impossible de charger les commentaires.");
  }
  return data;
}

function readApiError(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object") {
    const record = payload as { error?: unknown; message?: unknown };
    if (typeof record.message === "string" && record.message.trim()) {
      return record.message;
    }
    if (typeof record.error === "string" && record.error.trim()) {
      return record.error;
    }
  }
  return fallback;
}

function CommentAvatar({
  avatarUrl,
  name,
  size = "md",
}: {
  avatarUrl: string | null | undefined;
  name: string;
  size?: "md" | "sm";
}) {
  const safeSrc = safeAvatarUrl(avatarUrl);
  const dimension = size === "sm" ? 36 : 44;
  const boxClass = size === "sm" ? "h-9 w-9 text-xs" : "h-11 w-11 text-sm";
  if (safeSrc) {
    return (
      <Image
        alt={name}
        className={`${boxClass} shrink-0 rounded-full border border-orange-200/80 bg-white object-cover dark:border-orange-500/40 dark:bg-zinc-900`}
        height={dimension}
        src={safeSrc}
        unoptimized
        width={dimension}
      />
    );
  }
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase()
    .slice(0, 2);
  return (
    <div
      aria-hidden="true"
      className={`${boxClass} flex shrink-0 items-center justify-center rounded-full border border-orange-200/80 bg-gradient-to-br from-orange-400 to-orange-600 font-semibold text-white dark:border-orange-500/40`}
    >
      {initials || "M"}
    </div>
  );
}

function StarRatingDisplay({
  rating,
  size = "sm",
}: {
  rating: number;
  size?: "md" | "sm";
}) {
  const iconClass = size === "md" ? "h-4 w-4" : "h-3.5 w-3.5";
  return (
    <div
      aria-label={`Note : ${rating} sur 5`}
      className="inline-flex items-center gap-0.5"
      role="img"
    >
      {[1, 2, 3, 4, 5].map((value) => (
        <StarIcon
          aria-hidden="true"
          className={`${iconClass} ${
            value <= Math.round(rating)
              ? "fill-orange-500 text-orange-500"
              : "text-slate-300 dark:text-zinc-600"
          }`}
          key={value}
        />
      ))}
    </div>
  );
}

function StarRatingPicker({
  disabled,
  labelId,
  onChange,
  value,
}: {
  disabled?: boolean;
  labelId: string;
  onChange: (next: number) => void;
  value: number;
}) {
  const [hovered, setHovered] = useState(0);
  const displayed = hovered || value;

  return (
    <fieldset
      aria-labelledby={labelId}
      className="m-0 flex flex-wrap items-center gap-1.5 border-0 p-0"
      onMouseLeave={() => setHovered(0)}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const active = star <= displayed;
        return (
          <button
            aria-label={`${star} étoile${star > 1 ? "s" : ""} sur 5${
              value === star ? " (cliquer pour retirer)" : ""
            }`}
            aria-pressed={value === star}
            className={`inline-flex h-10 w-10 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:cursor-not-allowed disabled:opacity-50 ${
              active
                ? "border-orange-500 bg-orange-50 text-orange-500 dark:border-orange-400 dark:bg-orange-500/20 dark:text-orange-400"
                : "border-slate-200 bg-white text-slate-400 hover:border-orange-300 hover:text-orange-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-500 dark:hover:border-orange-500/60"
            }`}
            disabled={disabled}
            key={star}
            onClick={() => onChange(value === star ? 0 : star)}
            onMouseEnter={() => setHovered(star)}
            type="button"
          >
            <StarIcon
              aria-hidden="true"
              className={`h-5 w-5 ${active ? "fill-current" : ""}`}
            />
          </button>
        );
      })}
      {value > 0 && (
        <button
          className="ml-1 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          disabled={disabled}
          onClick={() => onChange(0)}
          type="button"
        >
          <XIcon aria-hidden="true" className="h-3.5 w-3.5" />
          Retirer la note
        </button>
      )}
    </fieldset>
  );
}

function CommentComposer({
  allowRating = true,
  autoFocus = false,
  initialMessage = "",
  initialRating = 0,
  onCancel,
  onSubmit,
  placeholder = "Partagez votre avis constructif sur cet article…",
  submitLabel,
  submitting,
  title,
}: {
  allowRating?: boolean;
  autoFocus?: boolean;
  initialMessage?: string;
  initialRating?: number;
  onCancel?: () => void;
  onSubmit: (payload: {
    message: string;
    rating: number | null;
  }) => Promise<boolean>;
  placeholder?: string;
  submitLabel: string;
  submitting: boolean;
  title?: string;
}) {
  const [message, setMessage] = useState(initialMessage);
  const [rating, setRating] = useState(initialRating);
  const [error, setError] = useState<string | null>(null);
  const textareaId = useId();
  const ratingLabelId = useId();

  const trimmedLength = message.trim().length;
  const remaining = COMMENT_MAX_LENGTH - message.length;
  const isInvalid =
    trimmedLength < COMMENT_MIN_LENGTH || message.length > COMMENT_MAX_LENGTH;

  const submitForm = useCallback(async () => {
    setError(null);
    const trimmed = message.trim();
    if (trimmed.length < COMMENT_MIN_LENGTH) {
      setError(
        `Votre message doit contenir au moins ${COMMENT_MIN_LENGTH} caractères.`
      );
      return;
    }
    if (trimmed.length > COMMENT_MAX_LENGTH) {
      setError(
        `Votre message ne peut pas dépasser ${COMMENT_MAX_LENGTH} caractères.`
      );
      return;
    }
    const ok = await onSubmit({
      message: trimmed,
      rating: allowRating && rating > 0 ? rating : null,
    });
    if (ok) {
      setMessage("");
      setRating(0);
    }
  }, [allowRating, message, onSubmit, rating]);

  return (
    <form
      className="space-y-4 rounded-2xl border border-white/60 bg-white/50 p-4 backdrop-blur-md sm:p-6 dark:border-zinc-800 dark:bg-zinc-900/60"
      onSubmit={(event) => {
        event.preventDefault();
        void submitForm();
      }}
    >
      {title && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-slate-800 dark:text-zinc-100">
            {title}
          </p>
          {onCancel && (
            <button
              className="rounded-full p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              onClick={onCancel}
              type="button"
            >
              <XIcon aria-hidden="true" className="h-4 w-4" />
              <span className="sr-only">Annuler</span>
            </button>
          )}
        </div>
      )}

      {allowRating && (
        <div>
          <span
            className="mb-2 block text-sm font-medium text-slate-700 dark:text-zinc-300"
            id={ratingLabelId}
          >
            Note (optionnel)
          </span>
          <StarRatingPicker
            disabled={submitting}
            labelId={ratingLabelId}
            onChange={setRating}
            value={rating}
          />
        </div>
      )}

      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <label
            className="text-sm font-medium text-slate-700 dark:text-zinc-300"
            htmlFor={textareaId}
          >
            {allowRating ? "Commentaire" : "Réponse"}
          </label>
          <span
            className={`text-xs tabular-nums ${
              remaining < 100
                ? "font-medium text-orange-600 dark:text-orange-400"
                : "text-slate-500 dark:text-zinc-400"
            }`}
          >
            {message.length} / {COMMENT_MAX_LENGTH}
          </span>
        </div>
        <textarea
          autoFocus={autoFocus}
          className="w-full resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500"
          disabled={submitting}
          id={textareaId}
          maxLength={COMMENT_MAX_LENGTH}
          onChange={(event) => {
            setMessage(event.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              void submitForm();
            }
          }}
          placeholder={placeholder}
          rows={allowRating ? 4 : 3}
          value={message}
        />
        <p className="mt-1.5 text-xs text-slate-500 dark:text-zinc-400">
          Astuce : appuyez sur Ctrl+Entrée (ou ⌘+Entrée) pour publier.
        </p>
      </div>

      {error && (
        <p
          aria-live="polite"
          className="flex items-center gap-1.5 text-sm text-red-600 dark:text-red-400"
          role="alert"
        >
          <AlertCircleIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          className="inline-flex items-center gap-2 rounded-full bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:ring-offset-zinc-950"
          disabled={submitting || isInvalid}
          type="submit"
        >
          {submitting ? (
            <Loader2Icon aria-hidden="true" className="h-4 w-4 animate-spin" />
          ) : (
            <SendIcon aria-hidden="true" className="h-4 w-4" />
          )}
          {submitLabel}
        </button>
        {onCancel && (
          <button
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            disabled={submitting}
            onClick={onCancel}
            type="button"
          >
            Annuler
          </button>
        )}
      </div>
    </form>
  );
}

function CommentCard({
  comment,
  currentUserAvatar,
  isAuthenticated,
  isReply = false,
  onDelete,
  onEditSubmit,
  onReplySubmit,
  onVote,
  submittingId,
}: {
  comment: PublicArticleComment;
  currentUserAvatar?: string;
  isAuthenticated: boolean;
  isReply?: boolean;
  onDelete: (id: string) => Promise<void>;
  onEditSubmit: (
    id: string,
    payload: { message: string; rating: number | null }
  ) => Promise<boolean>;
  onReplySubmit: (
    parentId: string,
    payload: { message: string; rating: number | null }
  ) => Promise<boolean>;
  onVote: (id: string, vote: CommentVoteValue) => Promise<void>;
  submittingId: string | null;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [isReplying, setIsReplying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isBusy = submittingId === comment.id;
  const formattedCreated = formatDisplayDate(comment.createdAt, {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    year: "numeric",
  });
  const formattedEdited = comment.editedAt
    ? formatDisplayDate(comment.editedAt, {
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        month: "short",
        year: "numeric",
      })
    : null;
  const displayAvatar =
    comment.isOwner && currentUserAvatar
      ? currentUserAvatar
      : comment.authorAvatar;

  return (
    <article
      className={
        isReply
          ? "rounded-xl border border-slate-200/70 bg-white/50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40"
          : "rounded-2xl border border-white/60 bg-white/45 p-5 backdrop-blur-md transition-shadow hover:shadow-md sm:p-6 dark:border-zinc-800 dark:bg-zinc-900/60"
      }
    >
      <div className="mb-3 flex items-start gap-3">
        <CommentAvatar
          avatarUrl={displayAvatar}
          name={comment.authorName}
          size={isReply ? "sm" : "md"}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="truncate font-semibold text-slate-900 dark:text-zinc-100">
                {comment.authorName}
              </h4>
              {comment.isOwner && (
                <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-medium text-orange-700 dark:bg-orange-500/20 dark:text-orange-300">
                  Vous
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
              <time dateTime={comment.createdAt}>{formattedCreated}</time>
              {formattedEdited && (
                <span title={`Modifié le ${formattedEdited}`}>· modifié</span>
              )}
            </div>
          </div>

          {!isReply && comment.rating !== null && (
            <div className="mt-1 flex items-center gap-1.5">
              <StarRatingDisplay rating={comment.rating} />
              <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                {comment.rating}/5
              </span>
            </div>
          )}
        </div>
      </div>

      {isEditing ? (
        <CommentComposer
          allowRating={!isReply}
          autoFocus
          initialMessage={comment.message}
          initialRating={comment.rating ?? 0}
          onCancel={() => setIsEditing(false)}
          onSubmit={async (payload) => {
            const ok = await onEditSubmit(comment.id, payload);
            if (ok) setIsEditing(false);
            return ok;
          }}
          submitLabel="Enregistrer"
          submitting={isBusy}
          title="Modifier votre commentaire"
        />
      ) : (
        <p className="mb-4 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700 sm:text-[15px] dark:text-zinc-300">
          {comment.message}
        </p>
      )}

      {!isEditing && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3 dark:border-zinc-800">
          <button
            aria-pressed={comment.userVote === "helpful"}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-50 ${
              comment.userVote === "helpful"
                ? "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300"
                : "text-slate-600 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
            }`}
            disabled={isBusy}
            onClick={() => void onVote(comment.id, "helpful")}
            type="button"
          >
            <ThumbsUpIcon aria-hidden="true" className="h-3.5 w-3.5" />
            Utile ({comment.helpfulCount})
          </button>

          <button
            aria-pressed={comment.userVote === "unhelpful"}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-50 ${
              comment.userVote === "unhelpful"
                ? "bg-slate-200 text-slate-800 dark:bg-zinc-700 dark:text-zinc-100"
                : "text-slate-600 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
            }`}
            disabled={isBusy}
            onClick={() => void onVote(comment.id, "unhelpful")}
            type="button"
          >
            <ThumbsDownIcon aria-hidden="true" className="h-3.5 w-3.5" />
            Inutile ({comment.unhelpfulCount})
          </button>

          {!isReply && isAuthenticated && (
            <button
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
              onClick={() => setIsReplying((prev) => !prev)}
              type="button"
            >
              <CornerDownRightIcon aria-hidden="true" className="h-3.5 w-3.5" />
              Répondre
            </button>
          )}

          {comment.isOwner && !confirmDelete && (
            <>
              <button
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                disabled={isBusy}
                onClick={() => setIsEditing(true)}
                type="button"
              >
                <EditIcon aria-hidden="true" className="h-3.5 w-3.5" />
                Modifier
              </button>
              <button
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-red-50 hover:text-red-700 dark:text-zinc-300 dark:hover:bg-red-950/50 dark:hover:text-red-300"
                disabled={isBusy}
                onClick={() => setConfirmDelete(true)}
                type="button"
              >
                <Trash2Icon aria-hidden="true" className="h-3.5 w-3.5" />
                Supprimer
              </button>
            </>
          )}

          {comment.isOwner && confirmDelete && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-1 dark:bg-red-950/40">
              <span className="text-xs font-medium text-red-700 dark:text-red-300">
                Supprimer ?
              </span>
              <button
                className="rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                disabled={isBusy}
                onClick={() => void onDelete(comment.id)}
                type="button"
              >
                Confirmer
              </button>
              <button
                className="rounded-full px-2 py-0.5 text-xs font-medium text-slate-600 hover:bg-white dark:text-zinc-300 dark:hover:bg-zinc-800"
                disabled={isBusy}
                onClick={() => setConfirmDelete(false)}
                type="button"
              >
                Annuler
              </button>
            </div>
          )}
        </div>
      )}

      {isReplying && !isReply && (
        <div className="mt-4 border-l-2 border-orange-300 pl-4 dark:border-orange-500/50">
          <CommentComposer
            allowRating={false}
            autoFocus
            onCancel={() => setIsReplying(false)}
            onSubmit={async (payload) => {
              const ok = await onReplySubmit(comment.id, payload);
              if (ok) setIsReplying(false);
              return ok;
            }}
            placeholder={`Répondre à ${comment.authorName}…`}
            submitLabel="Publier la réponse"
            submitting={submittingId === `reply:${comment.id}`}
            title={`Répondre à ${comment.authorName}`}
          />
        </div>
      )}

      {!isReply && comment.replies && comment.replies.length > 0 && (
        <div className="mt-4 space-y-3 border-l-2 border-slate-200 pl-4 dark:border-zinc-700">
          {comment.replies.map((reply) => (
            <CommentCard
              comment={reply}
              currentUserAvatar={currentUserAvatar}
              isAuthenticated={isAuthenticated}
              isReply
              key={reply.id}
              onDelete={onDelete}
              onEditSubmit={onEditSubmit}
              onReplySubmit={onReplySubmit}
              onVote={onVote}
              submittingId={submittingId}
            />
          ))}
        </div>
      )}
    </article>
  );
}

export function CommentSection({ articleSlug }: { articleSlug: string }) {
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const [sort, setSort] = useState<CommentSort>("recent");
  const [limit, setLimit] = useState<number>(COMMENT_PAGE_SIZE);
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const nextPath = `/site/news/${articleSlug}`;
  const listUrl = `${SITE_API_ROUTES.articleComments(articleSlug)}?sort=${sort}&limit=${limit}`;

  const { data, error, isLoading, mutate } = useSWR<ArticleCommentsResponse>(
    listUrl,
    fetchComments,
    { revalidateOnFocus: false }
  );

  const comments = data?.comments ?? [];
  const totalCount = data?.totalCount ?? 0;
  const ratingAverage = data?.ratingAverage ?? null;
  const ratingCount = data?.ratingCount ?? 0;

  const handleCreate = useCallback(
    async (
      payload: { message: string; rating: number | null },
      parentId: string | null = null
    ): Promise<boolean> => {
      setSubmittingId(parentId ? `reply:${parentId}` : "root");
      try {
        const response = await fetch(
          SITE_API_ROUTES.articleComments(articleSlug),
          {
            body: JSON.stringify({
              message: payload.message,
              parentId,
              rating: parentId ? null : payload.rating,
            }),
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            method: "POST",
          }
        );
        const body = await response.json().catch(() => null);
        if (!response.ok) {
          toast.error(
            readApiError(body, "Impossible de publier le commentaire.")
          );
          return false;
        }
        toast.success(parentId ? "Réponse publiée !" : "Commentaire publié !");
        await mutate();
        return true;
      } catch {
        toast.error("Erreur réseau : publication impossible.");
        return false;
      } finally {
        setSubmittingId(null);
      }
    },
    [articleSlug, mutate]
  );

  const handleEdit = useCallback(
    async (
      commentId: string,
      payload: { message: string; rating: number | null }
    ): Promise<boolean> => {
      setSubmittingId(commentId);
      try {
        const response = await fetch(
          SITE_API_ROUTES.articleComment(articleSlug, commentId),
          {
            body: JSON.stringify({
              message: payload.message,
              rating: payload.rating,
            }),
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            method: "PATCH",
          }
        );
        const body = await response.json().catch(() => null);
        if (!response.ok) {
          toast.error(
            readApiError(body, "Impossible de mettre à jour le commentaire.")
          );
          return false;
        }
        toast.success("Commentaire mis à jour !");
        await mutate();
        return true;
      } catch {
        toast.error("Erreur réseau : mise à jour impossible.");
        return false;
      } finally {
        setSubmittingId(null);
      }
    },
    [articleSlug, mutate]
  );

  const handleDelete = useCallback(
    async (commentId: string): Promise<void> => {
      setSubmittingId(commentId);
      try {
        const response = await fetch(
          SITE_API_ROUTES.articleComment(articleSlug, commentId),
          {
            credentials: "same-origin",
            method: "DELETE",
          }
        );
        const body = await response.json().catch(() => null);
        if (!response.ok) {
          toast.error(
            readApiError(body, "Impossible de supprimer le commentaire.")
          );
          return;
        }
        toast.success("Commentaire supprimé !");
        await mutate();
      } catch {
        toast.error("Erreur réseau : suppression impossible.");
      } finally {
        setSubmittingId(null);
      }
    },
    [articleSlug, mutate]
  );

  const handleVote = useCallback(
    async (commentId: string, vote: CommentVoteValue): Promise<void> => {
      if (!isAuthenticated) {
        toast.error("Connectez-vous pour voter sur un commentaire.");
        return;
      }
      setSubmittingId(commentId);
      try {
        const response = await fetch(
          SITE_API_ROUTES.articleCommentVote(articleSlug, commentId),
          {
            body: JSON.stringify({ vote }),
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            method: "POST",
          }
        );
        const body = await response.json().catch(() => null);
        if (!response.ok) {
          toast.error(
            readApiError(body, "Impossible d'enregistrer votre vote.")
          );
          return;
        }
        await mutate();
      } catch {
        toast.error("Erreur réseau : vote impossible.");
      } finally {
        setSubmittingId(null);
      }
    },
    [articleSlug, isAuthenticated, mutate]
  );

  return (
    <section aria-labelledby="comments-heading" className="mt-16 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h3
            className="mb-1 flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-zinc-100"
            id="comments-heading"
          >
            <MessageCircleIcon
              aria-hidden="true"
              className="h-6 w-6 text-orange-500"
            />
            Commentaires ({totalCount})
          </h3>
          <p className="text-sm text-slate-600 dark:text-zinc-400">
            Partagez votre avis et échangez avec les lecteurs.
          </p>
        </div>

        {ratingAverage !== null && ratingCount > 0 && (
          <div className="rounded-2xl border border-white/60 bg-white/40 px-4 py-2.5 text-right backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-900/60">
            <div className="mb-1 text-xs font-medium text-slate-600 dark:text-zinc-400">
              Note moyenne ({ratingCount} avis)
            </div>
            <div className="flex items-center justify-end gap-2">
              <StarRatingDisplay rating={ratingAverage} size="md" />
              <span className="font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                {ratingAverage.toLocaleString("fr-FR", {
                  maximumFractionDigits: 1,
                  minimumFractionDigits: 1,
                })}
                /5
              </span>
            </div>
          </div>
        )}
      </div>

      {authLoading ? (
        <div className="rounded-2xl border border-white/60 bg-white/40 p-6 text-sm text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
          Chargement de la session…
        </div>
      ) : isAuthenticated && user ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 text-sm text-slate-600 dark:text-zinc-400">
            <CommentAvatar
              avatarUrl={user.avatarUrl}
              name={user.username || user.email}
              size="sm"
            />
            <span>
              Publication en tant que{" "}
              <strong className="font-semibold text-slate-900 dark:text-zinc-100">
                {user.username || "Lecteur mAI"}
              </strong>{" "}
              (votre e-mail reste privé)
            </span>
          </div>
          <CommentComposer
            onSubmit={(payload) => handleCreate(payload, null)}
            submitLabel="Publier le commentaire"
            submitting={submittingId === "root"}
          />
        </div>
      ) : (
        <div className="space-y-4 rounded-2xl border border-white/60 bg-white/45 p-6 text-center backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-900/60">
          <p className="font-medium text-slate-800 dark:text-zinc-100">
            Connectez-vous avec votre compte mAI pour commenter.
          </p>
          <p className="text-sm text-slate-600 dark:text-zinc-400">
            Seul votre nom d&apos;utilisateur est affiché publiquement ; votre
            adresse e-mail n&apos;est jamais exposée.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <HostLink
              className="inline-flex items-center gap-2 rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              href={`/login?redirectUrl=${encodeURIComponent(nextPath)}`}
            >
              <LogInIcon aria-hidden="true" className="h-4 w-4" />
              Se connecter
            </HostLink>
            <HostLink
              className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 px-5 py-2.5 text-sm font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              href={`/register?redirectUrl=${encodeURIComponent(nextPath)}`}
            >
              <UserPlusIcon aria-hidden="true" className="h-4 w-4" />
              Créer un compte
            </HostLink>
          </div>
        </div>
      )}

      {comments.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-medium text-slate-500 dark:text-zinc-400">
            Trier par :
          </span>
          {SORT_LABELS.map((option) => (
            <button
              aria-pressed={sort === option.id}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                sort === option.id
                  ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                  : "border-slate-200 bg-white/60 text-slate-700 hover:bg-white dark:border-zinc-700 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
              }`}
              key={option.id}
              onClick={() => {
                setSort(option.id);
                setLimit(COMMENT_PAGE_SIZE);
              }}
              type="button"
            >
              {option.label}
            </button>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-white/60 bg-white/40 py-10 text-sm text-slate-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
          <Loader2Icon aria-hidden="true" className="h-4 w-4 animate-spin" />
          Chargement des commentaires…
        </div>
      ) : error ? (
        <div
          className="space-y-3 rounded-2xl border border-red-200 bg-red-50/70 p-6 text-center dark:border-red-900/60 dark:bg-red-950/30"
          role="alert"
        >
          <p className="text-sm font-medium text-red-700 dark:text-red-300">
            {error instanceof Error
              ? error.message
              : "Impossible de charger les commentaires."}
          </p>
          <button
            className="inline-flex items-center gap-2 rounded-full border border-red-300 bg-white px-4 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-800 dark:bg-zinc-900 dark:text-red-300 dark:hover:bg-red-950/60"
            onClick={() => void mutate()}
            type="button"
          >
            Réessayer
          </button>
        </div>
      ) : comments.length > 0 ? (
        <div className="space-y-4">
          {comments.map((comment) => (
            <CommentCard
              comment={comment}
              currentUserAvatar={user?.avatarUrl}
              isAuthenticated={isAuthenticated}
              key={comment.id}
              onDelete={handleDelete}
              onEditSubmit={handleEdit}
              onReplySubmit={(parentId, payload) =>
                handleCreate(payload, parentId)
              }
              onVote={handleVote}
              submittingId={submittingId}
            />
          ))}

          {data?.hasMore && (
            <div className="pt-2 text-center">
              <button
                className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white/70 px-5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-white dark:border-zinc-700 dark:bg-zinc-900/70 dark:text-zinc-200 dark:hover:bg-zinc-800"
                onClick={() => setLimit((prev) => prev + COMMENT_PAGE_SIZE)}
                type="button"
              >
                Afficher plus de commentaires
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-white/60 bg-white/40 py-12 text-center backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-900/60">
          <MessageCircleIcon
            aria-hidden="true"
            className="mx-auto mb-3 h-10 w-10 text-slate-400 dark:text-zinc-500"
          />
          <h4 className="mb-1 text-lg font-medium text-slate-800 dark:text-zinc-100">
            Soyez le premier à commenter
          </h4>
          <p className="text-sm text-slate-600 dark:text-zinc-400">
            Partagez votre avis et échangez avec les autres lecteurs.
          </p>
        </div>
      )}
    </section>
  );
}
