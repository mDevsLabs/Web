"use client";

import { DownloadIcon, MusicIcon, PlayIcon, ShuffleIcon } from "@mdevs/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { MusicArtwork } from "@/components/music/music-artwork";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { MusicTrackRow } from "@/components/music/music-track-row";
import { Button } from "@/components/ui/button";
import {
  formatMusicDuration,
  type MusicPlaylistDetailDTO,
} from "@/lib/music/types";

export function MusicShareClient({
  playlist,
  shareToken,
}: {
  playlist: MusicPlaylistDetailDTO;
  shareToken: string;
}) {
  const router = useRouter();
  const { playQueue } = useMusicPlayer();
  const [importing, setImporting] = useState(false);

  async function handleImportToLibrary() {
    setImporting(true);
    try {
      const res = await fetch(
        `/api/music/share/${encodeURIComponent(shareToken)}`,
        { method: "POST" }
      );
      if (res.status === 401) {
        router.push(
          `/site?connexion=1&redirectUrl=${encodeURIComponent(`/music/share/${shareToken}`)}`
        );
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        playlist?: { id: string; title: string };
      };
      if (!res.ok || !data.playlist) {
        toast.error(data.message ?? "Impossible d'importer cette playlist.");
        return;
      }
      toast.success(`« ${data.playlist.title} » ajoutée à votre bibliothèque.`);
      router.push(`/music/playlists/${data.playlist.id}`);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 pb-28">
      <div className="flex items-center justify-between gap-2">
        <Link
          className="inline-flex items-center gap-2 text-sm font-semibold text-foreground"
          href="/music"
        >
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <MusicIcon className="size-4" />
          </span>
          mAI Music
        </Link>
        <Button asChild size="sm" variant="outline">
          <Link href="/music">Ouvrir l&apos;application</Link>
        </Button>
      </div>

      <section className="surface-card flex flex-col gap-5 sm:flex-row sm:items-center">
        <MusicArtwork
          alt={playlist.title}
          className="size-32 shrink-0 rounded-2xl sm:size-40"
          iconClassName="size-10"
          src={playlist.coverSrc}
        />
        <div className="min-w-0 flex-1 space-y-2.5">
          <span className="inline-flex rounded-full bg-info/15 px-2.5 py-0.5 text-[11px] font-medium text-info">
            Playlist partagée · mAI Music
          </span>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {playlist.title}
          </h1>
          {playlist.description ? (
            <p className="text-sm text-muted-foreground">
              {playlist.description}
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {playlist.trackCount} titre{playlist.trackCount > 1 ? "s" : ""} ·{" "}
            {formatMusicDuration(playlist.totalDurationSeconds)}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              disabled={playlist.tracks.length === 0}
              onClick={() => playQueue(playlist.tracks, 0)}
              size="sm"
              type="button"
            >
              <PlayIcon className="mr-1.5 size-3.5" />
              Écouter
            </Button>
            <Button
              disabled={playlist.tracks.length < 2}
              onClick={() => {
                const shuffled = [...playlist.tracks].sort(
                  () => Math.random() - 0.5
                );
                playQueue(shuffled, 0);
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              <ShuffleIcon className="mr-1.5 size-3.5" />
              Aléatoire
            </Button>
            <Button
              disabled={importing}
              onClick={() => void handleImportToLibrary()}
              size="sm"
              type="button"
              variant="outline"
            >
              <DownloadIcon className="mr-1.5 size-3.5" />
              Importer dans ma bibliothèque
            </Button>
          </div>
        </div>
      </section>

      <section className="surface-card space-y-1 p-4">
        {playlist.tracks.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Aucune piste disponible dans cette playlist partagée.
          </p>
        ) : (
          playlist.tracks.map((track, idx) => (
            <MusicTrackRow
              index={idx}
              key={track.id}
              queueContext={playlist.tracks}
              track={track}
            />
          ))
        )}
      </section>
    </div>
  );
}
