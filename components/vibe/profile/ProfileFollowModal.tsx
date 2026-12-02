import {
  Loader2Icon as Loader2,
  UsersIcon as Users,
  XIcon as X,
} from "@mdevs/icons";
import type React from "react";
import { ProfileAvatar } from "@/components/vibe/common/ProfileAvatar";
import { VerifiedBadge } from "@/components/vibe/common/VerifiedBadge";
import type { ProfileListUser } from "@/lib/vibe/types/vibe";

export interface ProfileFollowModalProps {
  followBusyIds: Set<string>;
  followersModal: "followers" | "following" | null;
  followList: ProfileListUser[];
  followListHasMore: boolean;
  followListOffset: number;
  handleToggleFollowInList: (u: ProfileListUser) => void;
  isLoadingFollowList: boolean;
  loadFollowList: (kind: "followers" | "following", offset: number) => void;
  onOpenProfile?: (username: string) => void;
  setFollowersModal: React.Dispatch<
    React.SetStateAction<"followers" | "following" | null>
  >;
  user: { id?: string | number; username?: string } | null;
}

export function ProfileFollowModal({
  followBusyIds,
  followList,
  followListHasMore,
  followListOffset,
  followersModal,
  handleToggleFollowInList,
  isLoadingFollowList,
  loadFollowList,
  onOpenProfile,
  setFollowersModal,
  user,
}: ProfileFollowModalProps) {
  return (
    <>
      {/* Modale abonnés / abonnements (pagination + boutons Suivre) */}
      {followersModal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
          onClick={() => setFollowersModal(null)}
        >
          <div
            className="w-full max-w-sm bg-zinc-950 border border-zinc-800 rounded-3xl p-5 space-y-3 animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Users className="w-4 h-4" />
                {followersModal === "followers" ? "Abonnés" : "Abonnements"}
              </h3>
              <button
                className="text-zinc-500 hover:text-white"
                onClick={() => setFollowersModal(null)}
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-zinc-900 rounded-2xl border border-zinc-800">
              {isLoadingFollowList && followList.length === 0 && (
                <div className="p-6 text-center">
                  <Loader2 className="w-5 h-5 animate-spin text-zinc-500 inline" />
                </div>
              )}
              {!isLoadingFollowList && followList.length === 0 && (
                <p className="p-6 text-center text-xs text-zinc-500">
                  {followersModal === "followers"
                    ? "Aucun abonné pour le moment."
                    : "Aucun abonnement pour le moment."}
                </p>
              )}
              {followList.map((u) => (
                <div
                  className="flex items-center gap-2.5 px-3 py-2"
                  key={String(u.id)}
                >
                  <ProfileAvatar
                    alt={u.username}
                    fallbackName={u.username}
                    onClick={() => {
                      setFollowersModal(null);
                      onOpenProfile?.(u.username);
                    }}
                    size="sm"
                    src={u.avatar_url}
                  />
                  <div className="min-w-0 flex-1">
                    <button
                      className="block max-w-full truncate text-xs font-semibold text-white hover:underline text-left"
                      onClick={() => {
                        setFollowersModal(null);
                        onOpenProfile?.(u.username);
                      }}
                    >
                      {u.display_name || u.username}
                      {u.is_verified && (
                        <VerifiedBadge isVerified={true} size="xs" />
                      )}
                    </button>
                    <p className="text-[10px] text-zinc-500 truncate">
                      @{u.username}
                    </p>
                  </div>
                  {String(u.id) !== String(user?.id) && (
                    <button
                      className={`shrink-0 px-3 py-1 rounded-full text-[10px] font-bold transition-colors disabled:opacity-40 ${
                        u.is_following
                          ? "bg-zinc-900 border border-zinc-700 text-zinc-300"
                          : "bg-white text-black"
                      }`}
                      disabled={followBusyIds.has(String(u.id))}
                      onClick={() => handleToggleFollowInList(u)}
                    >
                      {followBusyIds.has(String(u.id))
                        ? "…"
                        : u.is_following
                          ? "Suivi"
                          : "Suivre"}
                    </button>
                  )}
                </div>
              ))}
              {followListHasMore && (
                <button
                  className="w-full py-2.5 text-center text-[11px] font-semibold text-zinc-400 hover:text-white disabled:opacity-40"
                  disabled={isLoadingFollowList}
                  onClick={() =>
                    followersModal &&
                    loadFollowList(followersModal, followListOffset)
                  }
                >
                  {isLoadingFollowList ? "Chargement…" : "Charger plus"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
