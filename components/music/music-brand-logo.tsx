"use client";

import { MusicIcon } from "@mdevs/icons";
import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Logo officiel mAI Music (`public/music.png`) avec repli propre sur
 * `MusicIcon` tant que le fichier n'est pas encore présent ou en cas d'erreur.
 */
export function MusicBrandLogo({
  className,
  iconClassName,
}: {
  className?: string;
  iconClassName?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground",
          className
        )}
      >
        <MusicIcon className={cn("size-4", iconClassName)} />
      </span>
    );
  }

  return (
    <img
      alt="mAI Music"
      className={cn("size-7 shrink-0 rounded-lg object-contain", className)}
      decoding="async"
      onError={() => setFailed(true)}
      src="/music.png"
    />
  );
}
