import { Loader2Icon as Loader2 } from "@mdevs/icons";
import { PostCard } from "@/components/vibe/feed/PostCard";
import { ScheduledCalendar } from "@/components/vibe/feed/ScheduledCalendar";
import { StoriesArchive } from "@/components/vibe/stories/StoriesArchive";
import type { Post, Profile } from "@/lib/vibe/types/vibe";

export interface CreatorStatsSummary {
  daily: Array<{ day: string; posts: number; views: number }>;
  posts_count: number;
  top_post: Post | null;
  total_likes: number;
  total_replies: number;
  total_reposts: number;
  total_views: number;
}

export interface ProfileViewsSummary {
  series: Array<{ day: string; views: number }>;
  total: number;
}

export interface ProfileCreatorTabsProps {
  activeAvatar: string | null | undefined;
  activeTab:
    | "archive"
    | "likes"
    | "media"
    | "posts"
    | "replies"
    | "scheduled"
    | "stats";
  creatorStats: CreatorStatsSummary | null;
  isLoadingStats: boolean;
  isSelf: boolean;
  onOpenProfile?: (username: string) => void;
  onOpenThread?: (post: Post) => void;
  profile: Profile | null;
  profileViews: ProfileViewsSummary | null;
  targetUsername: string;
}

export function ProfileCreatorTabs({
  activeAvatar,
  activeTab,
  creatorStats,
  isLoadingStats,
  isSelf,
  onOpenProfile,
  onOpenThread,
  profile,
  profileViews,
  targetUsername,
}: ProfileCreatorTabsProps) {
  return (
    <>
      {/* Panneau statistiques créateur (soi-même, 30 jours) */}
      {isSelf && activeTab === "stats" && (
        <div className="p-4">
          {isLoadingStats ? (
            <div className="p-12 text-center text-zinc-400 text-sm flex flex-col items-center gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-zinc-500" />
              <span>Chargement des statistiques…</span>
            </div>
          ) : creatorStats ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[
                  { label: "Vues (30 j)", value: creatorStats.total_views },
                  { label: "Likes (30 j)", value: creatorStats.total_likes },
                  {
                    label: "Reposts (30 j)",
                    value: creatorStats.total_reposts,
                  },
                  {
                    label: "Réponses (30 j)",
                    value: creatorStats.total_replies,
                  },
                  { label: "Posts (30 j)", value: creatorStats.posts_count },
                ].map((c) => (
                  <div
                    className="rounded-2xl bg-zinc-950 border border-zinc-800 p-3"
                    key={c.label}
                  >
                    <p className="text-lg font-bold text-white">{c.value}</p>
                    <p className="text-[11px] text-zinc-500">{c.label}</p>
                  </div>
                ))}
              </div>
              {/* Vues du profil (visiteurs de ta page, 30 jours) */}
              <div className="mt-3 rounded-2xl bg-zinc-950 border border-zinc-800 p-3">
                <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 mb-1">
                  Vues du profil (30 j)
                </p>
                <p className="text-lg font-bold text-white">
                  {profileViews ? profileViews.total : "—"}
                </p>
                {profileViews && profileViews.series.length > 0 && (
                  <div className="flex items-end gap-1 h-12 mt-2">
                    {profileViews.series.map((d, i) => {
                      const maxV = Math.max(
                        1,
                        ...profileViews.series.map((x) => Number(x.views || 0))
                      );
                      return (
                        <div
                          className="flex-1 rounded-t-sm bg-zinc-400/70"
                          key={i}
                          style={{
                            height: `${Math.max(6, (Number(d.views || 0) / maxV) * 100)}%`,
                          }}
                          title={`${d.day} : ${d.views} vues`}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
              {creatorStats.top_post && (
                <div className="mt-3 rounded-2xl bg-zinc-950 border border-zinc-800 p-3">
                  <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 mb-1">
                    Post le plus engagé
                  </p>
                  <PostCard
                    onOpenProfile={onOpenProfile}
                    onOpenThread={onOpenThread}
                    post={creatorStats.top_post}
                  />
                </div>
              )}
              {creatorStats.daily?.length > 0 && (
                <>
                  <p className="mt-4 mb-2 text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                    Vues quotidiennes
                  </p>
                  <div className="flex items-end gap-1.5 h-24 rounded-2xl bg-zinc-950 border border-zinc-800 p-3">
                    {creatorStats.daily.map((d, i) => {
                      const max = Math.max(
                        1,
                        ...creatorStats.daily.map((x) => Number(x.views || 0))
                      );
                      return (
                        <div
                          className="flex-1 flex flex-col items-center justify-end h-full gap-1"
                          key={i}
                        >
                          <div
                            className="w-full rounded-t-md bg-white/80"
                            style={{
                              height: `${Math.max(4, (Number(d.views || 0) / max) * 100)}%`,
                            }}
                            title={`${d.day} : ${d.views} vues`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </>
          ) : (
            <p className="p-12 text-center text-zinc-500 text-xs">
              Statistiques indisponibles.
            </p>
          )}
        </div>
      )}

      {/* Panneau posts programmés (soi-même, calendrier drag & drop) */}
      {isSelf && activeTab === "scheduled" && <ScheduledCalendar />}

      {/* Stories archivées : réservées au propriétaire. Un visiteur ne liste pas
    les souvenirs expirés d'autrui, seulement ce qui est au rail. */}
      {isSelf && activeTab === "archive" && (
        <div className="p-4">
          <StoriesArchive
            avatarUrl={activeAvatar}
            displayName={profile?.displayName || targetUsername}
            username={targetUsername}
          />
        </div>
      )}
    </>
  );
}
