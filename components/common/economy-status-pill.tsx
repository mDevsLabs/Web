"use client";

import { GaugeIcon } from "@mdevs/icons";
import Link from "next/link";
import { useEconomy } from "@/lib/resources/economy";
import { cn } from "@/lib/utils";

interface EconomyStatusPillProps {
  className?: string;
  compact?: boolean;
  onNavigate?: () => void;
}

/**
 * Pastille d'état en lecture seule signalant que le mode économie ou la veille
 * automatique est actif, avec lien direct vers la section dédiée des préférences.
 */
export function EconomyStatusPill({
  className,
  compact = false,
  onNavigate,
}: EconomyStatusPillProps) {
  const { isBatterySaver, isEconomy, isEconomyRequested, isVeille } =
    useEconomy();

  if (!isEconomy && !isVeille) {
    return null;
  }

  // Distinguer l'économie manuelle (« Mode économie ») de la sauvegarde
  // automatique sur batterie faible pour éviter de laisser croire que
  // l'interrupteur manuel reste bloqué après désactivation.
  const label = isVeille
    ? "Mode veille"
    : !isEconomyRequested && isBatterySaver
      ? "Batterie faible"
      : "Mode économie";
  const detail = isVeille
    ? "Mode veille actif — animations et actualisations réduites pendant la tâche lourde"
    : isBatterySaver && !isEconomyRequested
      ? "Mode économie automatique (batterie faible) — animations et actualisations réduites"
      : isBatterySaver
        ? "Mode économie actif (batterie faible) — animations et actualisations réduites"
        : "Mode économie actif — animations et actualisations réduites";

  return (
    <Link
      aria-label={`${detail}. Ouvrir les préférences d'économie`}
      className={cn(
        "relative inline-flex shrink-0 items-center gap-1.5 rounded-full border border-warning/35 bg-warning/10 px-2.5 py-1 text-[11px] font-medium text-warning transition-colors hover:bg-warning/15 focus-visible:outline-2 focus-visible:outline-ring after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-['']",
        className
      )}
      href="/settings?tab=preferences#prefs-economy"
      onClick={onNavigate}
      title={detail}
    >
      <GaugeIcon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className={compact ? "hidden sm:inline" : "inline"}>{label}</span>
      {compact ? null : (
        <span className="hidden lg:inline text-warning/90">
          — animations et actualisations réduites
        </span>
      )}
    </Link>
  );
}
