/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — PROFILE PAGE (src/pages/ProfilePage.tsx)
 * User profile view with file-only Avatar/Banner uploads, Verified Badge & Username edit
 * ============================================================================
 */

import {
  ArrowLeftIcon as ArrowLeft,
  BanIcon as Ban,
  BarChart2Icon as BarChart2,
  CalendarClockIcon as CalendarClock,
  EyeOffIcon as EyeOff,
  Loader2Icon as Loader2,
  LogOutIcon as LogOut,
  MoreHorizontalIcon as MoreHorizontal,
  SettingsIcon,
  Share2Icon as Share2,
} from "@mdevs/icons";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfirmDialog } from "@/components/vibe/common/ConfirmDialog";
import type { RichTextEditorHandle } from "@/components/vibe/common/RichTextEditor";
import { VerifiedBadge } from "@/components/vibe/common/VerifiedBadge";
import { PostCard } from "@/components/vibe/feed/PostCard";
import { ProfileCreatorTabs } from "@/components/vibe/profile/ProfileCreatorTabs";
import { ProfileEditModal } from "@/components/vibe/profile/ProfileEditModal";
import { ProfileFollowModal } from "@/components/vibe/profile/ProfileFollowModal";
import { ProfileHeroSection } from "@/components/vibe/profile/ProfileHeroSection";
import { ProfileShareModal } from "@/components/vibe/profile/ProfileShareModal";
import { useAuth } from "@/lib/vibe/context/AuthContext";
import { ApiService } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import { NotificationService } from "@/lib/vibe/services/notificationService";
import type { Post, Profile, ProfileListUser } from "@/lib/vibe/types/vibe";
import { useLocation, useNavigate } from "../router";

interface ProfilePageProps {
  /** Seed serveur de premier écran (voir lib/vibe/server/hydration.ts). */
  hydration?: import("@/lib/vibe/types/vibe").VibeHydrationSeed<unknown>;
  onBack?: () => void;
  onOpenProfile: (username: string) => void;
  onOpenThread: (post: Post) => void;
  username?: string;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  username,
  hydration,
  onBack,
  onOpenThread,
  onOpenProfile,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    user,
    profile: authProfile,
    updateUserAvatar,
    updateUser,
    refreshProfile,
    logout,
    isLoadingSession,
  } = useAuth();
  const rawTarget = username || user?.username || "utilisateur";
  const targetUsername = rawTarget.replace(/^@/, "");
  const isSelf = Boolean(
    user?.username &&
      user.username.toLowerCase().replace(/^@/, "") ===
        targetUsername.toLowerCase()
  );

  const [profile, setProfile] = useState<Profile | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [likedPosts, setLikedPosts] = useState<Post[]>([]);
  const [isLoadingLiked, setIsLoadingLiked] = useState(false);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    "archive" | "likes" | "media" | "posts" | "replies" | "scheduled" | "stats"
  >("posts");
  const [creatorStats, setCreatorStats] = useState<{
    total_views: number;
    total_likes: number;
    total_reposts: number;
    total_replies: number;
    posts_count: number;
    top_post: Post | null;
    daily: Array<{ day: string; views: number; posts: number }>;
  } | null>(null);
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  const [isFollowing, setIsFollowing] = useState(false);
  const [isPostNotifOn, setIsPostNotifOn] = useState(false);
  // Cercle Privé : ce membre fait-il partie de MON cercle ?
  const [isInCircle, setIsInCircle] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  // Modération sur les profils d'autrui : mute (silencieux) / block (visible)
  const [showModMenu, setShowModMenu] = useState(false);
  const { confirm, confirmDialog } = useConfirmDialog();
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [blockedMe, setBlockedMe] = useState(false);
  const [mutedByMe, setMutedByMe] = useState(false);

  // Listes abonnés / abonnements (modale) + vues du profil (soi-même)
  const [followersModal, setFollowersModal] = useState<
    "followers" | "following" | null
  >(null);
  const [followList, setFollowList] = useState<ProfileListUser[]>([]);
  const [followListOffset, setFollowListOffset] = useState(0);
  const [followListHasMore, setFollowListHasMore] = useState(false);
  const [isLoadingFollowList, setIsLoadingFollowList] = useState(false);
  const [followBusyIds, setFollowBusyIds] = useState<Set<string>>(new Set());
  const [profileViews, setProfileViews] = useState<{
    total: number;
    series: Array<{ day: string; views: number }>;
  } | null>(null);

  // Edit fields
  const [editUsername, setEditUsername] = useState("");
  const [editName, setEditName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editInterests, setEditInterests] = useState<string[]>([]);
  const [editWebsite, setEditWebsite] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editAvatar, setEditAvatar] = useState("");
  const [editBanner, setEditBanner] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isUploadingBanner, setIsUploadingBanner] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const bioEditorRef = useRef<RichTextEditorHandle>(null);

  // ── Listes d'abonnés / abonnements (modale + pagination) ──
  const loadFollowList = useCallback(
    async (kind: "followers" | "following", offset: number) => {
      setIsLoadingFollowList(true);
      try {
        const res =
          kind === "followers"
            ? await ApiService.getProfileFollowers(targetUsername, 20, offset)
            : await ApiService.getProfileFollowing(targetUsername, 20, offset);
        const users = (res.users || []) as ProfileListUser[];
        setFollowList((prev) => (offset === 0 ? users : [...prev, ...users]));
        setFollowListOffset(offset + users.length);
        setFollowListHasMore(Boolean(res.has_more));
      } catch (err: any) {
        NotificationService.showInAppToast(
          "Erreur",
          err?.message || "Impossible de charger la liste.",
          "error"
        );
      } finally {
        setIsLoadingFollowList(false);
      }
    },
    [targetUsername]
  );

  const openFollowModal = (kind: "followers" | "following") => {
    haptics.light();
    setFollowersModal(kind);
    setFollowList([]);
    setFollowListOffset(0);
    setFollowListHasMore(false);
    loadFollowList(kind, 0);
  };

  const handleToggleFollowInList = async (u: ProfileListUser) => {
    if (!user || String(u.id) === String(user.id)) return;
    setFollowBusyIds((prev) => new Set(prev).add(String(u.id)));
    try {
      const res = await ApiService.toggleFollow(u.username);
      setFollowList((list) =>
        list.map((x) =>
          String(x.id) === String(u.id)
            ? { ...x, is_following: res.following }
            : x
        )
      );
      haptics.success();
    } catch {
      haptics.error();
    } finally {
      setFollowBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(String(u.id));
        return next;
      });
    }
  };

  // Vues du profil (soi-même, onglet Stats) — 30 jours
  useEffect(() => {
    if (!isSelf || activeTab !== "stats") return;
    let cancelled = false;
    ApiService.getProfileViews("30d")
      .then((res) => {
        if (!cancelled)
          setProfileViews({ series: res.series || [], total: res.total || 0 });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isSelf, activeTab]);

  const applyProfile = useCallback(
    (data: { posts: Post[]; profile: Profile }) => {
      setProfile(data.profile);
      setPosts(data.posts || []);
      setIsFollowing(Boolean((data.profile as any).isFollowing));
      setBlockedByMe(Boolean((data.profile as any).blocked_by_me));
      setBlockedMe(Boolean((data.profile as any).blocked_me));
      setMutedByMe(Boolean((data.profile as any).muted_by_me));
      setEditUsername(data.profile.username || targetUsername);
      setEditName(data.profile.displayName || "");
      setEditBio(data.profile.bio || "");
      setEditInterests(data.profile.interests ?? []);
      setEditWebsite(data.profile.website || "");
      setEditLocation(data.profile.location || "");
      setEditAvatar(data.profile.avatarUrl || "");
      setEditBanner(data.profile.bannerUrl || "");
    },
    [targetUsername]
  );

  /**
   * Graine lue en base par la page serveur. Elle n'est exploitable que si elle
   * décrit le profil demandé ET le visiteur courant — ses drapeaux (`has_liked`,
   * blocages, abonnement) sont propres au viewer. Sinon, null : retour à
   * l'appel API, comportement historique.
   */
  const profileSeed = useCallback((): {
    posts: Post[];
    profile: Profile;
  } | null => {
    if (!hydration?.data) {
      return null;
    }
    const data = hydration.data as { posts?: Post[]; profile?: Profile };
    if (!data.profile) {
      return null;
    }
    const seedUser = String(data.profile.username || "").toLowerCase();
    if (seedUser !== targetUsername.toLowerCase()) {
      return null;
    }
    if (hydration.as !== null) {
      if (user && String(hydration.as) !== String(user.id ?? "")) {
        return null;
      }
    } else if (user) {
      return null;
    }
    return { posts: data.posts || [], profile: data.profile };
  }, [hydration, targetUsername, user]);

  const fetchProfile = useCallback(async () => {
    setIsLoadingProfile(true);
    setProfileError(null);
    try {
      const data = await ApiService.getProfile(targetUsername);
      applyProfile(data);
    } catch (err: any) {
      if (isSelf && authProfile) {
        setProfile(authProfile);
        setEditUsername(user?.username || targetUsername);
        setEditName(authProfile.displayName || "");
        setEditBio(authProfile.bio || "");
        setEditAvatar(authProfile.avatarUrl || "");
        setEditInterests(authProfile.interests ?? []);
        setEditWebsite(authProfile.website || "");
        setEditLocation(authProfile.location || "");
        setEditBanner(authProfile.bannerUrl || "");
      } else {
        setProfileError(err?.message || "Impossible de charger ce profil.");
      }
    } finally {
      setIsLoadingProfile(false);
    }
  }, [applyProfile, targetUsername, isSelf, authProfile, user?.username]);

  useEffect(() => {
    if (!username && isLoadingSession) return;
    const seed = profileSeed();
    if (seed) {
      // Premier écran déjà lu en base : aucun `GET /v1/profiles/:username`.
      // La graine rejoint le cache API pour que les autres composants
      // (cartes de post, prefetch) la lisent en mémoire.
      applyProfile(seed);
      setIsLoadingProfile(false);
      ApiService.seedCache(ApiService.profileEndpoint(targetUsername), seed);
    } else {
      queueMicrotask(() => {
        fetchProfile();
      });
    }
    // État du bouton « Cercle Privé » (profils d'autrui uniquement)
    if (!isSelf && targetUsername) {
      ApiService.checkCircle(targetUsername)
        .then((res) => setIsInCircle(Boolean(res?.in_circle)))
        .catch(() => {});
      ApiService.getPostSubscription(targetUsername)
        .then((res) => setIsPostNotifOn(Boolean(res?.subscribed)))
        .catch(() => setIsPostNotifOn(false));
      // Visite profil : comptage serveur anti-spam (fire-and-forget)
      ApiService.trackProfileView(targetUsername, "profile").catch(() => {});
    } else {
      setIsInCircle(false);
      setIsPostNotifOn(false);
    }
    const handlePostUpdated = () => {
      fetchProfile();
    };
    window.addEventListener("vibe:post_updated", handlePostUpdated);
    return () => {
      window.removeEventListener("vibe:post_updated", handlePostUpdated);
    };
  }, [
    applyProfile,
    fetchProfile,
    isLoadingSession,
    isSelf,
    profileSeed,
    targetUsername,
    username,
  ]);

  useEffect(() => {
    if (!isSelf || isLoadingProfile) return;
    const params = new URLSearchParams(location.search);
    if (params.get("edit") === "1") {
      setIsEditOpen(true);
    }
  }, [isLoadingProfile, isSelf, location.search]);

  // Charger les publications aimées au clic sur l'onglet 'likes'
  useEffect(() => {
    if (activeTab === "likes" && likedPosts.length === 0) {
      queueMicrotask(() => {
        setIsLoadingLiked(true);
        ApiService.getUserLikedPosts(targetUsername)
          .then((res) => setLikedPosts(res.posts || []))
          .catch(() => setLikedPosts([]))
          .finally(() => setIsLoadingLiked(false));
      });
    }
  }, [activeTab, targetUsername, likedPosts.length]);

  // Charger les stats créateur à l'ouverture de l'onglet 'stats' (soi-même)
  useEffect(() => {
    if (activeTab === "stats" && isSelf && !creatorStats && !isLoadingStats) {
      queueMicrotask(() => {
        setIsLoadingStats(true);
        ApiService.getCreatorStats()
          .then((res) => setCreatorStats(res))
          .catch(() => setCreatorStats(null))
          .finally(() => setIsLoadingStats(false));
      });
    }
  }, [activeTab, isSelf, creatorStats, isLoadingStats]);

  const handleFollowToggle = async () => {
    haptics.medium();
    const next = !isFollowing;
    setIsFollowing(next);
    // Mise à jour immédiate des compteurs affichés
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            followersCount: Math.max(
              0,
              (prev.followersCount || 0) + (next ? 1 : -1)
            ),
          }
        : prev
    );
    try {
      await ApiService.toggleFollow(targetUsername);
    } catch {
      setIsFollowing(!next);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              followersCount: Math.max(
                0,
                (prev.followersCount || 0) + (next ? -1 : 1)
              ),
            }
          : prev
      );
    }
  };

  /** Active/désactive les notifications de nouveaux posts de ce compte. */
  const handlePostNotifToggle = async () => {
    const next = !isPostNotifOn;
    setIsPostNotifOn(next);
    try {
      const res = await ApiService.togglePostSubscription(targetUsername);
      setIsPostNotifOn(Boolean(res?.subscribed));
      NotificationService.showInAppToast(
        res?.subscribed
          ? "Notifications activées"
          : "Notifications désactivées",
        res?.subscribed
          ? `Vous serez notifié des nouvelles Vibe de @${targetUsername}.`
          : `Vous ne serez plus notifié des nouvelles Vibe de @${targetUsername}.`,
        "info"
      );
    } catch (err: any) {
      setIsPostNotifOn(!next);
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "L'abonnement aux posts a échoué.",
        "error"
      );
    }
  };

  /** Mute : masque silencieusement les publications/notifications de ce compte. */
  const handleToggleMute = async () => {
    setShowModMenu(false);
    try {
      const res = await ApiService.muteUser(targetUsername, !mutedByMe);
      const nowMuted = Boolean(res?.muted);
      setMutedByMe(nowMuted);
      NotificationService.showInAppToast(
        nowMuted ? "Compte masqué" : "Compte réactivé",
        nowMuted
          ? `Les publications de @${targetUsername} n'apparaîtront plus dans votre fil.`
          : `Les publications de @${targetUsername} réapparaissent dans votre fil.`,
        "info"
      );
      window.dispatchEvent(new CustomEvent("vibe:feed_refresh"));
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "Le masquage a échoué.",
        "error"
      );
    }
  };

  /** Ajoute ou retire ce profil de mon Cercle Privé (audience des posts « Cercle Privé »). */
  const handleCircleToggle = async () => {
    if (!targetUsername) return;
    const next = !isInCircle;
    setIsInCircle(next);
    try {
      if (next) {
        await ApiService.addToCircle(targetUsername);
        NotificationService.showInAppToast(
          "Cercle Privé",
          `@${targetUsername} verra vos publications « Cercle Privé ».`,
          "success"
        );
      } else {
        await ApiService.removeFromCircle(targetUsername);
        NotificationService.showInAppToast(
          "Cercle Privé",
          `@${targetUsername} a été retiré de votre cercle.`,
          "info"
        );
      }
    } catch (err: any) {
      setIsInCircle(!next);
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "La modification du cercle a échoué.",
        "error"
      );
    }
  };

  /** Block : coupe tout contact de manière visible (DM, follow, notifications). */
  const handleToggleBlock = async () => {
    setShowModMenu(false);
    if (!blockedByMe) {
      const ok = await confirm({
        confirmLabel: "Bloquer",
        message:
          "Cette action coupe tout contact de manière visible : messages, abonnement et notifications.",
        title: `Bloquer @${targetUsername} ?`,
        tone: "danger",
      });
      if (!ok) return;
    }
    const targetId = String(profile?.id || "");
    if (!targetId) return;
    try {
      if (blockedByMe) {
        await ApiService.unblockUser(targetId);
      } else {
        await ApiService.blockUser(targetId);
        // Le blocage coupe l'abonnement existant
        if (isFollowing) {
          try {
            await ApiService.toggleFollow(targetUsername);
          } catch {}
          setIsFollowing(false);
        }
      }
      setBlockedByMe(!blockedByMe);
      setMutedByMe(false);
      NotificationService.showInAppToast(
        blockedByMe ? "Compte débloqué" : "Compte bloqué",
        blockedByMe
          ? `@${targetUsername} peut de nouveau interagir avec vous.`
          : `@${targetUsername} ne pourra plus interagir avec vous.`,
        "info"
      );
      window.dispatchEvent(new CustomEvent("vibe:feed_refresh"));
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Erreur",
        err?.message || "Le blocage a échoué.",
        "error"
      );
    }
  };

  const handleDirectAvatarUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingAvatar(true);
    try {
      const res = await ApiService.uploadAvatar(file);
      if (res.avatarUrl) {
        setEditAvatar(res.avatarUrl);
        await updateUserAvatar(res.avatarUrl);
        await fetchProfile();
        await refreshProfile();
      }
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Erreur",
        `Upload photo de profil impossible : ${err.message}`,
        "error"
      );
    } finally {
      setIsUploadingAvatar(false);
      if (avatarInputRef.current) avatarInputRef.current.value = "";
    }
  };

  const handleDirectBannerUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingBanner(true);
    try {
      const res = await ApiService.uploadFile(file);
      if (res.url) {
        setEditBanner(res.url);
        await ApiService.updateProfile({ bannerUrl: res.url });
        await fetchProfile();
      }
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Erreur",
        `Upload bannière impossible : ${err.message}`,
        "error"
      );
    } finally {
      setIsUploadingBanner(false);
      if (bannerInputRef.current) bannerInputRef.current.value = "";
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditError(null);
    setIsSaving(true);
    try {
      const cleanUser = editUsername.trim().toLowerCase().replace(/^@/, "");

      if (cleanUser && !/^(?=.*[a-z_])[a-z0-9_]{2,30}$/.test(cleanUser)) {
        setEditError(
          "Le nom d'utilisateur doit comporter entre 2 et 30 caractères (lettres minuscules, chiffres, _)."
        );
        setIsSaving(false);
        return;
      }

      const res = await ApiService.updateProfile({
        avatarUrl: editAvatar,
        bannerUrl: editBanner,
        bio: bioEditorRef.current?.getHTML() ?? editBio,
        displayName: editName.trim(),
        interests: editInterests,
        location: editLocation.trim(),
        username: cleanUser || undefined,
        website: editWebsite.trim(),
      } as any);

      // Synchroniser l'utilisateur avec la réponse du serveur (username modifié inclus)
      const updatedProfile = (res as any)?.profile;
      const finalUsername = updatedProfile?.username || cleanUser;
      if (finalUsername) {
        updateUser({
          avatar_url: updatedProfile?.avatarUrl || editAvatar,
          username: finalUsername,
        });
        navigate(`/@${finalUsername}`, { replace: true });
      }
      await refreshProfile();
      await fetchProfile();
      setIsEditOpen(false);
    } catch (err: any) {
      setEditError(err.message || "Erreur lors de la modification du profil.");
    } finally {
      setIsSaving(false);
    }
  };

  const activeAvatar =
    profile?.avatarUrl ||
    (isSelf ? authProfile?.avatarUrl || user?.avatar_url : null);
  // Coche bleue masquée par le propriétaire (réglage hide_verified_badge)
  const hideVerifiedBadge = Boolean(profile?.hide_verified_badge);
  const isVerified =
    !hideVerifiedBadge &&
    Boolean(
      profile?.is_verified ||
        (profile as any)?.isVerified ||
        (isSelf && user?.is_verified) ||
        ["plus", "pro", "max"].includes(
          ((isSelf ? user?.tier : profile?.tier) || "").toLowerCase().trim()
        )
    );

  const displayedPosts = useMemo(() => {
    if (activeTab === "media") {
      return posts.filter((p) => p.media_assets && p.media_assets.length > 0);
    }
    if (activeTab === "likes") {
      return likedPosts;
    }
    if (activeTab === "replies") {
      return posts.filter(
        (p) => (p as any).is_reply || Number(p.replies_count || 0) > 0
      );
    }
    return posts;
  }, [activeTab, posts, likedPosts]);

  return (
    <div className="flex-1 min-h-screen border-r border-zinc-800 bg-black pb-8 select-none">
      {/* Hidden file inputs for direct camera / file upload via storage.ts */}
      <input
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={handleDirectAvatarUpload}
        ref={avatarInputRef}
        type="file"
      />
      <input
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={handleDirectBannerUpload}
        ref={bannerInputRef}
        type="file"
      />

      {/* Top Bar */}
      <header className="sticky top-0 z-20 backdrop-blur-md bg-black/80 border-b border-zinc-800 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between">
        <div className="flex items-center gap-4">
          {onBack && (
            <button
              className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900"
              onClick={onBack}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div>
            <h1 className="text-base font-bold text-white tracking-tight flex items-center gap-1.5">
              <span>
                {profile?.displayName ||
                  (isLoadingProfile ? "Chargement..." : targetUsername)}
              </span>
              <VerifiedBadge isVerified={isVerified} size="sm" />
            </h1>
            <p className="text-xs text-zinc-500 font-mono">
              {posts.length}{" "}
              {posts.length <= 1 ? "publication" : "publications"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isSelf && (
            <button
              className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors"
              onClick={() => navigate("/settings")}
              title="Paramètres & Personnalisation"
            >
              <SettingsIcon className="w-4 h-4" />
            </button>
          )}
          {isSelf && (
            <button
              aria-label="Voir mes statistiques"
              className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors"
              data-tour="profile-stats-button"
              onClick={() => navigate("/stats")}
              title="Mes statistiques créateur"
            >
              <BarChart2 className="w-4 h-4" />
            </button>
          )}
          <button
            className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors"
            onClick={() => setIsShareOpen(true)}
            title="Partager le profil (Carte, QR Code, Lien)"
          >
            <Share2 className="w-4 h-4" />
          </button>

          {isSelf && (
            <button
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-red-900/50 bg-red-950/20 text-red-400 text-xs font-medium hover:bg-red-950/40 transition-colors"
              onClick={async () => {
                const ok = await confirm({
                  cancelLabel: "Annuler",
                  confirmLabel: "Se déconnecter",
                  message:
                    "Votre session unifiée mAI Web et Vibe sera fermée sur cet appareil.",
                  title: "Se déconnecter ?",
                  tone: "danger",
                });
                if (ok) {
                  await logout({ fullSignOut: true });
                }
              }}
              title="Se déconnecter"
              type="button"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Déconnexion</span>
            </button>
          )}

          {/* Menu de modération (profil d'autrui) : Masquer / Bloquer */}
          {!isSelf && (
            <div className="relative">
              {showModMenu && (
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setShowModMenu(false)}
                />
              )}
              <button
                className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors"
                onClick={() => setShowModMenu(!showModMenu)}
                title="Plus d'options"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {showModMenu && (
                <div className="absolute right-0 top-9 z-30 w-56 vibe-menu rounded-2xl p-1.5 space-y-1">
                  <button
                    className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
                    onClick={handleToggleMute}
                  >
                    <EyeOff className="w-3.5 h-3.5 text-white" />
                    <span>
                      {mutedByMe
                        ? `Réactiver @${targetUsername}`
                        : `Masquer @${targetUsername}`}
                    </span>
                  </button>
                  <button
                    className="w-full text-left px-3 py-2 rounded-xl text-xs text-red-400 hover:text-red-300 hover:bg-red-950/40 flex items-center gap-2"
                    onClick={handleToggleBlock}
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>
                      {blockedByMe
                        ? `Débloquer @${targetUsername}`
                        : `Bloquer @${targetUsername}`}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      <ProfileHeroSection
        activeAvatar={activeAvatar}
        avatarInputRef={avatarInputRef}
        bannerInputRef={bannerInputRef}
        blockedByMe={blockedByMe}
        blockedMe={blockedMe}
        handleCircleToggle={handleCircleToggle}
        handleFollowToggle={handleFollowToggle}
        handlePostNotifToggle={handlePostNotifToggle}
        handleToggleBlock={handleToggleBlock}
        hideVerifiedBadge={hideVerifiedBadge}
        isFollowing={isFollowing}
        isInCircle={isInCircle}
        isLoadingProfile={isLoadingProfile}
        isPostNotifOn={isPostNotifOn}
        isSelf={isSelf}
        isUploadingAvatar={isUploadingAvatar}
        isUploadingBanner={isUploadingBanner}
        isVerified={isVerified}
        mutedByMe={mutedByMe}
        onOpenProfile={onOpenProfile}
        openFollowModal={openFollowModal}
        profile={profile}
        setIsEditOpen={setIsEditOpen}
        setIsShareOpen={setIsShareOpen}
        targetUsername={targetUsername}
        user={user}
      />

      {/* Sub-Tabs */}
      <div className="flex border-b border-zinc-800 bg-zinc-950 overflow-x-auto">
        {(["posts", "replies", "media", "likes"] as const).map((tab) => (
          <button
            className="flex-1 min-w-20 py-3 text-center text-xs font-semibold uppercase tracking-wider relative transition-colors hover:bg-zinc-900"
            key={tab}
            onClick={() => {
              haptics.light();
              setActiveTab(tab);
            }}
          >
            <span
              className={activeTab === tab ? "text-white" : "text-zinc-500"}
            >
              {tab === "posts"
                ? "Vibes"
                : tab === "replies"
                  ? "Réponses"
                  : tab === "media"
                    ? "Médias"
                    : "J’aime"}
            </span>
            {activeTab === tab && (
              <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-1 bg-white rounded-full" />
            )}
          </button>
        ))}
        {isSelf && (
          <>
            <button
              className="flex-1 min-w-20 py-3 text-center text-xs font-semibold uppercase tracking-wider relative transition-colors hover:bg-zinc-900"
              onClick={() => {
                haptics.light();
                setActiveTab("stats");
              }}
              title="Statistiques créateur (30 jours)"
            >
              <span
                className={`inline-flex items-center gap-1 ${activeTab === "stats" ? "text-white" : "text-zinc-500"}`}
              >
                <BarChart2 className="w-3.5 h-3.5" />
                Stats
              </span>
              {activeTab === "stats" && (
                <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-1 bg-white rounded-full" />
              )}
            </button>
            <button
              className="flex-1 min-w-20 py-3 text-center text-xs font-semibold uppercase tracking-wider relative transition-colors hover:bg-zinc-900"
              onClick={() => {
                haptics.light();
                setActiveTab("scheduled");
              }}
              title="Posts programmés"
            >
              <span
                className={`inline-flex items-center gap-1 ${activeTab === "scheduled" ? "text-white" : "text-zinc-500"}`}
              >
                <CalendarClock className="w-3.5 h-3.5" />
                Programmés
              </span>
              {activeTab === "scheduled" && (
                <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-1 bg-white rounded-full" />
              )}
            </button>
            <button
              className="flex-1 min-w-20 py-3 text-center text-xs font-semibold uppercase tracking-wider relative transition-colors hover:bg-zinc-900"
              onClick={() => {
                haptics.light();
                setActiveTab("archive");
              }}
              title="Stories archivées (après 24 h)"
            >
              <span
                className={`inline-flex items-center gap-1 ${activeTab === "archive" ? "text-white" : "text-zinc-500"}`}
              >
                Archive
              </span>
              {activeTab === "archive" && (
                <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-1 bg-white rounded-full" />
              )}
            </button>
          </>
        )}
      </div>

      <ProfileCreatorTabs
        activeAvatar={activeAvatar}
        activeTab={activeTab}
        creatorStats={creatorStats}
        isLoadingStats={isLoadingStats}
        isSelf={isSelf}
        onOpenProfile={onOpenProfile}
        onOpenThread={onOpenThread}
        profile={profile}
        profileViews={profileViews}
        targetUsername={targetUsername}
      />

      {/* Real Posts Stream from DB (masqué sur les onglets stats/programmés) */}
      {activeTab !== "stats" && activeTab !== "scheduled" && (
        <div className="divide-y divide-zinc-900">
          {(isLoadingProfile || (activeTab === "likes" && isLoadingLiked)) && (
            <div className="p-16 text-center text-zinc-400 text-sm flex flex-col items-center gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-zinc-500" />
              <span>
                {activeTab === "likes"
                  ? "Chargement des mentions J’aime…"
                  : "Chargement des publications…"}
              </span>
            </div>
          )}

          {!isLoadingProfile &&
            !(activeTab === "likes" && isLoadingLiked) &&
            profileError && (
              <div className="p-16 text-center text-zinc-500 text-xs flex flex-col items-center gap-3">
                <span>{profileError}</span>
                <button
                  className="py-2 px-4 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-200 text-xs font-semibold hover:bg-zinc-800"
                  onClick={fetchProfile}
                >
                  Réessayer
                </button>
              </div>
            )}

          {!isLoadingProfile &&
            !(activeTab === "likes" && isLoadingLiked) &&
            !profileError &&
            displayedPosts.map((p) => (
              <PostCard
                key={p.id}
                onOpenProfile={onOpenProfile}
                onOpenThread={onOpenThread}
                onPostDeleted={(postId) => {
                  setPosts((prev) =>
                    prev.filter((x) => String(x.id) !== String(postId))
                  );
                  setLikedPosts((prev) =>
                    prev.filter((x) => String(x.id) !== String(postId))
                  );
                }}
                post={p}
              />
            ))}

          {!isLoadingProfile &&
            !(activeTab === "likes" && isLoadingLiked) &&
            !profileError &&
            displayedPosts.length === 0 && (
              <div className="p-16 text-center text-zinc-500 text-xs">
                {activeTab === "media"
                  ? "Aucun média partagé pour le moment."
                  : activeTab === "likes"
                    ? "Aucune mention J’aime pour le moment."
                    : activeTab === "replies"
                      ? "Aucune réponse publiée pour le moment."
                      : "Aucune vibe publiée pour le moment."}
              </div>
            )}
        </div>
      )}

      <ProfileEditModal
        avatarInputRef={avatarInputRef}
        bannerInputRef={bannerInputRef}
        bioEditorRef={bioEditorRef}
        editBio={editBio}
        editError={editError}
        editInterests={editInterests}
        editLocation={editLocation}
        editName={editName}
        editUsername={editUsername}
        editWebsite={editWebsite}
        handleSaveProfile={handleSaveProfile}
        isEditOpen={isEditOpen}
        isSaving={isSaving}
        isUploadingAvatar={isUploadingAvatar}
        isUploadingBanner={isUploadingBanner}
        setEditInterests={setEditInterests}
        setEditLocation={setEditLocation}
        setEditName={setEditName}
        setEditUsername={setEditUsername}
        setEditWebsite={setEditWebsite}
        setIsEditOpen={setIsEditOpen}
        targetUsername={targetUsername}
      />

      <ProfileFollowModal
        followBusyIds={followBusyIds}
        followersModal={followersModal}
        followList={followList}
        followListHasMore={followListHasMore}
        followListOffset={followListOffset}
        handleToggleFollowInList={handleToggleFollowInList}
        isLoadingFollowList={isLoadingFollowList}
        loadFollowList={loadFollowList}
        onOpenProfile={onOpenProfile}
        setFollowersModal={setFollowersModal}
        user={user}
      />

      {/* Profile Share Modal (Carte HD, QR Code Amélioré, Liens) */}
      <ProfileShareModal
        isOpen={isShareOpen}
        isVerified={isVerified}
        onClose={() => setIsShareOpen(false)}
        profile={profile}
        targetUsername={targetUsername}
        tier={
          hideVerifiedBadge ? undefined : isSelf ? user?.tier : profile?.tier
        }
      />

      {confirmDialog}
    </div>
  );
};
