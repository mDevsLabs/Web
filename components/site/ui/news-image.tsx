"use client";

import { useState } from "react";

const FALLBACK_LOGO = "/site/logo.png";

/**
 * Image d'article avec repli visuel propre (fond neutre + logo mAI) en cas
 * d'URL distante cassée ou inaccessible.
 */
export function NewsImage({
  alt,
  className = "",
  fill = false,
  priority = false,
  src,
}: {
  alt: string;
  className?: string;
  fill?: boolean;
  priority?: boolean;
  src: string;
}) {
  const [failed, setFailed] = useState(false);
  const layout = fill ? "absolute inset-0 h-full w-full" : "";

  if (failed || !src) {
    return (
      <div
        aria-label={alt}
        className={`${layout} flex items-center justify-center bg-zinc-100 p-6 dark:bg-zinc-900`}
        role="img"
      >
        <img
          alt=""
          aria-hidden="true"
          className="max-h-12 w-auto object-contain opacity-80"
          src={FALLBACK_LOGO}
        />
      </div>
    );
  }

  return (
    <img
      alt={alt}
      className={`${layout} ${className}`}
      decoding="async"
      loading={priority ? "eager" : "lazy"}
      onError={() => setFailed(true)}
      src={src}
    />
  );
}
