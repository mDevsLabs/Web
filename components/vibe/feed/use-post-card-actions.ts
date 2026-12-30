/**
 * État local, effets, temps réel et actions d'une carte de publication Vibe.
 * Extrait de `PostCard.tsx` pour séparer la logique du rendu.
 */
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { useConfirmDialog } from "@/components/vibe/common/ConfirmDialog";
import { htmlToPlainText } from "@/components/vibe/common/RichContent";
import { useAudioPlayer } from "@/lib/vibe/context/AudioPlayerContext";
import { useAuth } from "@/lib/vibe/context/AuthContext";
import { useMotionPrefs } from "@/lib/vibe/hooks/useMotionPrefs";
import { usePostViewTracking } from "@/lib/vibe/hooks/usePostViewTracking";
import { ApiService, TRANSLATION_LANGUAGES } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import { NotificationService } from "@/lib/vibe/services/notificationService";
import { RealtimeService } from "@/lib/vibe/services/realtimeService";
import type { PostCardProps } from "./PostCardBottom";

interface UsePostCardActionsOptions {
  onPostDeleted: PostCardProps["onPostDeleted"];
  post: PostCardProps["post"];
}

/**
 * État local et actions d'une carte de publication (réactions, menu, partage,
 * traduction, modération, temps réel). Le composant ne garde que le rendu.
 */
export function usePostCardActions({
  post,
  onPostDeleted,
}: UsePostCardActionsOptions) {
  const { user } = useAuth();
  const { playQueue } = useAudioPlayer();
  // Instant de référence de l'âge affiché : inconnu au premier rendu (serveur
  // ET client), puis renseigné après montage, et rafraîchi chaque minute.
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const [likesCount, setLikesCount] = useState(post.likes_count || 0);
  const [isLiked, setIsLiked] = useState(post.has_liked || false);
  const [repostsCount, setRepostsCount] = useState(post.reposts_count || 0);
  const [isReposted, setIsReposted] = useState(post.has_reposted || false);
  const [isBookmarked, setIsBookmarked] = useState(
    post.has_bookmarked || false
  );
  const [repliesCount, setRepliesCount] = useState(post.replies_count || 0);
  const likeInFlightRef = useRef(false);
  const likeSeqRef = useRef(0);
  const repostInFlightRef = useRef(false);
  const repostSeqRef = useRef(0);
  const bookmarkInFlightRef = useRef(false);
  const bookmarkSeqRef = useRef(0);
  const [showMenu, setShowMenu] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [likeBurst, setLikeBurst] = useState(false);
  // Retour d'algorithme : « Cela m'intéresse » / « Cela ne m'intéresse pas »
  const [myFeedback, setMyFeedback] = useState<"more" | "less" | null>(
    post.my_feedback || null
  );
  // Traduction DeepL (repli mAI côté serveur), affichée sous le texte d'origine
  const [translation, setTranslation] = useState<{
    text: string;
    language: string;
    targetLanguage?: string;
    provider?: string;
  } | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  // Épinglage sur le profil + modale de partage
  const [isPinned, setIsPinned] = useState(post.is_pinned || false);
  const [isPinnedByProfile, setIsPinnedByProfile] = useState(
    post.pinned_by_profile || false
  );
  // Visionneuse plein écran (index dans la liste d'images du post)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showShare, setShowShare] = useState(false);
  // Livre : « Vibe préférée » enregistrée dans un Livre (favoris durables)
  const [showBookPicker, setShowBookPicker] = useState(false);
  const [isInABook, setIsInABook] = useState(
    Boolean((post as any).in_books > 0)
  );
  // Sondage intégré (vote unique modifiable)
  const [poll, setPoll] = useState(post.poll || null);
  const [isVoting, setIsVoting] = useState(false);
  // Statistiques créateur (auteur uniquement)
  const [showStats, setShowStats] = useState(false);
  // Collaboration : réponse à une invitation en attente
  const [collabStatus, setCollabStatus] = useState<string | null>(() => {
    const mine = (post.collaborators || []).find(
      (c) => c.username === user?.username
    );
    return mine ? mine.status : null;
  });

  // Resynchronise le sondage quand le parent recharge le post
  useEffect(() => {
    setPoll(post.poll || null);
  }, [post.id, post.poll]);

  const handleVote = async (e: React.MouseEvent, optionId: string) => {
    e.stopPropagation();
    if (isVoting || !poll || poll.expired) return;
    setIsVoting(true);
    try {
      const res = await ApiService.votePoll(post.id, optionId);
      if (res?.poll) {
        setPoll(res.poll);
        haptics.success();
      }
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Vote impossible",
        err?.message || "Réessayez dans un instant.",
        "error"
      );
    } finally {
      setIsVoting(false);
    }
  };

  const handleCollabRespond = async (e: React.MouseEvent, accept: boolean) => {
    e.stopPropagation();
    try {
      const res = await ApiService.respondToCollab(post.id, accept);
      setCollabStatus(res?.status || (accept ? "accepted" : "declined"));
      haptics.success();
      NotificationService.showInAppToast(
        accept ? "Co-signature acceptée" : "Invitation déclinée",
        accept
          ? "Votre avatar apparaît désormais sur ce post."
          : "L'invitation a été déclinée.",
        "info"
      );
      window.dispatchEvent(new CustomEvent("vibe:post_updated"));
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "Réponse impossible.",
        "error"
      );
    }
  };

  // État du cœur flottant pour double-tap mobile
  const [heartFloatPos, setHeartFloatPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const { confirm, confirmDialog } = useConfirmDialog();
  const lastTapRef = useRef<number>(0);
  // Animations spring/pop + haptics synchro (respecte toggle + reduced-motion)
  const { play, animationsEnabled } = useMotionPrefs();
  const [burstKey, setBurstKey] = useState(0);
  const [repostBurst, setRepostBurst] = useState(false);
  const [bookmarkBurst, setBookmarkBurst] = useState(false);

  // Temps réel (SSE) : compteurs like/repost/réponses poussés par le serveur
  useEffect(
    () =>
      RealtimeService.on((type, payload) => {
        if (
          type !== "post_stats" ||
          !payload ||
          String(payload.post_id) !== String(post.id)
        )
          return;
        if (payload.likes_count !== undefined)
          setLikesCount(Number(payload.likes_count) || 0);
        if (payload.reposts_count !== undefined)
          setRepostsCount(Number(payload.reposts_count) || 0);
        if (payload.replies_count !== undefined)
          setRepliesCount(Number(payload.replies_count) || 0);
      }),
    [post.id]
  );

  // BUG-59 : resynchroniser aussi les états booléens (like/repost/bookmark)
  // hors fenêtre d'un toggle en vol afin d'éviter toute divergence fil/détail.
  useEffect(() => {
    if (!likeInFlightRef.current) {
      const targetLikes = post.likes_count || 0;
      const targetLiked = Boolean(post.has_liked);
      setLikesCount((prev) => (prev === targetLikes ? prev : targetLikes));
      setIsLiked((prev) => (prev === targetLiked ? prev : targetLiked));
    }
    if (!repostInFlightRef.current) {
      const targetReposts = post.reposts_count || 0;
      const targetReposted = Boolean(post.has_reposted);
      setRepostsCount((prev) =>
        prev === targetReposts ? prev : targetReposts
      );
      setIsReposted((prev) =>
        prev === targetReposted ? prev : targetReposted
      );
    }
    if (!bookmarkInFlightRef.current) {
      const targetBookmarked = Boolean(post.has_bookmarked);
      setIsBookmarked((prev) =>
        prev === targetBookmarked ? prev : targetBookmarked
      );
    }
    const targetReplies = post.replies_count || 0;
    setRepliesCount((prev) => (prev === targetReplies ? prev : targetReplies));
  }, [
    post.id,
    post.likes_count,
    post.reposts_count,
    post.replies_count,
    post.has_liked,
    post.has_reposted,
    post.has_bookmarked,
  ]);

  useEffect(() => {
    const targetPinned = post.is_pinned || false;
    setIsPinned((prev) => (prev === targetPinned ? prev : targetPinned));
  }, [post.id, post.is_pinned]);

  const isAuthor =
    user && (user.id === post.author_id || user.username === post.username);

  // Compteur d'impressions : IntersectionObserver + dwell 1 s, une vue par
  // session et par post (fire-and-forget, cf. src/algorithms/viewTracking.ts)
  const { ref: viewRef, viewsCount } = usePostViewTracking(
    post.id,
    post.views_count,
    { enabled: post.status !== "scheduled" }
  );

  /**
   * Affine l'algorithme : enregistre/retire un retour d'intérêt qui
   * influence le classement des futures Vibes (« Pour Vous »).
   */
  const applyFeedback = async (value: "more" | "less") => {
    const newValue = myFeedback === value ? null : value;
    setMyFeedback(newValue);
    try {
      await ApiService.sendPostFeedback(post.id, newValue);
      NotificationService.showInAppToast(
        newValue === "more"
          ? "Cela m'intéresse"
          : newValue === "less"
            ? "Cela ne m'intéresse pas"
            : "Préférence retirée",
        newValue
          ? "Vos Vibes futures seront affinées."
          : "Ce post n'influence plus votre algorithme.",
        "info"
      );
    } catch {
      setMyFeedback(myFeedback);
    }
  };

  const handleQuote = (e: React.MouseEvent) => {
    e.stopPropagation();
    window.dispatchEvent(
      new CustomEvent("vibe:open_composer", { detail: { quotedPost: post } })
    );
  };

  const handleEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowMenu(false);
    window.dispatchEvent(
      new CustomEvent("vibe:open_composer", { detail: { editPost: post } })
    );
  };

  const handleAskMAI = (e: React.MouseEvent) => {
    e.stopPropagation();
    window.dispatchEvent(
      new CustomEvent("vibe:open_mai", { detail: { postId: post.id } })
    );
  };

  /** Traduction DeepL (repli mAI côté serveur) : langue cible = réglage ou navigateur. */
  const handleTranslate = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isTranslating || translation) return;
    setIsTranslating(true);
    try {
      const userLang = ApiService.resolveTargetLanguage();
      let res = await ApiService.translatePost(post.id, userLang);
      // Si la publication est déjà dans la langue cible (ex : post en français pour un utilisateur francophone),
      // on traduit vers l'anglais (ou vers le français si la cible initiale était l'anglais).
      if (res?.same_language) {
        const altLang =
          userLang.slice(0, 2).toUpperCase() === "FR" ? "EN-US" : "FR";
        res = await ApiService.translatePost(post.id, altLang);
      }
      if (res?.translation && !res.same_language) {
        const rawLang = res.detected_language || "";
        const prettyLang = rawLang
          ? res.provider === "deepl"
            ? TRANSLATION_LANGUAGES.find(
                (l) => l.code === rawLang.toUpperCase()
              )?.label || rawLang
            : rawLang
          : "";
        const targetLabel = res.target_lang
          ? TRANSLATION_LANGUAGES.find(
              (l) => l.code === res.target_lang?.toUpperCase()
            )?.label || res.target_lang
          : userLang.slice(0, 2).toUpperCase() === "FR" &&
              rawLang.toUpperCase().startsWith("FR")
            ? "Anglais"
            : undefined;
        setTranslation({
          language: prettyLang,
          provider: res.provider,
          targetLanguage: targetLabel,
          text: res.translation,
        });
      } else {
        NotificationService.showInAppToast(
          "Traduction indisponible",
          "La traduction n'a pas pu être récupérée.",
          "error"
        );
      }
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Traduction impossible",
        err?.message || "La traduction n'a pas pu être récupérée.",
        "error"
      );
    } finally {
      setIsTranslating(false);
    }
  };

  /** Écoute la publication avec la voix mAI (mini-lecteur flottant). */
  const handleListen = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowMenu(false);
    const plain = htmlToPlainText(post.content || "").trim();
    const snippet = plain.slice(0, 48);
    playQueue([
      {
        id: post.id,
        text: plain,
        title: `@${post.username}${snippet ? ` — ${snippet}${plain.length > 48 ? "…" : ""}` : ""}`,
      },
    ]);
  };

  const handleLike = async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    // BUG-55 : garde anti double-clic / course de rollback.
    if (likeInFlightRef.current) return;
    likeInFlightRef.current = true;
    const seq = ++likeSeqRef.current;
    const newLikedState = !isLiked;
    setIsLiked(newLikedState);
    setLikesCount((prev) => (newLikedState ? prev + 1 : Math.max(0, prev - 1)));
    if (newLikedState) {
      setLikeBurst(true);
      setBurstKey((k) => k + 1);
      setTimeout(() => setLikeBurst(false), 450);
      play("like");
    } else {
      play("unlike");
    }

    try {
      await ApiService.toggleLike(post.id);
    } catch {
      if (seq === likeSeqRef.current) {
        setIsLiked(!newLikedState);
        setLikesCount((prev) =>
          newLikedState ? Math.max(0, prev - 1) : prev + 1
        );
      }
    } finally {
      if (seq === likeSeqRef.current) {
        likeInFlightRef.current = false;
      }
    }
  };

  /** Double tap mobile sur le post / média : déclenche un like et une animation de cœur */
  const handleTouchDoubleTap = (e: React.MouseEvent | React.TouchEvent) => {
    const now = Date.now();
    const DOUBLE_TAP_DELAY = 320;
    if (now - lastTapRef.current < DOUBLE_TAP_DELAY) {
      e.stopPropagation();
      const target = e.currentTarget as HTMLElement;
      const rect = target.getBoundingClientRect();
      let clientX = rect.left + rect.width / 2;
      let clientY = rect.top + rect.height / 2;
      if ("clientX" in e && typeof (e as any).clientX === "number") {
        clientX = (e as React.MouseEvent).clientX;
        clientY = (e as React.MouseEvent).clientY;
      } else if ("touches" in e && e.touches[0]) {
        clientX = e.touches[0].clientX;
        clientY = e.touches[0].clientY;
      }
      setHeartFloatPos({ x: clientX - rect.left, y: clientY - rect.top });
      setTimeout(() => setHeartFloatPos(null), 780);

      play("like");
      if (!isLiked && !likeInFlightRef.current) {
        likeInFlightRef.current = true;
        const seq = ++likeSeqRef.current;
        setIsLiked(true);
        setLikesCount((prev) => prev + 1);
        setLikeBurst(true);
        setBurstKey((k) => k + 1);
        setTimeout(() => setLikeBurst(false), 450);
        ApiService.toggleLike(post.id)
          .catch(() => {
            if (seq === likeSeqRef.current) {
              setIsLiked(false);
              setLikesCount((prev) => Math.max(0, prev - 1));
            }
          })
          .finally(() => {
            if (seq === likeSeqRef.current) {
              likeInFlightRef.current = false;
            }
          });
      }
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  const handleRepost = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (repostInFlightRef.current) return;
    repostInFlightRef.current = true;
    const seq = ++repostSeqRef.current;
    const newRepostState = !isReposted;
    setIsReposted(newRepostState);
    setRepostsCount((prev) =>
      newRepostState ? prev + 1 : Math.max(0, prev - 1)
    );
    if (newRepostState) {
      setRepostBurst(true);
      setTimeout(() => setRepostBurst(false), 450);
      play("success");
    } else {
      play("medium");
    }

    try {
      await ApiService.toggleRepost(post.id);
    } catch {
      if (seq === repostSeqRef.current) {
        setIsReposted(!newRepostState);
        setRepostsCount((prev) =>
          newRepostState ? Math.max(0, prev - 1) : prev + 1
        );
      }
    } finally {
      if (seq === repostSeqRef.current) {
        repostInFlightRef.current = false;
      }
    }
  };

  const handleBookmark = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (bookmarkInFlightRef.current) return;
    bookmarkInFlightRef.current = true;
    const seq = ++bookmarkSeqRef.current;
    const next = !isBookmarked;
    setIsBookmarked(next);
    if (next) {
      setBookmarkBurst(true);
      setTimeout(() => setBookmarkBurst(false), 450);
      play("success");
    } else {
      play("light");
    }
    try {
      await ApiService.toggleBookmark(post.id);
    } catch {
      if (seq === bookmarkSeqRef.current) {
        setIsBookmarked(!next);
      }
    } finally {
      if (seq === bookmarkSeqRef.current) {
        bookmarkInFlightRef.current = false;
      }
    }
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    haptics.warning();
    const ok = await confirm({
      confirmLabel: "Supprimer",
      message: "Cette action est irréversible.",
      title: "Supprimer cette publication ?",
      tone: "danger",
    });
    if (!ok) return;
    setIsDeleting(true);
    try {
      await ApiService.deletePost(post.id);
      NotificationService.notifyPostDeleted();
      window.dispatchEvent(new CustomEvent("vibe:post_updated"));
      if (onPostDeleted) {
        onPostDeleted(post.id);
      }
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Erreur",
        err.message || "Erreur lors de la suppression.",
        "error"
      );
    } finally {
      setIsDeleting(false);
      setShowMenu(false);
    }
  };

  /** Épingle/désépingle la publication tout en haut du profil (max 2). */
  const handleTogglePin = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowMenu(false);
    const next = !isPinned;
    try {
      const res = await ApiService.setPostPinned(post.id, next);
      setIsPinned(Boolean(res.pinned));
      NotificationService.showInAppToast(
        res.pinned ? "Post épinglé" : "Post désépinglé",
        res.pinned
          ? "Il restera fixé tout en haut de votre profil."
          : "Il reprend sa place chronologique.",
        "info"
      );
      window.dispatchEvent(new CustomEvent("vibe:post_updated"));
    } catch (err: any) {
      if (err?.code === "PIN_LIMIT") {
        NotificationService.showInAppToast(
          "Limite atteinte",
          "Vous ne pouvez épingler que 2 publications maximum.",
          "error"
        );
      } else {
        NotificationService.showInAppToast(
          "Erreur",
          err?.message || "L'épinglage a échoué.",
          "error"
        );
      }
    }
  };

  /** Met en avant un post d'un autre compte sur son profil (max 2 au total). */
  const handleToggleProfilePin = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowMenu(false);
    const next = !isPinnedByProfile;
    try {
      const res = await ApiService.setPostProfilePinned(post.id, next);
      setIsPinnedByProfile(Boolean(res.pinned));
      haptics.success();
      NotificationService.showInAppToast(
        res.pinned ? "Post mis en avant" : "Post retiré",
        res.pinned
          ? "Il apparaît en tête de votre profil avec son auteur original."
          : "Il ne figure plus sur votre profil.",
        "info"
      );
      window.dispatchEvent(new CustomEvent("vibe:post_updated"));
    } catch (err: any) {
      if (err?.code === "PIN_LIMIT") {
        haptics.warning();
        NotificationService.showInAppToast(
          "Limite atteinte",
          "Vous ne pouvez épingler que 2 publications maximum.",
          "error"
        );
      } else {
        NotificationService.showInAppToast(
          "Erreur",
          err?.message || "L'épinglage a échoué.",
          "error"
        );
      }
    }
  };

  /** Mute : les publications/notifications de l'auteur disparaissent, en silence. */
  const handleMuteAuthor = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowMenu(false);
    try {
      await ApiService.muteUser(post.username, true);
      NotificationService.showInAppToast(
        "Compte masqué",
        `Les publications de @${post.username} n'apparaîtront plus dans votre fil.`,
        "info"
      );
      window.dispatchEvent(new CustomEvent("vibe:feed_refresh"));
      onPostDeleted?.(post.id);
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "Le masquage a échoué.",
        "error"
      );
    }
  };

  /** Block : coupe tout contact de manière visible (DM, follow, notifications). */
  const handleBlockAuthor = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowMenu(false);
    const ok = await confirm({
      confirmLabel: "Bloquer",
      message:
        "Cette action coupe tout contact de manière visible : messages, abonnement et notifications.",
      title: `Bloquer @${post.username} ?`,
      tone: "danger",
    });
    if (!ok) return;
    try {
      await ApiService.blockUser(post.author_id);
      NotificationService.showInAppToast(
        "Compte bloqué",
        `@${post.username} ne pourra plus interagir avec vous.`,
        "info"
      );
      window.dispatchEvent(new CustomEvent("vibe:feed_refresh"));
      onPostDeleted?.(post.id);
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "Le blocage a échoué.",
        "error"
      );
    }
  };
  return {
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
  };
}
