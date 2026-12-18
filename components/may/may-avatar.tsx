"use client";

import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * Avatar fixe de May — étoile arc-en-ciel souriante.
 *
 * Seule touche colorée permanente dans l'interface noir et blanc de mAI 1.0.0.
 * L'utilisateur ne peut modifier ni le nom ni l'avatar. Les variantes utilisent
 * les assets pré-redimensionnés dérivés de `public/may.png`.
 */

export type MayAvatarVariant =
  | "tab"
  | "reaction"
  | "message"
  | "header"
  | "notification"
  | "onboarding"
  | "hero";

const VARIANT_SPEC: Record<
  MayAvatarVariant,
  { className: string; px: number; src: string }
> = {
  header: {
    className: "size-8",
    px: 64,
    src: "/may/avatar-64.webp",
  },
  hero: {
    className: "size-28 sm:size-36",
    px: 512,
    src: "/may/avatar-512.webp",
  },
  message: {
    className: "size-7",
    px: 64,
    src: "/may/avatar-64.webp",
  },
  notification: {
    className: "size-9",
    px: 192,
    src: "/may/avatar-192.webp",
  },
  onboarding: {
    className: "size-20",
    px: 192,
    src: "/may/avatar-192.webp",
  },
  reaction: {
    className: "size-3.5",
    px: 32,
    src: "/may/avatar-32.webp",
  },
  tab: {
    className: "size-4",
    px: 32,
    src: "/may/avatar-32.webp",
  },
};

export function MayAvatar({
  alt = "May",
  className,
  priority = false,
  variant = "message",
}: {
  alt?: string;
  className?: string;
  priority?: boolean;
  variant?: MayAvatarVariant;
}) {
  const spec = VARIANT_SPEC[variant];
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full",
        spec.className,
        className
      )}
    >
      <Image
        alt={alt}
        className="h-full w-full object-contain"
        height={spec.px}
        priority={priority}
        src={spec.src}
        unoptimized={spec.px <= 64}
        width={spec.px}
      />
    </span>
  );
}
