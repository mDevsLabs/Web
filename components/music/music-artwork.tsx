"use client";

import { MusicIcon } from "@mdevs/icons";
import { useState } from "react";
import { useReducedMotionOrEconomy } from "@/hooks/use-reduced-motion-or-economy";
import { DEFAULT_MUSIC_COVER_SRC } from "@/lib/music/types";
import { cn } from "@/lib/utils";

/**
 * Pochette musicale avec support des pochettes animées (GIF), image par défaut
 * officielle (`/music.png`) lorsqu'un titre ou une playlist n'a pas de pochette,
 * et repli ultime sur `MusicIcon` si l'image par défaut est indisponible.
 *
 * - Utilise `<img>` natif pointant sur le proxy same-origin
 *   `/api/music/media/[id]?kind=gif|cover` ou `/music.png` (strictement conforme
 *   à la CSP `img-src 'self'`).
 * - Bascule automatiquement sur l'image statique (`src`) lorsque le mode
 *   économie (`html[data-economy="true"]`), `prefers-reduced-motion` ou le
 *   réglage utilisateur coupe les animations.
 */
export function MusicArtwork({
  alt,
  animate = true,
  className,
  fallbackToDefaultCover = true,
  gifSrc,
  iconClassName,
  mosaicCovers,
  priority = false,
  showGifBadge = false,
  src,
  vinylSpin = false,
}: {
  alt: string;
  animate?: boolean;
  className?: string;
  fallbackToDefaultCover?: boolean;
  gifSrc?: string | null;
  iconClassName?: string;
  mosaicCovers?: readonly string[];
  priority?: boolean;
  showGifBadge?: boolean;
  src: string | null | undefined;
  vinylSpin?: boolean;
}) {
  const [failedGifSrc, setFailedGifSrc] = useState<string | null>(null);
  const [failedCoverSrc, setFailedCoverSrc] = useState<string | null>(null);
  const [defaultCoverFailed, setDefaultCoverFailed] = useState(false);
  const reducedMotion = useReducedMotionOrEconomy();

  const gifFailed = Boolean(gifSrc && failedGifSrc === gifSrc);
  const coverFailed = Boolean(src && failedCoverSrc === src);

  const uniqueMosaic = (mosaicCovers ?? []).filter(
    (item, idx, arr) => Boolean(item) && arr.indexOf(item) === idx
  );
  if (!gifSrc && uniqueMosaic.length >= 2) {
    const tiles = [
      uniqueMosaic[0],
      uniqueMosaic[1],
      uniqueMosaic[2] ?? uniqueMosaic[1],
      uniqueMosaic[3] ?? uniqueMosaic[0],
    ];
    return (
      <div
        aria-label={alt}
        className={cn(
          "grid grid-cols-2 grid-rows-2 overflow-hidden rounded-xl border border-border/50 bg-muted",
          className
        )}
      >
        {tiles.map((tileSrc, idx) => (
          <img
            alt=""
            className="size-full object-cover"
            decoding="async"
            key={`${tileSrc}-${idx}`}
            loading={priority ? "eager" : "lazy"}
            onError={(event) => {
              const target = event.currentTarget;
              if (!target.dataset.fallbackApplied) {
                target.dataset.fallbackApplied = "1";
                target.src = DEFAULT_MUSIC_COVER_SRC;
              }
            }}
            src={tileSrc}
          />
        ))}
      </div>
    );
  }

  const canUseGif = Boolean(gifSrc && !gifFailed && animate && !reducedMotion);
  const activeSrc = canUseGif ? gifSrc : coverFailed ? null : src;
  const resolvedPrimary =
    !activeSrc && gifSrc && !gifFailed ? gifSrc : activeSrc;
  const fallbackSrc =
    resolvedPrimary ??
    (fallbackToDefaultCover && !defaultCoverFailed
      ? DEFAULT_MUSIC_COVER_SRC
      : null);

  if (!fallbackSrc) {
    return (
      <div
        aria-label={alt}
        className={cn(
          "flex items-center justify-center rounded-xl border border-border/60 bg-gradient-to-br from-muted/90 via-muted/40 to-background text-muted-foreground",
          className
        )}
      >
        <MusicIcon className={cn("size-5 opacity-70", iconClassName)} />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl",
        vinylSpin && !reducedMotion && "rounded-full ring-2 ring-border/70",
        className
      )}
    >
      <img
        alt={alt}
        className={cn(
          "size-full border border-border/50 bg-muted object-cover",
          vinylSpin && !reducedMotion && "music-vinyl-spin rounded-full"
        )}
        decoding="async"
        fetchPriority={priority ? "high" : "auto"}
        loading={priority ? "eager" : "lazy"}
        onError={() => {
          if (fallbackSrc === gifSrc) {
            setFailedGifSrc(gifSrc ?? null);
          } else if (fallbackSrc === src) {
            setFailedCoverSrc(src ?? null);
          } else if (fallbackSrc === DEFAULT_MUSIC_COVER_SRC) {
            setDefaultCoverFailed(true);
          }
        }}
        src={fallbackSrc}
      />
      {vinylSpin ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-border/80 bg-card/90 shadow-inner"
        />
      ) : null}
      {showGifBadge && gifSrc && !gifFailed ? (
        <span className="pointer-events-none absolute right-1.5 bottom-1.5 rounded bg-background/85 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider text-foreground backdrop-blur-xs">
          GIF
        </span>
      ) : null}
    </div>
  );
}
