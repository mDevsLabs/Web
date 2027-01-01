import {
  ArrowLeftIcon as ArrowLeft,
  BanIcon as Ban,
  BarChart2Icon as BarChart2,
  CalendarClockIcon as CalendarClock,
  EyeOffIcon as EyeOff,
  LogOutIcon as LogOut,
  MoreHorizontalIcon as MoreHorizontal,
  SettingsIcon,
  Share2Icon as Share2,
} from "@mdevs/icons";
import type React from "react";
import { VerifiedBadge } from "@/components/vibe/common/VerifiedBadge";
import { haptics } from "@/lib/vibe/services/haptics";
import type { Profile } from "@/lib/vibe/types/vibe";

export type ProfileTab =
  "archive" | "likes" | "media" | "posts" | "replies" | "scheduled" | "stats";

/**
 * Barre supérieure fixe de la page profil (retour, nom, réglages, stats, partage, modération).
 */
export function ProfileTopBar({
  blockedByMe,
  handleToggleBlock,
  handleToggleMute,
  isLoadingProfile,
  isSelf,
  isVerified,
  mutedByMe,
  navigate,
  onBack,
  onLogout,
  onOpenShare,
  postsCount,
  profile,
  setShowModMenu,
  showModMenu,
  targetUsername,
}: {
  blockedByMe: boolean;
  handleToggleBlock: () => void;
  handleToggleMute: () => void;
  isLoadingProfile: boolean;
  isSelf: boolean;
  isVerified: boolean;
  mutedByMe: boolean;
  navigate: (to: string) => void;
  onBack?: () => void;
  onLogout: () => void;
  onOpenShare: () => void;
  postsCount: number;
  profile: Profile | null;
  setShowModMenu: (open: boolean) => void;
  showModMenu: boolean;
  targetUsername: string;
}) {
  return (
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
            {postsCount} {postsCount <= 1 ? "publication" : "publications"}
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
          onClick={onOpenShare}
          title="Partager le profil (Carte, QR Code, Lien)"
        >
          <Share2 className="w-4 h-4" />
        </button>

        {isSelf && (
          <button
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-red-900/50 bg-red-950/20 text-red-400 text-xs font-medium hover:bg-red-950/40 transition-colors"
            onClick={onLogout}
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
  );
}

/**
 * Barre d'onglets secondaires du profil (Vibes, Réponses, Médias, J'aime, et onglets privés créateur).
 */
export function ProfileSubTabs({
  activeTab,
  isSelf,
  onSelectTab,
}: {
  activeTab: ProfileTab;
  isSelf: boolean;
  onSelectTab: React.Dispatch<React.SetStateAction<ProfileTab>>;
}) {
  return (
    <div className="flex border-b border-zinc-800 bg-zinc-950 overflow-x-auto">
      {(["posts", "replies", "media", "likes"] as const).map((tab) => (
        <button
          className="flex-1 min-w-20 py-3 text-center text-xs font-semibold uppercase tracking-wider relative transition-colors hover:bg-zinc-900"
          key={tab}
          onClick={() => {
            haptics.light();
            onSelectTab(tab);
          }}
        >
          <span className={activeTab === tab ? "text-white" : "text-zinc-500"}>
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
              onSelectTab("stats");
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
              onSelectTab("scheduled");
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
              onSelectTab("archive");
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
  );
}
