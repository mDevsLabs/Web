"use client";

import { useState } from "react";
import { sourcesQuizzy } from "@/lib/quizzly/quizzy-media";
import { useEffetsQuizzly } from "@/lib/quizzly/use-effets-quizzly";
import { cn } from "@/lib/utils";

/**
 * Quizzy change de dessin selon la pose. Le GIF n'est chargé que si
 * quelqu'un le regarde : mode économie, onglet caché ou mouvement réduit
 * affichent le repos, sans décodeur d'animation.
 *
 * Le GIF est un voisin de la carte, jamais posé par-dessus.
 */

const POSES = [
  "bad",
  "cheer",
  "freeze",
  "good",
  "hearts",
  "idle",
  "meh",
  "perfect",
  "streak",
  "think",
  "zero",
] as const;

export type QuizzyPose = (typeof POSES)[number];

const LEGENDES: Record<QuizzyPose, string> = {
  bad: "May, mauvaise réponse",
  cheer: "May, quiz validé",
  freeze: "May, gel de série",
  good: "May, bonne réponse",
  hearts: "May, plus de cœurs",
  idle: "May",
  meh: "May, résultat moyen",
  perfect: "May, sans-faute",
  streak: "May, série",
  think: "May réfléchit",
  zero: "May, aucune bonne réponse",
};

/** Pose du score : le gel, le sans-faute et le zéro priment sur la série. */
export function poseDuScore(bilan: {
  correctCount: number;
  passed: boolean;
  streakExtended?: boolean;
  streakFreezeUsed?: boolean;
  totalCount: number;
}): QuizzyPose {
  if (bilan.streakFreezeUsed) {
    return "freeze";
  }
  if (bilan.totalCount > 0 && bilan.correctCount === bilan.totalCount) {
    return "perfect";
  }
  if (bilan.totalCount > 0 && bilan.correctCount === 0) {
    return "zero";
  }
  if (bilan.streakExtended) {
    return "streak";
  }
  if (bilan.passed) {
    return "cheer";
  }
  if (bilan.totalCount > 0 && bilan.correctCount / bilan.totalCount >= 0.5) {
    return "meh";
  }
  return "bad";
}

export function Quizzy({
  className,
  pose,
  taille = "compact",
}: {
  className?: string;
  pose: QuizzyPose;
  taille?: "compact" | "score";
}) {
  const anime = useEffetsQuizzly();
  const [signature, setSignature] = useState(`${pose}:${anime}`);
  const [secours, setSecours] = useState(0);
  const suivante = `${pose}:${anime}`;

  if (signature !== suivante) {
    setSignature(suivante);
    setSecours(0);
  }

  const sources = sourcesQuizzy(pose, anime);

  const compact = taille === "compact";
  return (
    <img
      alt={LEGENDES[pose]}
      className={cn(
        "pointer-events-none shrink-0 object-contain select-none",
        anime && "motion-safe:quizzy-pop",
        compact ? "h-24 w-24 sm:h-32 sm:w-32" : "h-32 w-32 sm:h-40 sm:w-40",
        className
      )}
      decoding="async"
      fetchPriority={compact ? "low" : "auto"}
      height={compact ? 128 : 160}
      key={anime ? `${pose}-${secours}` : "fixe"}
      onError={() =>
        setSecours((indice) => Math.min(indice + 1, sources.length - 1))
      }
      src={sources[Math.min(secours, sources.length - 1)]}
      width={compact ? 128 : 160}
    />
  );
}
