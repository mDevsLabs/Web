"use client";

import { animate as animer } from "framer-motion";
import { type ReactNode, useEffect, useState } from "react";
import { Quizzy, type QuizzyPose } from "@/components/quizzly/quizzy";
import type { PublicQuiz } from "@/lib/quizzly/schema";
import { useEffetsQuizzly } from "@/lib/quizzly/use-effets-quizzly";

export type PlayMode = "standard" | "training" | "timed";

export type Correction = {
  correct: boolean;
  expectedIndexes: number[];
  expectedText?: string;
  explanation: string;
  gameOver?: boolean;
  givenIndexes: number[];
  hearts?: number;
  questionId: string;
};

export type SavedAnswerEntry = {
  matchingPairs?: Record<string, string>;
  questionId: string;
  selectedIndexes: number[];
  textAnswer?: string;
};

export type LoadedQuizResponse = PublicQuiz & {
  attemptId?: string;
  message?: string;
  mode?: PlayMode;
  resumeIndex?: number;
  revealedAnswers?: Record<
    string,
    {
      correct: boolean;
      expectedIndexes: number[];
      expectedText?: string;
      explanation: string;
      givenIndexes: number[];
      givenValue?: {
        matchingPairs?: Record<string, string>;
        textAnswer?: string;
      };
    }
  >;
  savedAnswers?: SavedAnswerEntry[];
  startedAt?: string;
};

export type Bilan = {
  correctCount: number;
  newAchievements?: {
    description: string;
    id: string;
    titre: string;
    unlockedAt: string;
  }[];
  gemsAwarded: number;
  hearts: number;
  nextQuizId: string | null;
  passed: boolean;
  results: Correction[];
  streakCount: number;
  streakExtended?: boolean;
  streakFreezeUsed?: boolean;
  totalCount: number;
  xpAwarded: number;
};

export const LETTRES = ["A", "B", "C", "D"] as const;

export async function poster<T>(url: string, body: unknown): Promise<T> {
  const reponse = await fetch(url, {
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  const corps = (await reponse.json().catch(() => null)) as
    | (T & { message?: string })
    | null;
  if (!reponse.ok) {
    throw new Error(corps?.message || "La correction a échoué.");
  }
  if (!corps) {
    throw new Error("Réponse vide.");
  }
  return corps;
}

export function Rangee({
  children,
  pose,
  taille = "compact",
}: {
  children: ReactNode;
  pose: QuizzyPose;
  taille?: "compact" | "score";
}) {
  return (
    <div className="flex items-end gap-4">
      <div className="min-w-0 flex-1">{children}</div>
      <div className="shrink-0 drop-shadow-md">
        <Quizzy pose={pose} taille={taille} />
      </div>
    </div>
  );
}

/** Score qui défile de 0 à sa valeur (coupé en économie / mouvement réduit). */
export function CompteurAnime({ valeur }: { valeur: number }) {
  const effetsActifs = useEffetsQuizzly();
  const [affiche, setAffiche] = useState(0);

  useEffect(() => {
    if (!effetsActifs) {
      setAffiche(valeur);
      return;
    }
    const controle = animer(0, valeur, {
      duration: 0.9,
      ease: "easeOut",
      onUpdate: (courant) => setAffiche(Math.round(courant)),
    });
    return () => controle.stop();
  }, [valeur, effetsActifs]);

  return <span className="tabular-nums">{affiche}</span>;
}
