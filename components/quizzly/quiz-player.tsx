"use client";

import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronRightIcon,
  FlameIcon,
  GemIcon,
  HeartIcon,
  LightbulbIcon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
  ZapIcon,
} from "@mdevs/icons";
import { Badge, Button } from "@mdevs/ui";
import { AnimatePresence, animate as animer, motion } from "framer-motion";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { ConfettisBonneReponse } from "@/components/quizzly/confetti";
import {
  poseDuScore,
  Quizzy,
  type QuizzyPose,
} from "@/components/quizzly/quizzy";
import { coeursAffiches, useResumeQuizzly } from "@/components/quizzly/shell";
import { FormulaireSignalement } from "@/components/quizzly/signalement";
import { PASS_CORRECT } from "@/lib/quizzly/rules";
import type { PublicQuestion, PublicQuiz } from "@/lib/quizzly/schema";
import {
  isSoundEnabled,
  playClickSound,
  playCorrectSound,
  playFanfareSound,
  playIncorrectSound,
  setSoundEnabled,
} from "@/lib/quizzly/sound-effects";
import { useEffetsQuizzly } from "@/lib/quizzly/use-effets-quizzly";
import { cn } from "@/lib/utils";

type PlayMode = "standard" | "training" | "timed";

type Correction = {
  correct: boolean;
  expectedIndexes: number[];
  expectedText?: string;
  explanation: string;
  gameOver?: boolean;
  givenIndexes: number[];
  hearts?: number;
  questionId: string;
};

type SavedAnswerEntry = {
  matchingPairs?: Record<string, string>;
  questionId: string;
  selectedIndexes: number[];
  textAnswer?: string;
};

type LoadedQuizResponse = PublicQuiz & {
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

type Bilan = {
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

const LETTRES = ["A", "B", "C", "D"] as const;

async function poster<T>(url: string, body: unknown): Promise<T> {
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

function Rangee({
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
function CompteurAnime({ valeur }: { valeur: number }) {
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

export function QuizPlayer({ quizId }: { quizId: string }) {
  const searchParams = useSearchParams();
  const initialModeParam = searchParams.get("mode");
  const [mode, setMode] = useState<PlayMode>(
    initialModeParam === "training" || initialModeParam === "timed"
      ? initialModeParam
      : "standard"
  );
  const resume = useResumeQuizzly();
  const effetsActifs = useEffetsQuizzly();
  const [quiz, setQuiz] = useState<LoadedQuizResponse | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [choix, setChoix] = useState<Record<string, number[]>>({});
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({});
  const [matchingAnswers, setMatchingAnswers] = useState<
    Record<string, Record<string, string>>
  >({});
  const [revelationsMap, setRevelationsMap] = useState<
    Record<string, Correction>
  >({});
  const [envoi, setEnvoi] = useState(false);
  const [bilan, setBilan] = useState<Bilan | null>(null);
  const [revelation, setRevelation] = useState<Correction | null>(null);
  const [gameOver, setGameOver] = useState(false);
  const [sonActif, setSonActif] = useState(true);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(120);
  const [repriseInfo, setRepriseInfo] = useState<number | null>(null);
  const focaliserQuestion = useCallback(
    (titre: HTMLHeadingElement | null) => {
      if (index > 0) titre?.focus();
    },
    [index]
  );

  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    setSonActif(isSoundEnabled());
  }, []);

  function basculerSon() {
    const nouveau = !sonActif;
    setSonActif(nouveau);
    setSoundEnabled(nouveau);
  }

  useEffect(() => {
    let ignore = false;
    setChargement(true);
    setAttemptId(null);
    setBilan(null);
    setGameOver(false);
    setRevelation(null);
    setRepriseInfo(null);
    fetch(`/api/quizzly/quiz/${quizId}?mode=${mode}`)
      .then(async (reponse) => {
        const corps = (await reponse
          .json()
          .catch(() => null)) as LoadedQuizResponse | null;
        if (!reponse.ok) {
          throw new Error(corps?.message || "Ce quiz est indisponible.");
        }
        if (!ignore && corps) {
          setQuiz(corps);
          if (corps.attemptId) {
            setAttemptId(corps.attemptId);
          }
          const nextChoix: Record<string, number[]> = {};
          const nextTexts: Record<string, string> = {};
          const nextMatches: Record<string, Record<string, string>> = {};
          for (const q of corps.questions) {
            if (q.type === "ordering" && q.options.length > 0) {
              nextChoix[q.id] = q.options.map((_, i) => i);
            }
          }
          for (const saved of corps.savedAnswers ?? []) {
            if (saved.selectedIndexes.length > 0) {
              nextChoix[saved.questionId] = saved.selectedIndexes;
            }
            if (saved.textAnswer) {
              nextTexts[saved.questionId] = saved.textAnswer;
            }
            if (saved.matchingPairs) {
              nextMatches[saved.questionId] = saved.matchingPairs;
            }
          }
          const revEntries: Record<string, Correction> = {};
          for (const [qId, rev] of Object.entries(
            corps.revealedAnswers ?? {}
          )) {
            revEntries[qId] = {
              correct: rev.correct,
              expectedIndexes: rev.expectedIndexes,
              expectedText: rev.expectedText,
              explanation: rev.explanation,
              givenIndexes: rev.givenIndexes,
              questionId: qId,
            };
          }
          setChoix(nextChoix);
          setTextAnswers(nextTexts);
          setMatchingAnswers(nextMatches);
          setRevelationsMap(revEntries);
          const resumeIdx = corps.resumeIndex ?? 0;
          setIndex(resumeIdx);
          if (resumeIdx > 0 || Object.keys(revEntries).length > 0) {
            setRepriseInfo(resumeIdx + 1);
            const activeQ = corps.questions[resumeIdx];
            if (activeQ && revEntries[activeQ.id]) {
              setRevelation(revEntries[activeQ.id]);
            }
          }
          if (mode === "timed" && corps.startedAt) {
            const ecoule = Math.floor(
              (Date.now() - Date.parse(corps.startedAt)) / 1000
            );
            setRemainingSeconds(Math.max(10, 120 - Math.max(0, ecoule)));
          } else {
            setRemainingSeconds(120);
          }
        }
      })
      .catch((raison: unknown) => {
        if (!ignore) {
          setErreur(
            raison instanceof Error
              ? raison.message
              : "Ce quiz est indisponible."
          );
        }
      })
      .finally(() => {
        if (!ignore) {
          setChargement(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, [quizId, mode]);

  useEffect(() => {
    if (mode !== "timed" || bilan || gameOver || chargement) {
      return;
    }
    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode, bilan, gameOver, chargement]);

  if (chargement || resume.isLoading) {
    return (
      <div className="flex h-64 items-center justify-center p-8 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <div className="size-4 animate-spin rounded-full border-2 border-q-level border-t-transparent" />
          <span>Chargement du quiz…</span>
        </div>
      </div>
    );
  }

  if (erreur && !quiz) {
    return (
      <section className="mx-auto max-w-lg p-6">
        <div className="surface-quizzly-card flex flex-col items-center gap-3 p-6 text-center">
          <p className="text-sm font-medium text-destructive">{erreur}</p>
          <Link
            className="inline-flex min-h-11 items-center rounded-full bg-q-level px-5 py-2.5 text-xs font-medium text-q-on hover:opacity-90 sm:min-h-9"
            href="/quizzly/parcours"
          >
            Retour au parcours
          </Link>
        </div>
      </section>
    );
  }

  if (!quiz) {
    return (
      <section className="mx-auto max-w-lg p-6">
        <div className="surface-quizzly-card flex flex-col items-center gap-3 p-6 text-center">
          <p className="text-sm">Ce quiz est indisponible.</p>
          <Link
            className="inline-flex min-h-11 items-center rounded-full bg-q-level px-5 py-2.5 text-xs font-medium text-q-on hover:opacity-90 sm:min-h-9"
            href="/quizzly/parcours"
          >
            Retour au parcours
          </Link>
        </div>
      </section>
    );
  }

  // Écran plus de cœurs
  // Cœurs RÉGÉNÉRÉS (pas la valeur brute stockée), et jamais sans données :
  // un résumé en erreur ne doit pas afficher « plus de cœurs » à tort.
  const coeursDispo = resume.data
    ? nowMs === null
      ? resume.data.hearts
      : coeursAffiches(resume.data, nowMs)
    : null;
  if (
    mode !== "training" &&
    ((coeursDispo !== null && coeursDispo <= 0 && !revelation && !bilan) ||
      gameOver)
  ) {
    return (
      <section className="mx-auto max-w-xl p-6">
        <Rangee pose="hearts">
          <div className="surface-quizzly-card flex flex-col gap-4 p-6 text-center sm:text-left">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-2xl bg-q-heart/15 text-q-heart">
                <HeartIcon className="size-5 fill-q-heart" />
              </div>
              <h1 className="text-xl font-semibold text-foreground">
                Plus de cœurs disponibles
              </h1>
            </div>
            <p className="text-sm text-muted-foreground">
              Un cœur revient toutes les 20 minutes. Vous pouvez également
              recharger vos cœurs dans la boutique avec vos gemmes.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-2">
              <Link
                className="inline-flex min-h-11 items-center rounded-full bg-q-level px-5 py-2.5 text-xs font-medium text-q-on hover:opacity-90 sm:min-h-9"
                href="/quizzly/boutique"
              >
                Ouvrir la boutique
              </Link>
              <Link
                className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-5 py-2.5 text-xs font-medium text-foreground hover:bg-muted sm:min-h-9"
                href="/quizzly/parcours"
              >
                Retour au parcours
              </Link>
              {quiz && (
                <Link
                  className="inline-flex min-h-11 items-center rounded-full border border-q-level/30 bg-q-level/10 px-5 py-2.5 text-xs font-medium text-q-level hover:bg-q-level/20 sm:min-h-9"
                  href={`/quizzly/coach?quiz=${encodeURIComponent(quiz.id)}`}
                >
                  Débriefer avec May
                </Link>
              )}
            </div>
          </div>
        </Rangee>
      </section>
    );
  }

  // Écran bilan du quiz terminé
  if (bilan) {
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

            {/* Gros score circulaire */}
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
                      <span aria-hidden="true">★ </span>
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

  const rawQuestion: PublicQuestion | undefined = quiz.questions[index];
  if (!rawQuestion) {
    return null;
  }
  const question: PublicQuestion = rawQuestion;
  const selection = choix[question.id] ?? [];
  const texteSaisi = textAnswers[question.id] ?? "";
  const pairesChoisies = matchingAnswers[question.id] ?? {};
  const peutValider =
    question.type === "fill_blank" || question.type === "short_answer"
      ? texteSaisi.trim().length > 0
      : question.type === "matching"
        ? (question.matchingLeft ?? []).length > 0 &&
          (question.matchingLeft ?? []).every((l) => Boolean(pairesChoisies[l]))
        : question.type === "ordering"
          ? selection.length === question.options.length
          : selection.length > 0;
  const derniere = index === quiz.questions.length - 1;
  const pose: QuizzyPose = revelation
    ? revelation.correct
      ? "good"
      : "bad"
    : "think";

  function basculer(position: number) {
    if (revelation) return;
    playClickSound();

    const actuel = choix[question.id] ?? [];
    const suivant =
      question.type === "single_choice" || question.type === "true_false"
        ? [position]
        : actuel.includes(position)
          ? actuel.filter((valeur) => valeur !== position)
          : [...actuel, position];

    setChoix((precedent) => ({ ...precedent, [question.id]: suivant }));
  }

  function deplacerOrdre(pos: number, direction: -1 | 1) {
    if (revelation) return;
    const actuel =
      choix[question.id] &&
      choix[question.id].length === question.options.length
        ? [...choix[question.id]]
        : question.options.map((_, i) => i);
    const cible = pos + direction;
    if (cible < 0 || cible >= actuel.length) return;
    playClickSound();
    const tmp = actuel[pos];
    actuel[pos] = actuel[cible];
    actuel[cible] = tmp;
    setChoix((prev) => ({ ...prev, [question.id]: actuel }));
  }

  function payloadReponsePour(q: PublicQuestion): SavedAnswerEntry {
    return {
      ...(matchingAnswers[q.id]
        ? { matchingPairs: matchingAnswers[q.id] }
        : {}),
      questionId: q.id,
      selectedIndexes: q.id === question.id ? selection : (choix[q.id] ?? []),
      ...(textAnswers[q.id] ? { textAnswer: textAnswers[q.id] } : {}),
    };
  }

  async function continuer() {
    if (!quiz) return;

    if (!revelation) {
      if (!peutValider) return;
      setErreur(null);
      const toutesReponses = quiz.questions
        .slice(0, index + 1)
        .map((entree) => payloadReponsePour(entree));
      setEnvoi(true);
      try {
        const correction = await poster<Correction>(
          `/api/quizzly/quiz/${quizId}`,
          {
            answers: toutesReponses,
            ...(attemptId ? { attemptId } : {}),
            ...(question.type === "matching"
              ? { matchingPairs: pairesChoisies }
              : {}),
            mode,
            phase: "reveal",
            questionId: question.id,
            selectedIndexes: selection,
            ...(question.type === "fill_blank" ||
            question.type === "short_answer"
              ? { textAnswer: texteSaisi }
              : {}),
          }
        );
        setRevelation(correction);
        setRevelationsMap((prev) => ({ ...prev, [question.id]: correction }));
        if (correction.correct) {
          playCorrectSound();
        } else {
          playIncorrectSound();
        }
        if (typeof correction.hearts === "number") {
          await resume.mutate();
        }
      } catch (raison) {
        setErreur(
          raison instanceof Error ? raison.message : "La correction a échoué."
        );
      } finally {
        setEnvoi(false);
      }
      return;
    }

    if (
      mode !== "training" &&
      (revelation.gameOver ||
        (revelation.hearts !== undefined && revelation.hearts <= 0))
    ) {
      setGameOver(true);
      setRevelation(null);
      await resume.mutate();
      return;
    }

    if (!derniere) {
      const nextIdx = index + 1;
      const nextQ = quiz.questions[nextIdx];
      setRevelation(nextQ ? (revelationsMap[nextQ.id] ?? null) : null);
      setIndex(nextIdx);
      return;
    }

    setEnvoi(true);
    setErreur(null);
    try {
      const answers = quiz.questions.map((entree) =>
        payloadReponsePour(entree)
      );
      const recu = await poster<Bilan>(`/api/quizzly/quiz/${quizId}`, {
        answers,
        ...(attemptId ? { attemptId } : {}),
        mode,
        phase: "finish",
      });
      setBilan(recu);
      if (recu.passed) {
        playFanfareSound();
      }
      if (recu.nextQuizId) {
        void fetch(`/api/quizzly/quiz/${recu.nextQuizId}?mode=${mode}`);
      }
      await resume.mutate();
    } catch (raison) {
      setErreur(
        raison instanceof Error ? raison.message : "La correction a échoué."
      );
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="mx-auto flex max-w-xl flex-col gap-5 p-4 sm:p-6 pb-12">
      <p className="sr-only" role="status">
        {revelation
          ? `${revelation.correct ? "Bonne réponse." : "Réponse incorrecte."} ${revelation.explanation}`
          : ""}
      </p>

      {/* Barre supérieure avec retour, titre, jauge et toggle son */}
      <div className="flex items-center justify-between gap-3">
        <Link
          className="flex size-11 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-all hover:bg-muted hover:text-foreground sm:size-9"
          href="/quizzly/parcours"
          title="Retourner au parcours"
        >
          <ArrowLeftIcon className="size-4" />
        </Link>

        {/* Jauge de progression du quiz */}
        <div className="flex-1 flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
            <span>
              Question {index + 1} sur {quiz.questions.length}
            </span>
            <span>
              {Math.round(((index + 1) / quiz.questions.length) * 100)}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-q-level/15">
            <motion.div
              animate={{
                width: `${((index + 1) / quiz.questions.length) * 100}%`,
              }}
              className="h-full rounded-full bg-q-level"
              initial={false}
              transition={{
                duration: effetsActifs ? 0.35 : 0,
                ease: "easeInOut",
              }}
            />
          </div>
        </div>

        {/* Bouton muet / son */}
        <Button
          className={cn(
            "flex size-11 cursor-pointer touch-manipulation items-center justify-center rounded-full border p-0 transition-colors sm:size-9",
            sonActif
              ? "border-q-level/30 bg-q-level/10 text-q-level"
              : "border-border bg-card text-muted-foreground"
          )}
          onClick={basculerSon}
          size="sm"
          title={sonActif ? "Couper le son" : "Activer le son"}
          type="button"
          variant="ghost"
        >
          {sonActif ? (
            <Volume2Icon className="size-4" />
          ) : (
            <VolumeXIcon className="size-4" />
          )}
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-q-level">
          {quiz.subjectLabel} · {quiz.chapterTitle}
        </span>
        <div className="flex items-center gap-1.5">
          {index === 0 && Object.keys(revelationsMap).length === 0 && (
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "standard", label: "Standard" },
                  { id: "training", label: "Entraînement" },
                  { id: "timed", label: "Chrono" },
                ] as const
              ).map((m) => (
                <button
                  className="chip py-0.5 text-[10px]"
                  data-active={mode === m.id ? "true" : "false"}
                  key={m.id}
                  onClick={() => setMode(m.id)}
                  type="button"
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
          {mode === "timed" && (
            <Badge className="text-[10px] tabular-nums" tone="warning">
              {Math.floor(remainingSeconds / 60)}:
              {String(remainingSeconds % 60).padStart(2, "0")}
            </Badge>
          )}
          {mode === "training" && (
            <Badge className="text-[10px]" tone="accent">
              Sans cœurs
            </Badge>
          )}
          {question.type === "multiple_choice" && (
            <Badge className="text-[10px]" tone="accent">
              Plusieurs réponses
            </Badge>
          )}
          {question.type === "ordering" && (
            <Badge className="text-[10px]" tone="accent">
              Mise en ordre
            </Badge>
          )}
          {question.type === "matching" && (
            <Badge className="text-[10px]" tone="accent">
              Associations
            </Badge>
          )}
        </div>
      </div>

      {repriseInfo !== null && (
        <p className="rounded-xl border border-info/30 bg-info/10 px-3 py-1.5 text-[11px] font-medium text-info">
          Session reprise automatiquement à la question {repriseInfo}.
        </p>
      )}

      <AnimatePresence initial={false} mode="wait">
        <motion.div
          animate={{ opacity: 1, x: 0 }}
          exit={effetsActifs ? { opacity: 0, x: -12 } : undefined}
          initial={effetsActifs ? { opacity: 0, x: 12 } : false}
          key={question.id}
          transition={{ duration: effetsActifs ? 0.18 : 0, ease: "easeOut" }}
        >
          <Rangee pose={pose}>
            <div
              className={cn(
                "surface-quizzly-card flex flex-col gap-4 p-5 sm:p-6 transition-all",
                revelation?.correct && "border-success/40 bg-success/10",
                revelation &&
                  !revelation.correct &&
                  "border-destructive/40 bg-destructive/10"
              )}
            >
              <h2
                className="text-base font-semibold text-foreground sm:text-lg"
                ref={focaliserQuestion}
                tabIndex={-1}
              >
                {question.question}
              </h2>

              {question.media && (
                <div className="rounded-xl border border-border/60 bg-muted/20 p-3 flex flex-col items-center gap-2">
                  {question.media.type === "image" && question.media.src && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      alt={question.media.alt ?? "Illustration"}
                      className="max-h-52 rounded-lg object-contain"
                      src={question.media.src}
                    />
                  )}
                  {question.media.type === "svg" && question.media.svg && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      alt={question.media.alt ?? "Schéma pédagogique"}
                      className="max-h-52 rounded-lg object-contain"
                      src={`data:image/svg+xml;utf8,${encodeURIComponent(question.media.svg)}`}
                    />
                  )}
                  {question.media.type === "audio" && (
                    <Button
                      onClick={() => {
                        if (
                          question.media?.ttsText &&
                          typeof window !== "undefined" &&
                          "speechSynthesis" in window
                        ) {
                          window.speechSynthesis.cancel();
                          const utter = new SpeechSynthesisUtterance(
                            question.media.ttsText
                          );
                          utter.lang = "fr-FR";
                          window.speechSynthesis.speak(utter);
                        }
                      }}
                      size="sm"
                      type="button"
                      variant="soft"
                    >
                      Écouter l&apos;extrait audio
                    </Button>
                  )}
                </div>
              )}

              {question.type === "fill_blank" ||
              question.type === "short_answer" ? (
                <div className="flex flex-col gap-2">
                  <input
                    className="field-input w-full"
                    disabled={Boolean(revelation)}
                    onChange={(e) =>
                      setTextAnswers((prev) => ({
                        ...prev,
                        [question.id]: e.target.value,
                      }))
                    }
                    placeholder="Tapez votre réponse…"
                    type="text"
                    value={texteSaisi}
                  />
                  {revelation?.expectedText && (
                    <p className="text-xs font-medium text-success">
                      Réponse attendue : {revelation.expectedText}
                    </p>
                  )}
                </div>
              ) : question.type === "ordering" ? (
                <div className="flex flex-col gap-2">
                  {(
                    choix[question.id] ?? question.options.map((_, i) => i)
                  ).map((optIdx, pos) => (
                    <div
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card p-3 text-sm"
                      key={`${question.id}-ord-${optIdx}`}
                    >
                      <span className="font-medium">
                        {pos + 1}. {question.options[optIdx]}
                      </span>
                      {!revelation && (
                        <div className="flex items-center gap-1">
                          <button
                            className="chip py-0.5 text-xs"
                            disabled={pos === 0}
                            onClick={() => deplacerOrdre(pos, -1)}
                            type="button"
                          >
                            ↑
                          </button>
                          <button
                            className="chip py-0.5 text-xs"
                            disabled={pos === question.options.length - 1}
                            onClick={() => deplacerOrdre(pos, 1)}
                            type="button"
                          >
                            ↓
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : question.type === "matching" ? (
                <div className="flex flex-col gap-2.5">
                  {(question.matchingLeft ?? []).map((leftLabel) => (
                    <div
                      className="flex flex-col gap-1.5 rounded-xl border border-border/60 bg-card p-3 sm:flex-row sm:items-center sm:justify-between"
                      key={leftLabel}
                    >
                      <span className="text-sm font-medium">{leftLabel}</span>
                      <select
                        className="field-input text-xs sm:w-56"
                        disabled={Boolean(revelation)}
                        onChange={(e) =>
                          setMatchingAnswers((prev) => ({
                            ...prev,
                            [question.id]: {
                              ...(prev[question.id] ?? {}),
                              [leftLabel]: e.target.value,
                            },
                          }))
                        }
                        value={pairesChoisies[leftLabel] ?? ""}
                      >
                        <option value="">Choisir l&apos;association…</option>
                        {(question.matchingRight ?? []).map((rightLabel) => (
                          <option key={rightLabel} value={rightLabel}>
                            {rightLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                  {revelation?.expectedText && (
                    <p className="text-xs font-medium text-success">
                      Paires correctes : {revelation.expectedText}
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {question.options.map((option, position) => {
                    const actif = selection.includes(position);
                    const attendue =
                      revelation?.expectedIndexes.includes(position);
                    const donnee = revelation?.givenIndexes.includes(position);

                    return (
                      <motion.button
                        aria-pressed={actif}
                        className={cn(
                          "flex min-h-14 items-center gap-3 rounded-2xl border p-3.5 text-left text-sm font-medium cursor-pointer touch-manipulation sm:text-sm",
                          effetsActifs && "transition-colors",
                          !revelation &&
                            !actif &&
                            "border-border bg-card text-foreground hover:border-q-level/60 hover:bg-q-level/10",
                          !revelation &&
                            actif &&
                            "border-q-level bg-q-level text-q-on shadow-xs",
                          attendue &&
                            "border-success bg-success/15 text-foreground ring-2 ring-success/30",
                          donnee &&
                            !attendue &&
                            "border-destructive bg-destructive/15 text-foreground ring-2 ring-destructive/30"
                        )}
                        disabled={Boolean(revelation)}
                        key={`${question.id}-${position}`}
                        onClick={() => basculer(position)}
                        type="button"
                        whileTap={
                          effetsActifs && !revelation
                            ? { scale: 0.98 }
                            : undefined
                        }
                      >
                        <span
                          className={cn(
                            "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium transition-all",
                            !revelation &&
                              !actif &&
                              "border border-border bg-muted text-muted-foreground",
                            !revelation &&
                              actif &&
                              "bg-q-on text-q-level font-semibold",
                            attendue && "bg-success text-q-on font-semibold",
                            donnee &&
                              !attendue &&
                              "bg-destructive text-q-on font-semibold"
                          )}
                        >
                          {attendue ? (
                            <CheckIcon className="size-4" />
                          ) : donnee && !attendue ? (
                            <XIcon className="size-4" />
                          ) : (
                            (LETTRES[position] ?? position + 1)
                          )}
                        </span>
                        <span className="flex-1">{option}</span>
                      </motion.button>
                    );
                  })}
                </div>
              )}

              <AnimatePresence>
                {revelation && (
                  <motion.div
                    animate={{ opacity: 1 }}
                    className={cn(
                      "overflow-hidden rounded-2xl p-3.5 text-xs font-normal text-foreground",
                      revelation.correct
                        ? "border border-success/30 bg-success/10"
                        : "border border-destructive/30 bg-destructive/10"
                    )}
                    initial={effetsActifs ? { opacity: 0 } : false}
                    transition={{ duration: effetsActifs ? 0.18 : 0 }}
                  >
                    <p
                      className={cn(
                        "mb-1 flex items-center gap-1.5 font-medium",
                        revelation.correct ? "text-success" : "text-destructive"
                      )}
                    >
                      {revelation.correct ? (
                        <>
                          <CheckIcon className="size-3.5" />
                          <span>Excellente réponse !</span>
                        </>
                      ) : (
                        <>
                          <LightbulbIcon className="size-3.5" />
                          <span>Pas tout à fait…</span>
                        </>
                      )}
                    </p>
                    <p>{revelation.explanation}</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </Rangee>
        </motion.div>
      </AnimatePresence>

      {erreur && (
        <p className="text-xs font-medium text-destructive">{erreur}</p>
      )}

      <div className="flex items-center justify-between gap-3 pt-2">
        <FormulaireSignalement
          questionId={question.id}
          questionNumber={index + 1}
          quizId={quiz.id}
          subjectLabel={quiz.subjectLabel}
        />

        <Button
          aria-disabled={envoi || undefined}
          className={cn(
            "min-h-12 touch-manipulation rounded-full px-7 py-3 text-sm font-medium",
            (!revelation && !peutValider) || envoi
              ? "cursor-not-allowed bg-muted text-muted-foreground opacity-60"
              : "cursor-pointer bg-q-level text-q-on hover:opacity-90"
          )}
          disabled={!revelation && !peutValider}
          onClick={() => {
            if (!envoi) void continuer();
          }}
          size="lg"
          type="button"
          variant={(!revelation && !peutValider) || envoi ? "soft" : "solid"}
        >
          {envoi
            ? "Correction…"
            : revelation?.gameOver
              ? "Terminer (plus de cœurs)"
              : revelation
                ? derniere
                  ? "Terminer le quiz"
                  : "Continuer"
                : "Vérifier"}
        </Button>
      </div>
    </section>
  );
}
