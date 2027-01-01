import {
  BanIcon as Ban,
  BarChart2Icon as BarChart2,
  BookMarkedIcon as BookMarked,
  BookmarkIcon as Bookmark,
  CheckIcon as Check,
  DownloadIcon as Download,
  EyeOffIcon as EyeOff,
  HeartIcon as Heart,
  HelpCircleIcon as HelpCircle,
  MessageSquareIcon as MessageSquare,
  PencilIcon as Pencil,
  PinIcon as Pin,
  PinOffIcon as PinOff,
  QuoteIcon as Quote,
  RepeatIcon as Repeat,
  Share2Icon as Share2,
  SparklesIcon as Sparkles,
  ThumbsDownIcon as ThumbsDown,
  ThumbsUpIcon as ThumbsUp,
  Trash2Icon as Trash2,
  UsersIcon as Users,
  Volume2Icon as Volume2,
  XIcon as X,
} from "@mdevs/icons";
import { motion } from "framer-motion";
import { LikeParticles } from "@/components/vibe/common/LikeParticles";
import { ProfileAvatar } from "@/components/vibe/common/ProfileAvatar";
import { RichContent } from "@/components/vibe/common/RichContent";
import { VerifiedBadge } from "@/components/vibe/common/VerifiedBadge";
import { BookPickerModal } from "@/components/vibe/feed/BookPickerModal";
import { MediaCarousel } from "@/components/vibe/feed/MediaCarousel";
import { MediaLightbox } from "@/components/vibe/feed/MediaLightbox";
import { PostShareModal } from "@/components/vibe/feed/PostShareModal";
import { PostStatsModal } from "@/components/vibe/feed/PostStatsModal";
import { formatCompactCount } from "@/lib/vibe/algorithms";
import { haptics } from "@/lib/vibe/services/haptics";
import type { Post } from "@/lib/vibe/types/vibe";

export interface PostCardProps {
  onOpenExplain?: (post: Post) => void;
  onOpenProfile?: (username: string) => void;
  onOpenThread?: (post: Post) => void;
  onPostDeleted?: (postId: string) => void;
  onRemoveFromBook?: (postId: string) => void;
  post: Post;
}

/**
 * Âge d'une publication, calculé contre un `now` FOURNI.
 *
 * `Date.now()` pendant le rendu donne une valeur différente au serveur et au
 * client : à cheval sur une minute, le texte « 3m » devenait « 4m » et React
 * abandonnait l'hydratation (erreur #418). Le composant calcule donc `now`
 * après le montage (et le rafraîchit chaque minute) ; tant qu'il est inconnu,
 * aucun âge n'est affiché — le serveur et le premier rendu client sont
 * identiques.
 */
export const formatTimeAgo = (dateStr: string, now: number | null): string => {
  if (now === null) return "";
  try {
    const diff = now - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60_000);
    if (mins < 1) return "À l'instant";
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h`;
    const days = Math.floor(hours / 24);
    return `${days}j`;
  } catch {
    return "";
  }
};

export function PostCardModals(props: any) {
  const {
    images,
    lightboxIndex,
    post,
    setIsInABook,
    setLightboxIndex,
    setShowBookPicker,
    setShowShare,
    setShowStats,
    showBookPicker,
    showShare,
    showStats,
    user,
  } = props;
  return (
    <>
      {/* Modale de partage : Message privé (défaut), Lien, QR Code */}
      {showShare && (
        <PostShareModal onClose={() => setShowShare(false)} post={post} />
      )}

      {/* Visionneuse plein écran des images (swipe, légende, téléchargement, partage) */}
      {lightboxIndex !== null && images.length > 0 && (
        <MediaLightbox
          initialIndex={lightboxIndex}
          items={images}
          onClose={() => setLightboxIndex(null)}
        />
      )}

      {/* Modale « Enregistrer dans un Livre » (Vibe préférées) */}
      {showBookPicker && user && (
        <BookPickerModal
          onClose={() => setShowBookPicker(false)}
          onSavedBooksChange={(ids) => setIsInABook(ids.length > 0)}
          postId={post.id}
        />
      )}

      {/* Modale statistiques créateur (auteur uniquement) */}
      {showStats && (
        <PostStatsModal onClose={() => setShowStats(false)} postId={post.id} />
      )}
    </>
  );
}

export function PostCardBottom(props: any) {
  const {
    animationsEnabled,
    bookmarkBurst,
    burstKey,
    collabStatus,
    downloadMedia,
    formatTimeAgo,
    handleBookmark,
    handleCollabRespond,
    handleLike,
    handleQuote,
    handleRepost,
    handleVote,
    images,
    isBookmarked,
    isInABook,
    isLiked,
    isReposted,
    isVoting,
    likeBurst,
    likesCount,
    nowMs,
    onOpenThread,
    poll,
    post,
    quotedImage,
    quotedPost,
    repliesCount,
    repostBurst,
    repostsCount,
    setLightboxIndex,
    setShowBookPicker,
    setShowShare,
    shareMedia,
    videos,
    viewsCount,
  } = props;
  return (
    <>
      {/* Invitation de co-signature en attente (invité uniquement) */}
      {collabStatus === "pending" && (
        <div
          className="rounded-2xl border border-zinc-700 bg-zinc-950 p-3 flex items-center gap-2.5"
          onClick={(e) => e.stopPropagation()}
        >
          <Users className="w-4 h-4 text-white shrink-0" />
          <p className="flex-1 text-xs text-zinc-300">
            <strong className="text-white">@{post.username}</strong> vous invite
            à co-signer ce post.
          </p>
          <button
            className="px-3 py-1.5 rounded-full bg-white text-black text-xs font-bold hover:brightness-90 transition-all"
            onClick={(e) => handleCollabRespond(e, true)}
          >
            Accepter
          </button>
          <button
            className="px-3 py-1.5 rounded-full border border-zinc-700 text-zinc-300 text-xs font-bold hover:text-white transition-all"
            onClick={(e) => handleCollabRespond(e, false)}
          >
            Décliner
          </button>
        </div>
      )}

      {/* Sondage intégré */}
      {poll && (
        <div
          className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-3 space-y-2"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="text-xs font-bold text-white flex items-center gap-1.5">
            <BarChart2 className="w-3.5 h-3.5" />
            {poll.question}
          </p>
          <div className="space-y-1.5">
            {poll.options.map((opt: any) => {
              const total = Math.max(1, Number(poll.total_votes || 0));
              const pct = Math.round(
                (Number(opt.votes_count || 0) / total) * 100
              );
              const mine = poll.my_vote === String(opt.id);
              const voted = Boolean(poll.my_vote);
              return (
                <button
                  className={`relative w-full text-left px-3 py-2 rounded-xl border text-xs transition-all overflow-hidden disabled:cursor-default ${
                    mine
                      ? "border-white"
                      : "border-zinc-800 hover:border-zinc-600"
                  }`}
                  disabled={isVoting || poll.expired}
                  key={opt.id}
                  onClick={(e) => handleVote(e, String(opt.id))}
                  title={
                    poll.expired
                      ? "Sondage expiré"
                      : voted
                        ? "Cliquer pour changer de vote"
                        : "Voter"
                  }
                >
                  {voted && (
                    <span
                      className={`absolute inset-y-0 left-0 ${mine ? "bg-white/20" : "bg-zinc-800"}`}
                      style={{ width: `${pct}%` }}
                    />
                  )}
                  <span className="relative flex items-center justify-between gap-2">
                    <span className="text-zinc-100 font-semibold truncate">
                      {opt.label}
                    </span>
                    {voted && (
                      <span className="text-zinc-400 font-mono shrink-0">
                        {pct} %
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-zinc-500">
            {poll.total_votes} vote{(poll.total_votes || 0) > 1 ? "s" : ""}
            {" · "}
            {poll.expired
              ? "Expiré"
              : `Expire le ${new Date(poll.ends_at).toLocaleString("fr-FR", { day: "numeric", hour: "2-digit", minute: "2-digit", month: "short" })}`}
          </p>
        </div>
      )}

      {/* Publication citée (quote-post) : post original intégré, cliquable */}
      {quotedPost && (
        <div
          className="mt-1 rounded-2xl border border-zinc-800 bg-zinc-950/80 hover:bg-zinc-900/70 transition-colors p-3 cursor-pointer"
          onClick={(e) => {
            e.stopPropagation();
            if (onOpenThread) onOpenThread(quotedPost as unknown as Post);
          }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <ProfileAvatar
              alt={quotedPost.username}
              fallbackName={quotedPost.username}
              size="xs"
              src={quotedPost.avatar_url}
            />
            <span className="text-xs font-bold text-white truncate">
              {quotedPost.display_name || quotedPost.username}
            </span>
            <VerifiedBadge isVerified={quotedPost.is_verified} size="sm" />
            <span className="text-xs text-zinc-500 truncate">
              @{quotedPost.username}
            </span>
            {quotedPost.published_at && (
              <>
                <span className="text-zinc-600 text-xs shrink-0">·</span>
                <span className="text-xs text-zinc-500 font-mono shrink-0">
                  {formatTimeAgo(quotedPost.published_at, nowMs)}
                </span>
              </>
            )}
          </div>
          <div className="text-sm text-zinc-300 mt-1.5 line-clamp-4 break-words">
            <RichContent content={quotedPost.content} />
          </div>
          {quotedImage && (
            <img
              alt={quotedImage.alt_text || "Média cité"}
              className="mt-2 rounded-xl border border-zinc-800 max-h-44 w-full object-cover animate-mediaIn"
              decoding="async"
              loading="lazy"
              src={quotedImage.url}
            />
          )}
        </div>
      )}

      {/* Images : image unique cliquable ou carrousel défilant (légendes intégrées) */}
      {images.length > 0 && (
        <div className="pt-2">
          {images.length === 1 ? (
            <>
              <button
                aria-label={images[0].alt_text || "Image 1"}
                className="block w-full rounded-2xl overflow-hidden border border-zinc-800 bg-zinc-950 cursor-zoom-in"
                onClick={(e) => {
                  e.stopPropagation();
                  haptics.light();
                  setLightboxIndex(0);
                }}
                type="button"
              >
                <img
                  alt={images[0].alt_text || "Média 1"}
                  className="w-full max-h-[480px] object-cover animate-mediaIn"
                  decoding="async"
                  loading="lazy"
                  src={images[0].url}
                />
              </button>
              {images[0].alt_text?.trim() && (
                <p className="mt-1.5 text-xs text-zinc-500 leading-snug break-words">
                  {images[0].alt_text}
                </p>
              )}
            </>
          ) : (
            <MediaCarousel
              images={images}
              onOpen={(i) => {
                haptics.light();
                setLightboxIndex(i);
              }}
            />
          )}
        </div>
      )}

      {/* Video Players (Up to 2 videos) avec légendes et actions */}
      {videos.length > 0 && (
        <div className="pt-2 space-y-2">
          {videos.map((vid: any, idx: number) => (
            <div
              className="rounded-2xl overflow-hidden border border-zinc-800 bg-black max-h-96 animate-mediaIn"
              key={idx}
            >
              <video
                className="w-full max-h-96 object-cover"
                controls
                onClick={(e) => e.stopPropagation()}
                preload="metadata"
                src={vid.url}
              />
              {vid.alt_text?.trim() && (
                <p className="px-3 py-2 text-xs text-zinc-500 leading-snug break-words border-t border-zinc-900">
                  {vid.alt_text}
                </p>
              )}
              <div className="flex items-center justify-end gap-1 px-3 py-1.5 border-t border-zinc-900">
                <button
                  className="p-1.5 rounded-full text-zinc-500 hover:text-white hover:bg-zinc-900 transition-colors"
                  onClick={(e) => {
                    e.stopPropagation();
                    downloadMedia(vid.url);
                  }}
                  title="Télécharger la vidéo"
                  type="button"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                <button
                  className="p-1.5 rounded-full text-zinc-500 hover:text-white hover:bg-zinc-900 transition-colors"
                  onClick={(e) => {
                    e.stopPropagation();
                    shareMedia(vid.url, "Vidéo Vibe");
                  }}
                  title="Partager la vidéo"
                  type="button"
                >
                  <Share2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Engagement Footer Actions */}
      <div className="flex items-center justify-between pt-3 text-zinc-500 max-w-md text-xs">
        {/* Replies */}
        <button
          className="flex items-center gap-1.5 hover:text-white transition-colors group"
          onClick={(e) => {
            e.stopPropagation();
            if (onOpenThread) onOpenThread(post);
          }}
        >
          <div className="p-1.5 rounded-full group-hover:bg-zinc-900 transition-colors">
            <MessageSquare className="w-4 h-4" />
          </div>
          <span>{repliesCount}</span>
        </button>

        {/* Repost */}
        <motion.button
          className={`flex items-center gap-1.5 transition-colors group ${
            isReposted ? "text-white font-bold" : "hover:text-white"
          }`}
          onClick={handleRepost}
          transition={{ damping: 25, stiffness: 500, type: "spring" }}
          whileTap={animationsEnabled ? { scale: 0.82 } : undefined}
        >
          <div
            className={`p-1.5 rounded-full group-hover:bg-zinc-900 transition-colors ${repostBurst ? "animate-likeBurst" : ""}`}
          >
            <Repeat className="w-4 h-4" />
          </div>
          <span
            className={repostBurst ? "animate-countPop" : ""}
            key={repostsCount}
          >
            {repostsCount}
          </span>
        </motion.button>

        {/* Citer (quote-post : nouvelle publication avec l'original intégré) */}
        <button
          className="flex items-center gap-1.5 hover:text-white transition-colors group"
          onClick={handleQuote}
          title="Citer cette publication dans un nouveau post"
        >
          <div className="p-1.5 rounded-full group-hover:bg-zinc-900 transition-colors">
            <Quote className="w-4 h-4" />
          </div>
        </button>

        {/* Impressions / Vues (non cliquable, à la X) */}
        <span
          className="flex items-center gap-1.5"
          title={`${Number(viewsCount) || 0} vues`}
        >
          <div className="p-1.5 rounded-full">
            <BarChart2 className="w-4 h-4" />
          </div>
          <span>{formatCompactCount(viewsCount)}</span>
        </span>

        {/* Like */}
        <motion.button
          className={`flex items-center gap-1.5 transition-all group ${
            isLiked ? "text-rose-500 font-bold" : "hover:text-rose-400"
          }`}
          onClick={handleLike}
          title={isLiked ? "Ne plus aimer" : "J'aime"}
          transition={{ damping: 22, stiffness: 500, type: "spring" }}
          whileTap={animationsEnabled ? { scale: 0.82 } : undefined}
        >
          <div
            className={`relative p-1.5 rounded-full group-hover:bg-rose-500/10 transition-colors ${likeBurst ? "animate-likeBurst" : ""}`}
          >
            <Heart
              className={`w-4 h-4 transition-transform ${isLiked ? "fill-rose-500 text-rose-500 scale-110" : "group-hover:scale-110"}`}
            />
            {animationsEnabled && <LikeParticles burstKey={burstKey} />}
          </div>
          <span
            className={`${isLiked ? "text-rose-500" : ""} ${likeBurst ? "animate-countPop" : ""}`}
            key={likesCount}
          >
            {likesCount}
          </span>
        </motion.button>

        {/* Livre : enregistrer la Vibe dans un Livre (Vibe préférées) */}
        <button
          className={`flex items-center gap-1.5 transition-all active:scale-90 group ${
            isInABook ? "text-zinc-200 font-bold" : "hover:text-white"
          }`}
          onClick={(e) => {
            e.stopPropagation();
            haptics.light();
            setShowBookPicker(true);
          }}
          title={
            isInABook
              ? "Enregistrée dans un Livre — gérer"
              : "Enregistrer dans un Livre (Vibe préférées)"
          }
        >
          <div
            className={`p-1.5 rounded-full group-hover:bg-zinc-900 transition-colors ${isInABook ? "bg-zinc-500/10" : ""}`}
          >
            <BookMarked
              className={`w-4 h-4 ${isInABook ? "fill-zinc-400/30 text-zinc-200" : ""}`}
            />
          </div>
        </button>

        {/* Bookmark */}
        <motion.button
          className={`flex items-center gap-1.5 transition-all group ${
            isBookmarked ? "text-amber-400 font-bold" : "hover:text-white"
          }`}
          onClick={handleBookmark}
          title={
            isBookmarked
              ? "Retirer des signets"
              : "Enregistrer dans les signets"
          }
          transition={{ damping: 25, stiffness: 500, type: "spring" }}
          whileTap={animationsEnabled ? { scale: 0.82 } : undefined}
        >
          <div
            className={`p-1.5 rounded-full group-hover:bg-amber-400/10 transition-colors ${bookmarkBurst ? "animate-likeBurst" : ""}`}
          >
            <Bookmark
              className={`w-4 h-4 ${isBookmarked ? "fill-amber-400 text-amber-400" : ""}`}
            />
          </div>
        </motion.button>

        {/* Partager (ouvre la modale DM / lien / QR Code) */}
        <button
          className="flex items-center gap-1.5 hover:text-white transition-colors group"
          onClick={(e) => {
            e.stopPropagation();
            setShowShare(true);
          }}
          title="Partager"
        >
          <div className="p-1.5 rounded-full group-hover:bg-zinc-900 transition-colors">
            <Share2 className="w-4 h-4" />
          </div>
        </button>
      </div>
    </>
  );
}

export function PostCardMenu(props: any) {
  const {
    applyFeedback,
    handleAskMAI,
    handleBlockAuthor,
    handleDelete,
    handleEdit,
    handleListen,
    handleMuteAuthor,
    handleTogglePin,
    handleToggleProfilePin,
    isAuthor,
    setShowShare,
    isDeleting,
    isPinned,
    isPinnedByProfile,
    myFeedback,
    onOpenExplain,
    onRemoveFromBook,
    post,
    setShowMenu,
    setShowStats,
    showMenu,
    user,
  } = props;
  return (
    <>
      {showMenu && (
        <div className="absolute right-0 top-6 z-20 w-48 vibe-menu rounded-2xl p-1.5 space-y-1">
          {onRemoveFromBook && (
            <button
              className="w-full text-left px-3 py-2 rounded-xl text-xs text-red-400 hover:bg-red-500/10 flex items-center gap-2"
              onClick={(e) => {
                e.stopPropagation();
                setShowMenu(false);
                onRemoveFromBook(post.id);
              }}
              type="button"
            >
              <X className="w-3.5 h-3.5 text-red-400" />
              <span>Retirer du Livre</span>
            </button>
          )}
          {onOpenExplain && (
            <button
              className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
              onClick={(e) => {
                e.stopPropagation();
                setShowMenu(false);
                onOpenExplain(post);
              }}
            >
              <HelpCircle className="w-3.5 h-3.5 text-white" />
              <span>Pourquoi ce post ?</span>
            </button>
          )}

          {/* Partage : DM (par défaut), lien ou QR Code */}
          <button
            className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
            onClick={(e) => {
              e.stopPropagation();
              setShowMenu(false);
              setShowShare(true);
            }}
          >
            <Share2 className="w-3.5 h-3.5 text-white" />
            <span>Partager</span>
          </button>

          {/* Affinement de l'algorithme (Vibes futures) */}
          <button
            className={`w-full text-left px-3 py-2 rounded-xl text-xs hover:bg-zinc-800 flex items-center gap-2 transition-colors ${
              myFeedback === "more"
                ? "text-white font-bold"
                : "text-zinc-300 hover:text-white"
            }`}
            onClick={(e) => {
              e.stopPropagation();
              setShowMenu(false);
              applyFeedback("more");
            }}
          >
            <ThumbsUp className="w-3.5 h-3.5 text-white" />
            <span>Cela m'intéresse</span>
            {myFeedback === "more" && <Check className="w-3 h-3 ml-auto" />}
          </button>
          <button
            className={`w-full text-left px-3 py-2 rounded-xl text-xs hover:bg-zinc-800 flex items-center gap-2 transition-colors ${
              myFeedback === "less"
                ? "text-white font-bold"
                : "text-zinc-300 hover:text-white"
            }`}
            onClick={(e) => {
              e.stopPropagation();
              setShowMenu(false);
              applyFeedback("less");
            }}
          >
            <ThumbsDown className="w-3.5 h-3.5 text-white" />
            <span>Cela ne m'intéresse pas</span>
            {myFeedback === "less" && <Check className="w-3 h-3 ml-auto" />}
          </button>

          {/* Mentionner la publication à l'assistant mAI */}
          <button
            className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
            onClick={handleAskMAI}
          >
            <Sparkles className="w-3.5 h-3.5 text-white" />
            <span>Demander à mAI</span>
          </button>

          {/* Écoute la publication avec la voix mAI */}
          {post.content?.trim() && (
            <button
              className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
              onClick={handleListen}
            >
              <Volume2 className="w-3.5 h-3.5 text-white" />
              <span>Écouter avec mAI</span>
            </button>
          )}

          {isAuthor && (
            <button
              className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
              onClick={handleEdit}
            >
              <Pencil className="w-3.5 h-3.5 text-white" />
              <span>Modifier</span>
            </button>
          )}

          {/* Épinglage sur le profil (auteur uniquement, max 2) */}
          {isAuthor && (
            <button
              className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
              onClick={handleTogglePin}
            >
              {isPinned ? (
                <>
                  <PinOff className="w-3.5 h-3.5 text-white" />
                  <span>Désépingler du profil</span>
                </>
              ) : (
                <>
                  <Pin className="w-3.5 h-3.5 text-white" />
                  <span>Épingler sur votre profil</span>
                </>
              )}
            </button>
          )}

          {/* Mise en avant d'un post d'un autre compte (max 2 au total) */}
          {!isAuthor && user && post.visibility === "public" && (
            <button
              className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
              onClick={handleToggleProfilePin}
            >
              {isPinnedByProfile ? (
                <>
                  <PinOff className="w-3.5 h-3.5 text-white" />
                  <span>Retirer de mon profil</span>
                </>
              ) : (
                <>
                  <Pin className="w-3.5 h-3.5 text-white" />
                  <span>Épingler sur mon profil</span>
                </>
              )}
            </button>
          )}

          {/* Statistiques créateur (auteur uniquement) */}
          {isAuthor && (
            <button
              className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
              onClick={(e) => {
                e.stopPropagation();
                setShowMenu(false);
                setShowStats(true);
              }}
            >
              <BarChart2 className="w-3.5 h-3.5 text-white" />
              <span>Statistiques</span>
            </button>
          )}

          {isAuthor && (
            <button
              className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
              disabled={isDeleting}
              onClick={handleDelete}
            >
              <Trash2 className="w-3.5 h-3.5 text-white" />
              <span>Supprimer</span>
            </button>
          )}

          {/* Modération (posts d'autrui) : masquage silencieux + blocage visible */}
          {!isAuthor && user && (
            <>
              <button
                className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
                onClick={handleMuteAuthor}
              >
                <EyeOff className="w-3.5 h-3.5 text-white" />
                <span>Masquer @{post.username}</span>
              </button>
              <button
                className="w-full text-left px-3 py-2 rounded-xl text-xs text-red-400 hover:text-red-300 hover:bg-red-950/40 flex items-center gap-2"
                onClick={handleBlockAuthor}
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Bloquer @{post.username}</span>
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}
