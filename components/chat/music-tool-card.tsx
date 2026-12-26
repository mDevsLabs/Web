"use client";

import { ExternalLinkIcon, ListPlusIcon, PlayIcon } from "@mdevs/icons";
import Link from "next/link";
import { MusicArtwork } from "@/components/music/music-artwork";
import { MusicBrandLogo } from "@/components/music/music-brand-logo";
import { Button } from "@/components/ui/button";
import {
  formatMusicDuration,
  MAI_MUSIC_PLAYER_EVENT,
  type MaiMusicPlayerCommandDetail,
  type MusicTrackDTO,
} from "@/lib/music/types";

type MusicToolOutput = {
  action?: string;
  message?: string;
  playlist?: {
    id: string;
    isPublic?: boolean;
    sharePath?: string | null;
    title: string;
    trackCount: number;
  };
  playlists?: Array<{
    id: string;
    isOfficial?: boolean;
    title: string;
    trackCount: number;
  }>;
  tracks?: MusicTrackDTO[];
};

function dispatchPlayerCommand(detail: MaiMusicPlayerCommandDetail) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(MAI_MUSIC_PLAYER_EVENT, { detail }));
}

export function MusicToolCard({
  output,
  state,
}: {
  output: MusicToolOutput | undefined;
  state: string;
}) {
  if (state !== "output-available" || !output) {
    return (
      <div className="surface-muted flex items-center gap-2 text-xs text-muted-foreground">
        <MusicBrandLogo
          className="size-4 animate-pulse rounded-sm"
          iconClassName="size-3"
        />
        Consultation de mAI Music…
      </div>
    );
  }

  const tracks = Array.isArray(output.tracks) ? output.tracks : [];
  const playlists = Array.isArray(output.playlists) ? output.playlists : [];

  return (
    <div className="surface-card space-y-3 p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MusicBrandLogo
            className="size-6 rounded-md"
            iconClassName="size-3.5"
          />
          <span className="font-semibold text-foreground">mAI Music</span>
          {output.message ? (
            <span className="text-muted-foreground">· {output.message}</span>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          {tracks.length > 0 ? (
            <Button
              onClick={() =>
                dispatchPlayerCommand({
                  action: "play_track",
                  queue: tracks,
                  track: tracks[0],
                })
              }
              size="sm"
              type="button"
            >
              <PlayIcon className="mr-1 size-3" />
              Écouter
            </Button>
          ) : null}
          <Button asChild size="sm" variant="outline">
            <Link
              href={
                output.playlist
                  ? `/music/playlists/${output.playlist.id}`
                  : "/music"
              }
            >
              <ExternalLinkIcon className="mr-1 size-3" />
              Ouvrir Music
            </Link>
          </Button>
        </div>
      </div>

      {tracks.length > 0 ? (
        <ul className="divide-y divide-border/40 rounded-xl border border-border/50 bg-background/60">
          {tracks.slice(0, 6).map((track) => (
            <li
              className="flex items-center gap-2.5 px-2.5 py-2"
              key={track.id}
            >
              <MusicArtwork
                alt={track.title}
                className="size-9 shrink-0 rounded-md"
                gifSrc={track.coverGifSrc}
                iconClassName="size-4"
                src={track.coverSrc}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-foreground">
                  {track.title}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {track.artist} · {track.genre} ·{" "}
                  {formatMusicDuration(track.durationSeconds)}
                </p>
              </div>
              <Button
                aria-label={`Écouter ${track.title}`}
                onClick={() =>
                  dispatchPlayerCommand({
                    action: "play_track",
                    queue: tracks,
                    track,
                  })
                }
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <PlayIcon className="size-3.5" />
              </Button>
              <Button
                aria-label={`Ajouter ${track.title} à la file`}
                onClick={() =>
                  dispatchPlayerCommand({
                    action: "enqueue_tracks",
                    tracks: [track],
                  })
                }
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <ListPlusIcon className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      {playlists.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {playlists.map((pl) => (
            <Link
              className="chip text-xs"
              href={`/music/playlists/${pl.id}`}
              key={pl.id}
            >
              {pl.title} ({pl.trackCount})
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
