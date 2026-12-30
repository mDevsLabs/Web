/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — PROFILE PAGE (src/pages/ProfilePage.tsx)
 * User profile view with file-only Avatar/Banner uploads, Verified Badge & Username edit
 * ============================================================================
 */

import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfirmDialog } from "@/components/vibe/common/ConfirmDialog";
import type { RichTextEditorHandle } from "@/components/vibe/common/RichTextEditor";
import { ProfilePostsStream } from "@/components/vibe/pages/ProfilePostsStream";
import { ProfileCreatorTabs } from "@/components/vibe/profile/ProfileCreatorTabs";
import { ProfileEditModal } from "@/components/vibe/profile/ProfileEditModal";
import { ProfileFollowModal } from "@/components/vibe/profile/ProfileFollowModal";
import { ProfileHeroSection } from "@/components/vibe/profile/ProfileHeroSection";
import {
  ProfileSubTabs,
  ProfileTopBar,
} from "@/components/vibe/profile/ProfilePageChrome";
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
  const followInFlightRef = useRef(false);
  const followSeqRef = useRef(0);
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

  const profileSeqRef = useRef(0);
  const fetchProfile = useCallback(
    async (expectedTarget?: string) => {
      const seq = ++profileSeqRef.current;
      const requested = expectedTarget ?? targetUsername;
      setIsLoadingProfile(true);
      setProfileError(null);
      try {
        const data = await ApiService.getProfile(requested);
        if (seq !== profileSeqRef.current) return;
        applyProfile(data);
      } catch (err: any) {
        if (seq !== profileSeqRef.current) return;
        if (isSelf && authProfile) {
          setProfile(authProfile);
          setEditUsername(user?.username || requested);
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
        if (seq === profileSeqRef.current) {
          setIsLoadingProfile(false);
        }
      }
    },
    [applyProfile, targetUsername, isSelf, authProfile, user?.username]
  );

  useEffect(() => {
    if (!username && isLoadingSession) return;
    let cancelled = false;
    // BUG-31 : réinitialise les états liés au profil précédent (likes inclus)
    // avant de charger la nouvelle cible.
    setLikedPosts([]);
    setIsInCircle(false);
    setIsPostNotifOn(false);
    const seed = profileSeed();
    if (seed) {
      profileSeqRef.current += 1;
      applyProfile(seed);
      setIsLoadingProfile(false);
      ApiService.seedCache(ApiService.profileEndpoint(targetUsername), seed);
    } else {
      queueMicrotask(() => {
        if (!cancelled) {
          void fetchProfile(targetUsername);
        }
      });
    }
    // État du bouton « Cercle Privé » (profils d'autrui uniquement)
    if (!isSelf && targetUsername) {
      ApiService.checkCircle(targetUsername)
        .then((res) => {
          if (!cancelled) setIsInCircle(Boolean(res?.in_circle));
        })
        .catch(() => {});
      ApiService.getPostSubscription(targetUsername)
        .then((res) => {
          if (!cancelled) setIsPostNotifOn(Boolean(res?.subscribed));
        })
        .catch(() => {
          if (!cancelled) setIsPostNotifOn(false);
        });
      // Visite profil : comptage serveur anti-spam (fire-and-forget)
      ApiService.trackProfileView(targetUsername, "profile").catch(() => {});
    }
    const handlePostUpdated = () => {
      if (!cancelled) {
        void fetchProfile(targetUsername);
      }
    };
    window.addEventListener("vibe:post_updated", handlePostUpdated);
    return () => {
      cancelled = true;
      profileSeqRef.current += 1;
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
      let cancelled = false;
      queueMicrotask(() => {
        if (cancelled) return;
        setIsLoadingLiked(true);
        ApiService.getUserLikedPosts(targetUsername)
          .then((res) => {
            if (!cancelled) setLikedPosts(res.posts || []);
          })
          .catch(() => {
            if (!cancelled) setLikedPosts([]);
          })
          .finally(() => {
            if (!cancelled) setIsLoadingLiked(false);
          });
      });
      return () => {
        cancelled = true;
      };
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
    // BUG-55 : empêcher les clics concurrents et ignorer un rollback périmé.
    if (followInFlightRef.current) return;
    followInFlightRef.current = true;
    const seq = ++followSeqRef.current;
    const targetAtCall = targetUsername;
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
      await ApiService.toggleFollow(targetAtCall);
    } catch {
      if (seq === followSeqRef.current && targetAtCall === targetUsername) {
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
    } finally {
      if (seq === followSeqRef.current) {
        followInFlightRef.current = false;
      }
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
    <div className="flex-1 min-h-dvh border-r border-zinc-800 bg-black pb-8 select-none">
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
      <ProfileTopBar
        blockedByMe={blockedByMe}
        handleToggleBlock={handleToggleBlock}
        handleToggleMute={handleToggleMute}
        isLoadingProfile={isLoadingProfile}
        isSelf={isSelf}
        isVerified={isVerified}
        mutedByMe={mutedByMe}
        navigate={navigate}
        onBack={onBack}
        onLogout={async () => {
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
        onOpenShare={() => setIsShareOpen(true)}
        postsCount={posts.length}
        profile={profile}
        setShowModMenu={setShowModMenu}
        showModMenu={showModMenu}
        targetUsername={targetUsername}
      />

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
      <ProfileSubTabs
        activeTab={activeTab}
        isSelf={isSelf}
        onSelectTab={setActiveTab}
      />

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

      {activeTab !== "stats" && activeTab !== "scheduled" && (
        <ProfilePostsStream
          activeTab={activeTab}
          displayedPosts={displayedPosts}
          fetchProfile={fetchProfile}
          isLoadingLiked={isLoadingLiked}
          isLoadingProfile={isLoadingProfile}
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
          profileError={profileError}
        />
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
