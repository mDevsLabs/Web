/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — VERIFIED BADGE (src/components/common/VerifiedBadge.tsx)
 * Animated Blue Star Badge with Shooting Star Shimmer & Glow Effects
 * Automatically activates for accounts with is_verified = true OR tier in [Plus, Pro, Max]
 * ============================================================================
 */

import { BadgeCheckIcon as BadgeCheck } from "@mdevs/icons";
import type React from "react";

interface VerifiedBadgeProps {
  className?: string;
  isVerified?: boolean;
  showTooltip?: boolean;
  size?: "xs" | "sm" | "md" | "lg";
  tier?: string;
}

export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  isVerified,
  tier,
  size = "sm",
  className = "",
  showTooltip = true,
}) => {
  // Actif si is_verified est vrai OU si le tier est Plus, Pro ou Max
  const cleanTier = (tier || "").toLowerCase().trim();
  const hasPremiumTier = ["plus", "pro", "max"].includes(cleanTier);
  const shouldDisplay = Boolean(isVerified || hasPremiumTier);

  if (!shouldDisplay) return null;

  // Dimensions
  const sizeClasses = {
    lg: "w-5 h-5",
    md: "w-4 h-4",
    sm: "w-3.5 h-3.5",
    xs: "w-3 h-3",
  }[size];

  const tooltipText = hasPremiumTier
    ? `Compte Vérifié (${tier?.toUpperCase() || "PRO"})`
    : "Compte Officiel Vérifié";

  return (
    <span
      className={`inline-flex items-center justify-center relative group shrink-0 select-none ${className}`}
      title={showTooltip ? tooltipText : undefined}
    >
      {/* Outer subtle celestial glow */}
      <span className="absolute inset-0 rounded-full bg-cyan-400/25 blur-[2px] animate-pulse" />

      {/* Icône vérifiée officielle (@mdevs/icons) */}
      <BadgeCheck
        aria-hidden="true"
        className={`${sizeClasses} relative z-10 text-sky-500 drop-shadow-[0_0_6px_rgba(29,155,240,0.8)] transition-transform duration-300 group-hover:scale-110`}
      />
    </span>
  );
};
