"use client";

import { motion, useReducedMotion } from "framer-motion";
import Image from "next/image";
import { useState } from "react";
import { useEconomy } from "@/lib/resources/economy";
import { cn } from "@/lib/utils";

/**
 * Avatar fixe de May — étoile arc-en-ciel souriante.
 *
 * Seule touche colorée permanente dans l'interface noir et blanc de mAI 1.0.0.
 * Les variantes légères utilisent les WebP pré-redimensionnés (`public/may/avatar-*.webp`).
 * Lorsqu'une expression (`mood`) est demandée et que l'animation est autorisée
 * (hors mode économie, hors `prefers-reduced-motion` et hors minuscules pastilles),
 * le GIF animé correspondant (`public/may/may-<mood>.gif`) est affiché avec
 * repli automatique vers le WebP statique en cas d'erreur.
 */

export type MayAvatarVariant =
  | "tab"
  | "reaction"
  | "message"
  | "header"
  | "notification"
  | "onboarding"
  | "hero";

export type MayAvatarState =
  "idle" | "breathing" | "thinking" | "streaming" | "working";

export type MayMood = "contente" | "coucou" | "idee" | "pc" | "recherche";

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
  interactive = false,
  mood,
  priority = false,
  state = "idle",
  variant = "message",
}: {
  alt?: string;
  className?: string;
  interactive?: boolean;
  mood?: MayMood;
  priority?: boolean;
  state?: MayAvatarState;
  variant?: MayAvatarVariant;
}) {
  const spec = VARIANT_SPEC[variant];
  const { isEconomy } = useEconomy();
  const prefersReducedMotion = useReducedMotion();
  const [failedMood, setFailedMood] = useState<MayMood | null>(null);
  const gifFailed = Boolean(mood && failedMood === mood);

  const allowAnimatedMood =
    Boolean(mood) &&
    !gifFailed &&
    !isEconomy &&
    !prefersReducedMotion &&
    variant !== "reaction" &&
    variant !== "tab";

  const src = allowAnimatedMood ? `/may/may-${mood}.gif` : spec.src;
  const showHalo =
    state === "thinking" || state === "streaming" || state === "breathing";
  const showOrbit = state === "working";
  const isPulseActive = state === "thinking" || state === "streaming";

  return (
    <motion.span
      animate={
        isPulseActive && !allowAnimatedMood
          ? {
              rotate: [0, -3, 3, 0],
              scale: [1, 1.06, 1],
            }
          : undefined
      }
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center rounded-full",
        spec.className,
        state === "breathing" && !allowAnimatedMood && "may-float",
        className
      )}
      transition={
        isPulseActive && !allowAnimatedMood
          ? {
              duration: state === "thinking" ? 1.8 : 2.4,
              ease: "easeInOut",
              repeat: Number.POSITIVE_INFINITY,
            }
          : { damping: 20, stiffness: 360, type: "spring" }
      }
      whileHover={interactive ? { rotate: 6, scale: 1.08 } : undefined}
      whileTap={interactive ? { scale: 0.94 } : undefined}
    >
      {showHalo ? (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute -inset-1 rounded-full border border-foreground/15 bg-foreground/[0.04] may-halo",
            state === "thinking" && "border-info/30 bg-info/10",
            state === "streaming" && "border-foreground/25 bg-foreground/[0.07]"
          )}
        />
      ) : null}

      {showOrbit ? (
        <span
          aria-hidden
          className="pointer-events-none absolute -inset-1 rounded-full border-2 border-transparent border-t-info/80 border-r-info/30 animate-spin"
        />
      ) : null}

      <span className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full">
        {allowAnimatedMood ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            alt={alt}
            className="h-full w-full object-contain"
            decoding="async"
            height={spec.px}
            onError={() => setFailedMood(mood ?? null)}
            src={src}
            width={spec.px}
          />
        ) : (
          <Image
            alt={alt}
            className="h-full w-full object-contain"
            height={spec.px}
            priority={priority}
            src={src}
            unoptimized={spec.px <= 64}
            width={spec.px}
          />
        )}
      </span>
    </motion.span>
  );
}
