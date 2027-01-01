import { Loader2Icon as Loader2 } from "@mdevs/icons";
import { PostCard } from "@/components/vibe/feed/PostCard";

export function ProfilePostsStream({
  activeTab,
  displayedPosts,
  fetchProfile,
  isLoadingLiked,
  isLoadingProfile,
  onOpenProfile,
  onOpenThread,
  onPostDeleted,
  profileError,
}: {
  activeTab: string;
  displayedPosts: any[];
  fetchProfile: () => void;
  isLoadingLiked: boolean;
  isLoadingProfile: boolean;
  onOpenProfile?: (username: string) => void;
  onOpenThread?: (post: any) => void;
  onPostDeleted: (postId: string | number) => void;
  profileError: string | null;
}) {
  return (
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
              type="button"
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
            onPostDeleted={onPostDeleted}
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
  );
}
