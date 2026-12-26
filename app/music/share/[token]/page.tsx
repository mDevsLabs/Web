import { notFound } from "next/navigation";
import { connection } from "next/server";
import { MusicShareClient } from "@/components/music/music-share-client";
import { getSharedPlaylistByToken } from "@/lib/music/queries";

export default async function MusicSharePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  await connection();
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    notFound();
  }
  const playlist = await getSharedPlaylistByToken(token);
  if (!playlist) {
    notFound();
  }
  return <MusicShareClient playlist={playlist} shareToken={token} />;
}
