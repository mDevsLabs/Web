"use client";

import { MusicIcon } from "@mdevs/icons";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Pochette musicale avec support des pochettes animées (GIF) et repli
 * achromatique élégant si l'image est absente ou indisponible.
 *
 * - Utilise `<img>` natif pointant sur le proxy same-origin
 *   `/api/music/media/[id]?kind=gif|cover` (strictement conforme à la CSP
 *   `img-src 'self'`).
 * - Bascule automatiquement sur l'image statique (`src`) lorsque le mode
 *   économie (`html[data-economy="true"]`), `prefers-reduced-motion` ou le
 *   réglage utilisateur coupe les animations.
 */
export function MusicArtwork({
  alt,
  animate = true,
  className,
  gifSrc,
  iconClassName,
  priority = false,
  showGifBadge = false,
  src,
}: {
  alt: string;
  animate?: boolean;
  className?: string;
  gifSrc?: string | null;
  iconClassName?: string;
  priority?: boolean;
  showGifBadge?: boolean;
  src: string | null | undefined;
}) {
  const [failedGifSrc, setFailedGifSrc] = useState<string | null>(null);
  const [failedCoverSrc, setFailedCoverSrc] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  const gifFailed = Boolean(gifSrc && failedGifSrc === gifSrc);
  const coverFailed = Boolean(src && failedCoverSrc === src);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const check = () => {
      const economy =
        document.documentElement.getAttribute("data-economy") === "true";
      setReducedMotion(mq.matches || economy);
    };
    check();
    mq.addEventListener("change", check);
    const observer = new MutationObserver(check);
    observer.observe(document.documentElement, {
      attributeFilter: ["data-economy"],
      attributes: true,
    });
    return () => {
      mq.removeEventListener("change", check);
      observer.disconnect();
    };
  }, []);

  const canUseGif = Boolean(gifSrc && !gifFailed && animate && !reducedMotion);
  const activeSrc = canUseGif ? gifSrc : coverFailed ? null : src;
  const fallbackSrc = !activeSrc && gifSrc && !gifFailed ? gifSrc : activeSrc;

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
    <div className={cn("relative overflow-hidden rounded-xl", className)}>
      <img
        alt={alt}
        className="size-full border border-border/50 bg-muted object-cover"
        decoding="async"
        fetchPriority={priority ? "high" : "auto"}
        loading={priority ? "eager" : "lazy"}
        onError={() => {
          if (fallbackSrc === gifSrc) {
            setFailedGifSrc(gifSrc ?? null);
          } else {
            setFailedCoverSrc(src ?? null);
          }
        }}
        src={fallbackSrc}
      />
      {showGifBadge && gifSrc && !gifFailed ? (
        <span className="pointer-events-none absolute right-1.5 bottom-1.5 rounded bg-background/85 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider text-foreground backdrop-blur-xs">
          GIF
        </span>
      ) : null}
    </div>
  );
}
