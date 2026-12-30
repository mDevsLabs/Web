/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — POST CARD (src/components/feed/PostCard.tsx)
 * Multi-Image Grid (up to 5), Video Player (up to 2) & Unlimited Content
 * ============================================================================
 */

import {
  CalendarClockIcon as CalendarClock,
  HeartIcon as Heart,
  LockIcon as Lock,
  MoreHorizontalIcon as MoreHorizontal,
  PinIcon as Pin,
  SparklesIcon as Sparkles,
  UsersIcon as Users,
  XIcon as X,
} from "@mdevs/icons";
import { motion } from "framer-motion";
import React from "react";
import { ProfileAvatar } from "@/components/vibe/common/ProfileAvatar";
import { RichContent } from "@/components/vibe/common/RichContent";
import { VerifiedBadge } from "@/components/vibe/common/VerifiedBadge";
import { BookRefCard } from "@/components/vibe/feed/BookRefCard";
import { ProfileStoryRing } from "@/components/vibe/stories/ProfileStoryRing";
import { downloadMedia, shareMedia } from "@/lib/vibe/services/mediaActions";
import {
  formatTimeAgo,
  PostCardBottom,
  PostCardMenu,
  PostCardModals,
  type PostCardProps,
} from "./PostCardBottom";
import { PostCardTranslation } from "./PostCardTranslation";
import { resolvePostCardMedia } from "./post-card-media";
import { usePostCardActions } from "./use-post-card-actions";

export const PostCardBase: React.FC<PostCardProps> = ({
  post,
  onPostDeleted,
  onOpenThread,
  onOpenExplain,
  onOpenProfile,
  onRemoveFromBook,
}) => {
  const {
    animationsEnabled,
    applyFeedback,
    bookmarkBurst,
    burstKey,
    collabStatus,
    confirmDialog,
    handleAskMAI,
    handleBlockAuthor,
    handleBookmark,
    handleCollabRespond,
    handleDelete,
    handleEdit,
    handleLike,
    handleListen,
    handleMuteAuthor,
    handleQuote,
    handleRepost,
    handleTogglePin,
    handleToggleProfilePin,
    handleTouchDoubleTap,
    handleTranslate,
    handleVote,
    heartFloatPos,
    isAuthor,
    isBookmarked,
    isDeleting,
    isInABook,
    isLiked,
    isPinned,
    isPinnedByProfile,
    isReposted,
    isTranslating,
    isVoting,
    likeBurst,
    likesCount,
    lightboxIndex,
    myFeedback,
    nowMs,
    poll,
    repliesCount,
    repostBurst,
    repostsCount,
    setLightboxIndex,
    setIsInABook,
    setShowBookPicker,
    setShowMenu,
    setShowShare,
    setShowStats,
    setTranslation,
    showBookPicker,
    showMenu,
    showShare,
    showStats,
    translation,
    user,
    viewRef,
    viewsCount,
  } = usePostCardActions({ onPostDeleted, post });
  const { images, quotedImage, quotedPost, videos } =
    resolvePostCardMedia(post);
  const isScheduled = post.status === "scheduled";

  return (
    <article
      className="p-4 border-b border-zinc-800/90 bg-black hover:bg-zinc-950/70 transition-colors cursor-pointer relative select-none overflow-hidden"
      onClick={() => onOpenThread?.(post)}
      onDoubleClick={handleTouchDoubleTap}
      ref={viewRef}
    >
      {/* Cœur animé flottant lors d'un double-tap mobile */}
      {heartFloatPos && (
        <div
          className="absolute z-30 pointer-events-none animate-heartFloat"
          style={{ left: `${heartFloatPos.x}px`, top: `${heartFloatPos.y}px` }}
        >
          {animationsEnabled ? (
            <motion.div
              animate={{ opacity: 1, scale: 1 }}
              className="p-3 rounded-full bg-black/70 backdrop-blur-md shadow-2xl border border-rose-500/40 flex items-center justify-center"
              initial={{ opacity: 0, scale: 0.3 }}
              transition={{ damping: 20, stiffness: 500, type: "spring" }}
            >
              <Heart className="w-10 h-10 fill-rose-500 text-rose-500 drop-shadow-[0_0_12px_rgba(244,63,94,0.7)]" />
            </motion.div>
          ) : (
            <div className="p-3 rounded-full bg-black/70 backdrop-blur-md shadow-2xl border border-rose-500/40 flex items-center justify-center">
              <Heart className="w-10 h-10 fill-rose-500 text-rose-500" />
            </div>
          )}
        </div>
      )}
      <div className="flex gap-3">
        {/* Avatar */}
        <div
          className="shrink-0 relative"
          onClick={(e) => {
            e.stopPropagation();
            if (onOpenProfile) onOpenProfile(post.username);
          }}
        >
          {/* Anneau de story en superposition : clique sur le bandeau pour les
              stories, clic sur l'avatar pour le profil (comportement inchangé). */}
          <ProfileStoryRing username={post.username} />
          <ProfileAvatar
            alt={post.username}
            className="border border-zinc-800 hover:opacity-90 transition-opacity"
            fallbackName={post.username}
            size="md"
            src={post.avatar_url}
          />
          {/* Co-auteurs : avatars empilés */}
          {(post.collaborators || []).filter(
            (c) => c.status === "accepted" || c.username === user?.username
          ).length > 0 && (
            <div className="flex -mt-2 ml-4">
              {(post.collaborators || [])
                .filter(
                  (c) =>
                    c.status === "accepted" || c.username === user?.username
                )
                .slice(0, 2)
                .map((c) => (
                  <span
                    className="-ml-2 rounded-full ring-2 ring-black"
                    key={c.username}
                    title={`Co-signé par @${c.username}`}
                  >
                    <ProfileAvatar
                      alt={c.username}
                      className="border border-zinc-700"
                      fallbackName={c.username}
                      size="xs"
                      src={c.avatar_url}
                    />
                  </span>
                ))}
            </div>
          )}
        </div>

        {/* Content Container */}
        <div className="flex-1 min-w-0 space-y-1.5">
          {/* Étiquette « Post épinglé » (auteur) ou « mis en avant » (profil d'un autre) */}
          {isPinnedByProfile ? (
            <div
              className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400"
              title="Post mis en avant sur ce profil"
            >
              <Pin className="w-3 h-3" />
              Épinglé par @{post.pinned_by_username || "un membre"}
            </div>
          ) : isPinned ? (
            <div
              className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400"
              title="Ce post est épinglé sur le profil de son auteur"
            >
              <Pin className="w-3 h-3" />
              Post épinglé
            </div>
          ) : null}

          {/* Post Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <span
                className="font-bold text-sm text-white hover:underline truncate"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onOpenProfile) onOpenProfile(post.username);
                }}
              >
                {post.display_name || post.username}
              </span>
              <VerifiedBadge
                isVerified={post.is_verified || (post as any).isVerified}
                size="sm"
                tier={(post as any).tier}
              />
              <span className="text-zinc-500 text-xs">@{post.username}</span>
              <span className="text-zinc-600 text-xs">·</span>
              {isScheduled ? (
                <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-300 font-mono">
                  <CalendarClock className="w-2.5 h-2.5" />
                  Planifiée
                  {post.scheduled_at
                    ? ` · ${new Date(post.scheduled_at).toLocaleString("fr-FR", { day: "numeric", hour: "2-digit", minute: "2-digit", month: "short" })}`
                    : ""}
                </span>
              ) : (
                <span className="text-zinc-500 text-xs font-mono">
                  {formatTimeAgo(post.published_at, nowMs)}
                </span>
              )}

              {/* Visibilité de la publication (Public par défaut = rien d'affiché) */}
              {post.visibility === "followers" && (
                <span
                  className="inline-flex items-center text-zinc-500"
                  title="Visible par les abonnés uniquement"
                >
                  <Users className="w-3 h-3" />
                </span>
              )}
              {post.visibility === "circle" && (
                <span
                  className="inline-flex items-center text-zinc-500"
                  title="Cercle Privé"
                >
                  <Users className="w-3 h-3" />
                  <Lock className="-ml-0.5 w-2 h-2" />
                </span>
              )}
              {post.visibility === "private" && (
                <span
                  className="inline-flex items-center text-zinc-500"
                  title="Visible par vous seul"
                >
                  <Lock className="w-3 h-3" />
                </span>
              )}

              {post.created_via === "mai_agent" && (
                <span className="ml-1 inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-300 font-mono">
                  <Sparkles className="w-2.5 h-2.5" />
                  mAI Post
                </span>
              )}

              {post.ai_generated && post.created_via !== "mai_agent" && (
                <span className="ml-1 inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-zinc-500/15 border border-zinc-400/30 text-zinc-400 font-semibold">
                  <Sparkles className="w-2.5 h-2.5" />
                  Créé avec l'IA
                </span>
              )}

              {/* Badge co-signature */}
              {(post.collaborators || []).some(
                (c) => c.status === "accepted"
              ) && (
                <span
                  className="ml-1 inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-300 font-semibold"
                  title={(post.collaborators || [])
                    .filter((c) => c.status === "accepted")
                    .map((c) => `@${c.username}`)
                    .join(", ")}
                >
                  <Users className="w-2.5 h-2.5" />
                  Co-signé
                </span>
              )}
            </div>

            {/* Options Menu & Actions */}
            <div className="flex items-center gap-1">
              {onRemoveFromBook && (
                <button
                  className="p-1 rounded-full text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveFromBook(post.id);
                  }}
                  title="Retirer du Livre"
                  type="button"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              <div className="relative">
                <button
                  className="text-zinc-500 hover:text-white p-1 rounded-full hover:bg-zinc-900 transition-colors"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowMenu(!showMenu);
                  }}
                  title="Options de la publication"
                  type="button"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>

                <PostCardMenu
                  applyFeedback={applyFeedback}
                  handleAskMAI={handleAskMAI}
                  handleBlockAuthor={handleBlockAuthor}
                  handleBookmark={handleBookmark}
                  handleDelete={handleDelete}
                  handleEdit={handleEdit}
                  handleListen={handleListen}
                  handleMuteAuthor={handleMuteAuthor}
                  handleQuote={handleQuote}
                  handleTogglePin={handleTogglePin}
                  handleToggleProfilePin={handleToggleProfilePin}
                  isAuthor={isAuthor}
                  isBookmarked={isBookmarked}
                  isDeleting={isDeleting}
                  isPinned={isPinned}
                  isPinnedByProfile={isPinnedByProfile}
                  myFeedback={myFeedback}
                  onOpenExplain={onOpenExplain}
                  onRemoveFromBook={onRemoveFromBook}
                  post={post}
                  setShowMenu={setShowMenu}
                  setShowShare={setShowShare}
                  setShowStats={setShowStats}
                  showMenu={showMenu}
                  user={user}
                />
              </div>
            </div>
          </div>

          {/* Post Text (Unlimited, rendu riche sécurisé) */}
          <div className="text-zinc-100 text-sm sm:text-base leading-relaxed">
            <RichContent content={post.content} onOpenProfile={onOpenProfile} />
          </div>

          {/* Livres référencés (@livre / attachement) */}
          {post.book_refs && post.book_refs.length > 0 && (
            <BookRefCard books={post.book_refs} />
          )}

          <PostCardTranslation
            hasContent={Boolean(post.content?.trim())}
            isTranslating={isTranslating}
            onClear={() => setTranslation(null)}
            onTranslate={handleTranslate}
            translation={translation}
          />

          <PostCardBottom
            animationsEnabled={animationsEnabled}
            bookmarkBurst={bookmarkBurst}
            burstKey={burstKey}
            collabStatus={collabStatus}
            downloadMedia={downloadMedia}
            formatTimeAgo={formatTimeAgo}
            handleBookmark={handleBookmark}
            handleCollabRespond={handleCollabRespond}
            handleLike={handleLike}
            handleQuote={handleQuote}
            handleRepost={handleRepost}
            handleVote={handleVote}
            images={images}
            isBookmarked={isBookmarked}
            isInABook={isInABook}
            isLiked={isLiked}
            isReposted={isReposted}
            isVoting={isVoting}
            likeBurst={likeBurst}
            likesCount={likesCount}
            nowMs={nowMs}
            onOpenThread={onOpenThread}
            poll={poll}
            post={post}
            quotedImage={quotedImage}
            quotedPost={quotedPost}
            repliesCount={repliesCount}
            repostBurst={repostBurst}
            repostsCount={repostsCount}
            setLightboxIndex={setLightboxIndex}
            setShowBookPicker={setShowBookPicker}
            setShowShare={setShowShare}
            shareMedia={shareMedia}
            videos={videos}
            viewsCount={viewsCount}
          />
        </div>
      </div>

      <PostCardModals
        images={images}
        lightboxIndex={lightboxIndex}
        post={post}
        setIsInABook={setIsInABook}
        setLightboxIndex={setLightboxIndex}
        setShowBookPicker={setShowBookPicker}
        setShowShare={setShowShare}
        setShowStats={setShowStats}
        showBookPicker={showBookPicker}
        showShare={showShare}
        showStats={showStats}
        user={user}
      />
      {confirmDialog}
    </article>
  );
};

/**
 * Mémoïsation : la carte ne re-render que si ses données ou ses callbacks
 * changent — critique pour garder le scroll infini fluide.
 */
export const PostCard = React.memo(
  PostCardBase,
  (prev, next) =>
    prev.post === next.post &&
    prev.onOpenThread === next.onOpenThread &&
    prev.onOpenProfile === next.onOpenProfile &&
    prev.onOpenExplain === next.onOpenExplain &&
    prev.onPostDeleted === next.onPostDeleted &&
    prev.onRemoveFromBook === next.onRemoveFromBook
);
