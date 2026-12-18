"use client";

import { motion } from "framer-motion";
import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * Avatar fixe de May — étoile arc-en-ciel souriante.
 *
 * Seule touche colorée permanente dans l'interface noir et blanc de mAI 1.0.0.
 * L'utilisateur ne peut modifier ni le nom ni l'avatar. Les variantes utilisent
 * les assets pré-redimensionnés dérivés de `public/may.png`.
 *
 * États animés (respectent automatiquement `MotionConfig` d'EconomyProvider
 * ainsi que `prefers-reduced-motion`) :
 * - `idle` : rendu fixe épuré (léger rebond au survol si `interactive`) ;
 * - `breathing` : flottement doux pour l'accueil, l'onboarding et les cartes ;
 * - `thinking` / `streaming` : halo respirant discret et pulsation vivante ;
 * - `working` : anneau orbital fin indiquant une tâche ou l'ordinateur actif.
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
  priority = false,
  state = "idle",
  variant = "message",
}: {
  alt?: string;
  className?: string;
  interactive?: boolean;
  priority?: boolean;
  state?: MayAvatarState;
  variant?: MayAvatarVariant;
}) {
  const spec = VARIANT_SPEC[variant];
  const showHalo =
    state === "thinking" || state === "streaming" || state === "breathing";
  const showOrbit = state === "working";
  const isPulseActive = state === "thinking" || state === "streaming";

  return (
    <motion.span
      animate={
        isPulseActive
          ? {
              rotate: [0, -3, 3, 0],
              scale: [1, 1.06, 1],
            }
          : undefined
      }
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center rounded-full",
        spec.className,
        state === "breathing" && "may-float",
        className
      )}
      transition={
        isPulseActive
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
    </motion.span>
  );
}
