import { MusicPlaylistDetailClient } from "@/components/music/music-playlist-detail-client";

export default async function MusicPlaylistDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <MusicPlaylistDetailClient playlistId={id} />;
}
