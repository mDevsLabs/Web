import {
  BanIcon as Ban,
  BellIcon as Bell,
  BellRingIcon as BellRing,
  CalendarIcon as Calendar,
  CameraIcon as Camera,
  Edit3Icon as Edit3,
  EyeOffIcon as EyeOff,
  Link2Icon as Link2,
  Loader2Icon as Loader2,
  MapPinIcon as MapPin,
  Share2Icon as Share2,
  UsersIcon as Users,
} from "@mdevs/icons";
import type React from "react";
import { ProfileAvatar } from "@/components/vibe/common/ProfileAvatar";
import { RichContent } from "@/components/vibe/common/RichContent";
import { VerifiedBadge } from "@/components/vibe/common/VerifiedBadge";
import { ProfileStoryRing } from "@/components/vibe/stories/ProfileStoryRing";
import { sanitizeVibeMediaUrl } from "@/lib/vibe/media-url";
import type { Profile } from "@/lib/vibe/types/vibe";

export interface ProfileHeroSectionProps {
  activeAvatar: string | null | undefined;
  avatarInputRef: React.RefObject<HTMLInputElement | null>;
  bannerInputRef: React.RefObject<HTMLInputElement | null>;
  blockedByMe: boolean;
  blockedMe: boolean;
  handleCircleToggle: () => void;
  handleFollowToggle: () => void;
  handlePostNotifToggle: () => void;
  handleToggleBlock: () => void;
  hideVerifiedBadge: boolean;
  isFollowing: boolean;
  isInCircle: boolean;
  isLoadingProfile: boolean;
  isPostNotifOn: boolean;
  isSelf: boolean;
  isUploadingAvatar: boolean;
  isUploadingBanner: boolean;
  isVerified: boolean;
  mutedByMe: boolean;
  onOpenProfile?: (username: string) => void;
  openFollowModal: (kind: "followers" | "following") => void;
  profile: Profile | null;
  setIsEditOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsShareOpen: React.Dispatch<React.SetStateAction<boolean>>;
  targetUsername: string;
  user: {
    avatar_url?: string | null;
    created_at?: string;
    id?: string | number;
    is_verified?: boolean;
    tier?: string;
    username?: string;
  } | null;
}

export function ProfileHeroSection(props: ProfileHeroSectionProps) {
  const {
    activeAvatar,
    avatarInputRef,
    bannerInputRef,
    blockedByMe,
    blockedMe,
    handleCircleToggle,
    handleFollowToggle,
    handlePostNotifToggle,
    handleToggleBlock,
    hideVerifiedBadge,
    isFollowing,
    isInCircle,
    isLoadingProfile,
    isPostNotifOn,
    isSelf,
    isUploadingAvatar,
    isUploadingBanner,
    isVerified,
    mutedByMe,
    onOpenProfile,
    openFollowModal,
    profile,
    setIsEditOpen,
    setIsShareOpen,
    targetUsername,
    user,
  } = props;
  const safeBannerUrl = sanitizeVibeMediaUrl(profile?.bannerUrl);
  return (
    <>
      {/* Banner */}
      <div className="h-44 sm:h-52 w-full bg-zinc-900 relative overflow-hidden border-b border-zinc-800 group">
        {isLoadingProfile ? (
          <div className="w-full h-full bg-zinc-950 animate-pulse flex items-center justify-center text-zinc-600 text-xs font-mono">
            Chargement...
          </div>
        ) : safeBannerUrl ? (
          <img
            alt="Banner"
            className="w-full h-full object-cover"
            src={safeBannerUrl}
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-r from-zinc-950 via-zinc-900 to-black" />
        )}

        {isSelf && (
          <button
            className="absolute top-3 right-3 py-1.5 px-3 rounded-full bg-black/70 backdrop-blur-md border border-zinc-700 text-white text-xs font-medium opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1.5 hover:bg-black"
            disabled={isUploadingBanner}
            onClick={() => bannerInputRef.current?.click()}
          >
            {isUploadingBanner ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Camera className="w-3.5 h-3.5" />
            )}
            <span>Changer la bannière</span>
          </button>
        )}
      </div>

      {/* Profile Details Container */}
      <div className="px-4 pb-4 space-y-4 relative">
        {/* Avatar & Action Button */}
        <div className="flex items-end justify-between -mt-16 sm:-mt-20">
          <div className="relative group">
            {/* Anneau de story en superposition : il ne s'affiche que si le
          compte a une story live, et n'altère pas l'overlay « Changer ». */}
            <ProfileStoryRing username={targetUsername} />
            <ProfileAvatar
              alt="Avatar"
              className="border-4 border-black bg-zinc-900 shadow-2xl"
              fallbackName={targetUsername}
              isLoading={isLoadingProfile}
              size="2xl"
              src={activeAvatar}
            />
            {isSelf && (
              <button
                className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center text-white transition-opacity text-xs z-20"
                disabled={isUploadingAvatar}
                onClick={() => avatarInputRef.current?.click()}
                title="Télécharger une photo de profil"
              >
                {isUploadingAvatar ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : (
                  <>
                    <Camera className="w-6 h-6 mb-1" />
                    <span className="text-[10px] font-semibold">Changer</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              className="py-2 px-4 rounded-full border border-zinc-300 vibe-dark:border-zinc-700 bg-white vibe-dark:bg-zinc-900/80 hover:bg-zinc-100 vibe-dark:hover:bg-zinc-800 text-black vibe-dark:text-white font-semibold text-xs transition-all flex items-center gap-1.5 shadow-sm hover:border-zinc-400 vibe-dark:hover:border-zinc-500"
              onClick={() => setIsShareOpen(true)}
              title="Partager le compte Vibe (Carte HD, QR Code, Lien)"
            >
              <Share2 className="w-3.5 h-3.5 text-black vibe-dark:text-white" />
              <span className="text-black vibe-dark:text-white">Partager</span>
            </button>

            {isSelf ? (
              <button
                className="py-2 px-5 rounded-full border border-zinc-300 vibe-dark:border-zinc-700 bg-white vibe-dark:bg-zinc-900 hover:bg-zinc-100 vibe-dark:hover:bg-zinc-800 text-black vibe-dark:text-white font-semibold text-xs transition-colors flex items-center gap-1.5"
                onClick={() => setIsEditOpen(true)}
              >
                <Edit3 className="w-3.5 h-3.5 text-black vibe-dark:text-white" />
                <span className="text-black vibe-dark:text-white">
                  Modifier le profil
                </span>
              </button>
            ) : blockedByMe ? (
              <button
                className="py-2 px-6 rounded-full font-bold text-xs transition-all border border-red-900/60 bg-red-950/20 text-red-400 hover:bg-red-950/40"
                onClick={handleToggleBlock}
              >
                Débloquer
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  className={`py-2 px-6 rounded-full font-bold text-xs transition-all ${
                    isFollowing
                      ? "border border-zinc-700 bg-transparent text-white hover:bg-zinc-900"
                      : "bg-white text-black hover:brightness-90"
                  }`}
                  onClick={handleFollowToggle}
                  style={
                    isFollowing
                      ? undefined
                      : { backgroundColor: "var(--vibe-accent, #ffffff)" }
                  }
                >
                  {isFollowing ? "Abonné" : "Suivre"}
                </button>
                <button
                  className={`p-2.5 rounded-full font-semibold text-xs transition-all border ${
                    isPostNotifOn
                      ? "border-zinc-400/50 bg-zinc-500/10 text-zinc-200 hover:bg-zinc-500/20"
                      : "border-zinc-700 bg-transparent text-zinc-400 hover:text-white hover:bg-zinc-900"
                  }`}
                  onClick={handlePostNotifToggle}
                  title={
                    isPostNotifOn
                      ? `Ne plus être notifié des posts de @${targetUsername}`
                      : `Me notifier des nouvelles Vibe de @${targetUsername}`
                  }
                >
                  {isPostNotifOn ? (
                    <BellRing className="w-3.5 h-3.5" />
                  ) : (
                    <Bell className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  className={`py-2 px-4 rounded-full font-semibold text-xs transition-all border flex items-center gap-1.5 ${
                    isInCircle
                      ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                      : "border-zinc-700 bg-transparent text-zinc-400 hover:text-white hover:bg-zinc-900"
                  }`}
                  onClick={handleCircleToggle}
                  title={
                    isInCircle
                      ? `Retirer @${targetUsername} de votre Cercle Privé`
                      : `Autoriser @${targetUsername} à voir vos publications « Cercle Privé »`
                  }
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>
                    {isInCircle ? "Dans le cercle" : "Ajouter au cercle"}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* User Info */}
        <div className="space-y-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-extrabold text-white tracking-tight">
                {profile?.displayName || targetUsername}
              </h2>
              <VerifiedBadge
                isVerified={isVerified}
                size="md"
                tier={
                  hideVerifiedBadge
                    ? undefined
                    : isSelf
                      ? user?.tier
                      : profile?.tier
                }
              />
            </div>
            <span className="text-xs text-zinc-500 font-mono">
              @{targetUsername}
            </span>
          </div>

          <div className="text-sm text-zinc-200 leading-relaxed">
            <RichContent
              content={profile?.bio || "Membre actif de la communauté Vibe."}
              onOpenProfile={onOpenProfile}
            />
          </div>

          {/* Interests Tags */}
          {profile?.interests && profile.interests.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {profile.interests.map((tag, index) => (
                <span
                  className="px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 text-[11px] font-medium"
                  key={`${tag}-${index}`}
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* Site web & localisation */}
          {(profile?.website || profile?.location) && (
            <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-500 font-mono">
              {profile?.website && (
                <a
                  className="flex items-center gap-1 hover:text-zinc-300 transition-colors max-w-full"
                  href={profile.website}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {profile.website.replace(/^https?:\/\//i, "")}
                  </span>
                </a>
              )}
              {profile?.location && (
                <div className="flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{profile.location}</span>
                </div>
              )}
            </div>
          )}

          {/* Meta data */}
          <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-500 pt-2 font-mono">
            {(Boolean((profile as any)?.created_at) ||
              (isSelf && user?.created_at)) && (
              <div className="flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" />
                <span>
                  Inscrit sur Vibe en{" "}
                  {new Date(
                    (profile as any)?.created_at || user?.created_at
                  ).toLocaleDateString("fr-FR", {
                    month: "long",
                    year: "numeric",
                  })}
                </span>
              </div>
            )}
            {isVerified && (
              <div className="flex items-center gap-1">
                <VerifiedBadge
                  isVerified={true}
                  size="xs"
                  tier={isSelf ? user?.tier : (profile as any)?.tier}
                />
                <span className="text-zinc-400">Compte Vérifié</span>
              </div>
            )}
          </div>

          {/* Followers / Following Counters (listes cliquables) */}
          <div className="flex items-center gap-4 text-xs pt-1">
            <button
              className="text-zinc-400 hover:text-white transition-colors"
              onClick={() => openFollowModal("following")}
              title="Voir les abonnements"
              type="button"
            >
              <strong className="text-white font-bold">
                {profile?.followingCount || 0}
              </strong>{" "}
              abonnements
            </button>
            <button
              className="text-zinc-400 hover:text-white transition-colors"
              onClick={() => openFollowModal("followers")}
              title="Voir les abonnés"
              type="button"
            >
              <strong className="text-white font-bold">
                {profile?.followersCount || 0}
              </strong>{" "}
              abonnés
            </button>
          </div>
        </div>
      </div>

      {/* Bannières d'état de modération */}
      {!isSelf && blockedByMe && (
        <div className="mx-4 mb-2 p-3 rounded-2xl bg-red-950/30 border border-red-900/50 text-xs text-red-300 flex items-center gap-2">
          <Ban className="w-4 h-4 shrink-0" />
          <span>
            Vous avez bloqué @{targetUsername}. Ses publications et interactions
            n'apparaissent plus, et il ne peut plus vous contacter.
          </span>
        </div>
      )}
      {!isSelf && mutedByMe && !blockedByMe && (
        <div className="mx-4 mb-2 p-3 rounded-2xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-400 flex items-center gap-2">
          <EyeOff className="w-4 h-4 shrink-0" />
          <span>
            Vous avez masqué @{targetUsername} : ses publications n'apparaissent
            plus dans votre fil (il ne peut pas le savoir).
          </span>
        </div>
      )}
      {!isSelf && blockedMe && !blockedByMe && (
        <div className="mx-4 mb-2 p-3 rounded-2xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-400">
          @{targetUsername} vous a bloqué. Vous ne pouvez pas interagir avec ce
          compte.
        </div>
      )}
    </>
  );
}
