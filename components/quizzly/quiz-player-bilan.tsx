"use client";

import { ChevronRightIcon, FlameIcon, GemIcon, ZapIcon } from "@mdevs/icons";
import { Badge } from "@mdevs/ui/primitives";
import Link from "next/link";
import { ConfettisBonneReponse } from "@/components/quizzly/confetti";
import { poseDuScore } from "@/components/quizzly/quizzy";
import { PASS_CORRECT } from "@/lib/quizzly/rules";
import type { PublicQuiz } from "@/lib/quizzly/schema";
import { cn } from "@/lib/utils";
import {
  type Bilan,
  CompteurAnime,
  type PlayMode,
  Rangee,
} from "./quiz-player-shared";

export function QuizPlayerBilan({
  bilan,
  effetsActifs,
  mode,
  quiz,
}: {
  bilan: Bilan;
  effetsActifs: boolean;
  mode: PlayMode;
  quiz: PublicQuiz;
}) {
  const jours = bilan.streakCount > 1 ? "jours" : "jour";
  const fautes = bilan.results.filter((ligne) => !ligne.correct);

  return (
    <section className="mx-auto flex max-w-xl flex-col gap-6 p-6 pb-12">
      {(bilan.passed || (bilan.newAchievements?.length ?? 0) > 0) &&
        effetsActifs && <ConfettisBonneReponse actif />}

      <Rangee pose={poseDuScore(bilan)} taille="score">
        <div
          className={cn(
            "surface-quizzly-card relative overflow-hidden flex flex-col gap-5 p-6 sm:p-8",
            effetsActifs && "fade-up"
          )}
        >
          <div className="flex items-center justify-between">
            <Badge
              className="px-3 py-1 text-xs uppercase tracking-wide"
              tone={bilan.passed ? "success" : "warning"}
            >
              {bilan.passed ? "Quiz Validé !" : "À reprendre"}
            </Badge>

            <div className="q-pop flex items-center gap-1.5 text-sm font-medium text-q-xp">
              <ZapIcon className="size-4" />
              <span>+{bilan.xpAwarded} XP</span>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center py-2 text-center">
            <div className="text-5xl font-semibold tabular-nums text-foreground">
              <CompteurAnime valeur={bilan.correctCount} />
              <span className="text-2xl font-medium text-muted-foreground">
                /{bilan.totalCount}
              </span>
            </div>
            <p className="mt-2 text-xs font-medium text-muted-foreground">
              {bilan.passed
                ? "Bravo ! Vous avez franchi le palier de validation."
                : `Il faut au moins ${PASS_CORRECT} bonnes réponses pour valider.`}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-2xl bg-muted/60 p-3 text-center">
            <div className="flex flex-col items-center">
              <span className="text-[11px] font-medium text-muted-foreground">
                Série
              </span>
              <span className="flex items-center gap-1 text-sm font-medium text-q-streak">
                <FlameIcon className="size-4" />
                {bilan.streakCount} {jours}
              </span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-[11px] font-medium text-muted-foreground">
                Gemmes
              </span>
              <span className="inline-flex items-center gap-1 text-sm font-medium text-q-gem">
                +{bilan.gemsAwarded}
                <GemIcon className="size-3.5" />
              </span>
            </div>
          </div>

          {(bilan.newAchievements?.length ?? 0) > 0 ? (
            <div
              className="rounded-2xl border border-warning/30 bg-warning/10 p-3"
              role="status"
            >
              <p className="mb-2 text-xs font-semibold text-warning">
                Nouveaux succès
              </p>
              <ul className="flex flex-col gap-1.5">
                {bilan.newAchievements?.map((succes) => (
                  <li
                    className="text-xs font-medium text-foreground"
                    key={succes.id}
                  >
                    {succes.titre} · {succes.description}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {fautes.length > 0 && (
            <div className="border-t border-border pt-4">
              <span className="mb-2 block text-xs font-medium text-foreground">
                Erreurs à revoir :
              </span>
              <ul className="flex flex-col gap-2">
                {fautes.map((ligne, rang) => {
                  const question = quiz.questions.find(
                    (entree) => entree.id === ligne.questionId
                  );
                  return (
                    <li
                      className={effetsActifs ? "fade-up" : undefined}
                      key={ligne.questionId}
                      style={{ animationDelay: `${300 + rang * 70}ms` }}
                    >
                      <Link
                        className="flex min-h-11 items-center justify-between rounded-xl border border-q-level/25 bg-q-level/10 px-3 py-2 text-xs font-medium text-q-level hover:bg-q-level/20"
                        href={`/quizzly/coach?quiz=${encodeURIComponent(quiz.id)}&question=${encodeURIComponent(ligne.questionId)}`}
                      >
                        <span className="truncate">
                          {question?.question ?? "Cette question"}
                        </span>
                        <ChevronRightIcon className="ml-2 size-3.5 shrink-0 text-q-level" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {fautes.length > 0 && (
              <Link
                className="inline-flex min-h-11 items-center justify-center gap-1 rounded-full bg-q-level/15 px-4 py-3 text-center text-xs font-medium text-q-level hover:bg-q-level/25"
                href="/quizzly/revisions?source=mistake"
              >
                Réviser mes erreurs (FSRS)
              </Link>
            )}
            {bilan.nextQuizId && (
              <Link
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-full bg-q-level px-6 py-3 text-center text-sm font-medium text-q-on hover:opacity-90"
                href={`/quizzly/quiz/${bilan.nextQuizId}?mode=${mode}`}
              >
                <span>Quiz suivant</span>
                <ChevronRightIcon className="size-4" />
              </Link>
            )}
            <Link
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-border bg-card px-5 py-3 text-center text-sm font-medium text-foreground hover:bg-muted"
              href="/quizzly/parcours"
            >
              Parcours
            </Link>
            <Link
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-q-level/30 bg-q-level/10 px-4 py-3 text-center text-xs font-medium text-q-level hover:bg-q-level/20"
              href="/quizzly/synthese"
            >
              Fiches
            </Link>
          </div>
        </div>
      </Rangee>
    </section>
  );
}
