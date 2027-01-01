import React, { useState, useEffect, useRef } from 'react';
import { HeartIcon as Heart, RepeatIcon as Repeat, MessageSquareIcon as MessageSquare, BookmarkIcon as Bookmark, BookMarkedIcon as BookMarked, MoreHorizontalIcon as MoreHorizontal, Trash2Icon as Trash2, SparklesIcon as Sparkles, HelpCircleIcon as HelpCircle, ThumbsUpIcon as ThumbsUp, ThumbsDownIcon as ThumbsDown, QuoteIcon as Quote, CheckIcon as Check, PencilIcon as Pencil, CalendarClockIcon as CalendarClock, Volume2Icon as Volume2, LanguagesIcon as Languages, UsersIcon as Users, LockIcon as Lock, Loader2Icon as Loader2, BarChart2Icon as BarChart2, Share2Icon as Share2, DownloadIcon as Download, PinIcon as Pin, PinOffIcon as PinOff, EyeOffIcon as EyeOff, BanIcon as Ban, XIcon as X } from "@mdevs/icons";
import { Post } from '../../types/vibe';
import { ApiService, TRANSLATION_LANGUAGES } from '../../services/api';
import { RealtimeService } from '../../services/realtimeService';
import { useAudioPlayer } from '../../context/AudioPlayerContext';
import { useAuth } from '../../context/AuthContext';
import { VerifiedBadge } from '../common/VerifiedBadge';
import { NotificationService } from '../../services/notificationService';
import { useConfirmDialog } from '../common/ConfirmDialog';
import { ProfileAvatar } from '../common/ProfileAvatar';
import { RichContent, htmlToPlainText } from '../common/RichContent';
import { BookRefCard } from './BookRefCard';
import { usePostViewTracking } from '../../hooks/usePostViewTracking';
import { formatCompactCount } from '../../algorithms';
import { haptics } from '../../services/haptics';
import { motion } from 'framer-motion';
import { LikeParticles } from '../common/LikeParticles';
import { useMotionPrefs } from '../../hooks/useMotionPrefs';
import { PostShareModal } from './PostShareModal';
import { BookPickerModal } from './BookPickerModal';
import { MediaCarousel } from './MediaCarousel';
import { MediaLightbox } from './MediaLightbox';
import { downloadMedia, shareMedia } from '../../services/mediaActions';
import { PostStatsModal } from './PostStatsModal';


export function PostCardBottom(props: any) {
  const {
    animationsEnabled,
    bookmarkBurst,
    burstKey,
    downloadMedia,
    formatTimeAgo,
    handleBookmark,
    handleLike,
    handleQuote,
    handleRepost,
    images,
    isBookmarked,
    isInABook,
    isLiked,
    isReposted,
    likeBurst,
    likesCount,
    onOpenThread,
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
          {/* Publication citée (quote-post) : post original intégré, cliquable */}
          {quotedPost && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                if (onOpenThread) onOpenThread(quotedPost as unknown as Post);
              }}
              className="mt-1 rounded-2xl border border-zinc-800 bg-zinc-950/80 hover:bg-zinc-900/70 transition-colors p-3 cursor-pointer"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <ProfileAvatar
                  src={quotedPost.avatar_url}
                  alt={quotedPost.username}
                  size="xs"
                  fallbackName={quotedPost.username}
                />
                <span className="text-xs font-bold text-white truncate">
                  {quotedPost.display_name || quotedPost.username}
                </span>
                <VerifiedBadge isVerified={quotedPost.is_verified} size="sm" />
                <span className="text-xs text-zinc-500 truncate">@{quotedPost.username}</span>
                {quotedPost.published_at && (
                  <>
                    <span className="text-zinc-600 text-xs shrink-0">·</span>
                    <span className="text-xs text-zinc-500 font-mono shrink-0">
                      {formatTimeAgo(quotedPost.published_at)}
                    </span>
                  </>
                )}
              </div>
              <div className="text-sm text-zinc-300 mt-1.5 line-clamp-4 break-words">
                <RichContent content={quotedPost.content} />
              </div>
              {quotedImage && (
                <img
                  src={quotedImage.url}
                  alt={quotedImage.alt_text || 'Média cité'}
                  loading="lazy"
                  decoding="async"
                  className="mt-2 rounded-xl border border-zinc-800 max-h-44 w-full object-cover animate-mediaIn"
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
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      haptics.light();
                      setLightboxIndex(0);
                    }}
                    className="block w-full rounded-2xl overflow-hidden border border-zinc-800 bg-zinc-950 cursor-zoom-in"
                    aria-label={images[0].alt_text || 'Image 1'}
                  >
                    <img
                      src={images[0].url}
                      alt={images[0].alt_text || 'Média 1'}
                      loading="lazy"
                      decoding="async"
                      className="w-full max-h-[480px] object-cover animate-mediaIn"
                    />
                  </button>
                  {images[0].alt_text?.trim() && (
                    <p className="mt-1.5 text-xs text-zinc-500 leading-snug break-words">{images[0].alt_text}</p>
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
                <div key={idx} className="rounded-2xl overflow-hidden border border-zinc-800 bg-black max-h-96 animate-mediaIn">
                  <video
                    src={vid.url}
                    controls
                    preload="metadata"
                    className="w-full max-h-96 object-cover"
                    onClick={(e) => e.stopPropagation()}
                  />
                  {vid.alt_text?.trim() && (
                    <p className="px-3 py-2 text-xs text-zinc-500 leading-snug break-words border-t border-zinc-900">
                      {vid.alt_text}
                    </p>
                  )}
                  <div className="flex items-center justify-end gap-1 px-3 py-1.5 border-t border-zinc-900">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        downloadMedia(vid.url);
                      }}
                      className="p-1.5 rounded-full text-zinc-500 hover:text-white hover:bg-zinc-900 transition-colors"
                      title="Télécharger la vidéo"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        shareMedia(vid.url, 'Vidéo Vibe');
                      }}
                      className="p-1.5 rounded-full text-zinc-500 hover:text-white hover:bg-zinc-900 transition-colors"
                      title="Partager la vidéo"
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
              onClick={(e) => {
                e.stopPropagation();
                if (onOpenThread) onOpenThread(post);
              }}
              className="flex items-center gap-1.5 hover:text-white transition-colors group"
            >
              <div className="p-1.5 rounded-full group-hover:bg-zinc-900 transition-colors">
                <MessageSquare className="w-4 h-4" />
              </div>
              <span>{repliesCount}</span>
            </button>

            {/* Repost */}
            <motion.button
              whileTap={animationsEnabled ? { scale: 0.82 } : undefined}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
              onClick={handleRepost}
              className={`flex items-center gap-1.5 transition-colors group ${
                isReposted ? 'text-white font-bold' : 'hover:text-white'
              }`}
            >
              <div className={`p-1.5 rounded-full group-hover:bg-zinc-900 transition-colors ${repostBurst ? 'animate-likeBurst' : ''}`}>
                <Repeat className="w-4 h-4" />
              </div>
              <span key={repostsCount} className={repostBurst ? 'animate-countPop' : ''}>{repostsCount}</span>
            </motion.button>

            {/* Citer (quote-post : nouvelle publication avec l'original intégré) */}
            <button
              onClick={handleQuote}
              className="flex items-center gap-1.5 hover:text-white transition-colors group"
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
              whileTap={animationsEnabled ? { scale: 0.82 } : undefined}
              transition={{ type: 'spring', stiffness: 500, damping: 22 }}
              onClick={handleLike}
              className={`flex items-center gap-1.5 transition-all group ${
                isLiked ? 'text-rose-500 font-bold' : 'hover:text-rose-400'
              }`}
              title={isLiked ? 'Ne plus aimer' : "J'aime"}
            >
              <div className={`relative p-1.5 rounded-full group-hover:bg-rose-500/10 transition-colors ${likeBurst ? 'animate-likeBurst' : ''}`}>
                <Heart className={`w-4 h-4 transition-transform ${isLiked ? 'fill-rose-500 text-rose-500 scale-110' : 'group-hover:scale-110'}`} />
                {animationsEnabled && <LikeParticles burstKey={burstKey} />}
              </div>
              <span key={likesCount} className={`${isLiked ? 'text-rose-500' : ''} ${likeBurst ? 'animate-countPop' : ''}`}>{likesCount}</span>
            </motion.button>

            {/* Livre : enregistrer la Vibe dans un Livre (Vibe préférées) */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                haptics.light();
                setShowBookPicker(true);
              }}
              className={`flex items-center gap-1.5 transition-all active:scale-90 group ${
                isInABook ? 'text-zinc-200 font-bold' : 'hover:text-white'
              }`}
              title={isInABook ? 'Enregistrée dans un Livre — gérer' : 'Enregistrer dans un Livre (Vibe préférées)'}
            >
              <div className={`p-1.5 rounded-full group-hover:bg-zinc-900 transition-colors ${isInABook ? 'bg-zinc-500/10' : ''}`}>
                <BookMarked className={`w-4 h-4 ${isInABook ? 'fill-zinc-400/30 text-zinc-200' : ''}`} />
              </div>
            </button>

            {/* Bookmark */}
            <motion.button
              whileTap={animationsEnabled ? { scale: 0.82 } : undefined}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
              onClick={handleBookmark}
              className={`flex items-center gap-1.5 transition-all group ${
                isBookmarked ? 'text-amber-400 font-bold' : 'hover:text-white'
              }`}
              title={isBookmarked ? 'Retirer des signets' : 'Enregistrer dans les signets'}
            >
              <div className={`p-1.5 rounded-full group-hover:bg-amber-400/10 transition-colors ${bookmarkBurst ? 'animate-likeBurst' : ''}`}>
                <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-amber-400 text-amber-400' : ''}`} />
              </div>
            </motion.button>

            {/* Partager (ouvre la modale DM / lien / QR Code) */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowShare(true);
              }}
              className="flex items-center gap-1.5 hover:text-white transition-colors group"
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
