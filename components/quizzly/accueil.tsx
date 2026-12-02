"use client";

import {
  BookOpenIcon,
  CheckIcon,
  ChevronRightIcon,
  FlameIcon,
  GemIcon,
  GiftIcon,
  GraduationCapIcon,
  LockIcon,
  PlayIcon,
  ShieldIcon,
  SparklesIcon,
  TrophyIcon,
  ZapIcon,
} from "@mdevs/icons";
import { Badge, Button } from "@mdevs/ui";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { ConfettisBonneReponse } from "@/components/quizzly/confetti";
import { IconeLigue, nomLigue } from "@/components/quizzly/icones";
import { Quizzy } from "@/components/quizzly/quizzy";
import { useResumeQuizzly } from "@/components/quizzly/shell";
import { IconeMatiere } from "@/components/quizzly/subject-icon";
import { libelleAnnee, type SchoolYear } from "@/lib/quizzly/program";
import { estJourSerieValide, jourParis } from "@/lib/quizzly/rules";
import {
  texteXpSemaineAccueil,
  texteXpSemaineLigue,
} from "@/lib/quizzly/stats-display";
import { cn, fetcher } from "@/lib/utils";

type QuizNode = {
  id: string;
  passed: boolean;
  title: string;
  unlocked: boolean;
};

type ParcoursData = {
  schoolYear: SchoolYear;
  subjects: {
    chapters: {
      id: string;
      order: number;
      title: string;
      units: {
        id: string;
        quizzes: QuizNode[];
        title: string;
      }[];
    }[];
    id: string;
    label: string;
  }[];
  year: SchoolYear;
};

export function AccueilQuizzly() {
  const resume = useResumeQuizzly();
  const data = resume.data;
  const schoolYear = data?.schoolYear;

  const { data: parcours } = useSWR<ParcoursData>(
    schoolYear ? `/api/quizzly/parcours?year=${schoolYear}` : null,
    fetcher
  );

  const [recuperationEnCours, setRecuperationEnCours] = useState(false);
  const [feteCadeau, setFeteCadeau] = useState(false);

  // Recherche du prochain quiz à faire
  let prochainQuiz: {
    id: string;
    title: string;
    subjectLabel: string;
    subjectId: string;
    chapterTitle: string;
  } | null = null;
  const progressionNodes: {
    id: string;
    status: "completed" | "current" | "locked";
    title: string;
  }[] = [];

  if (parcours?.subjects) {
    for (const sub of parcours.subjects) {
      for (const ch of sub.chapters) {
        for (const un of ch.units) {
          for (const q of un.quizzes) {
            if (q.passed) {
              if (progressionNodes.length < 8) {
                progressionNodes.push({
                  id: q.id,
                  status: "completed",
                  title: q.title,
                });
              }
            } else if (q.unlocked && !prochainQuiz) {
              prochainQuiz = {
                chapterTitle: ch.title,
                id: q.id,
                subjectId: sub.id,
                subjectLabel: sub.label,
                title: q.title,
              };
              if (progressionNodes.length < 8) {
                progressionNodes.push({
                  id: q.id,
                  status: "current",
                  title: q.title,
                });
              }
            } else if (progressionNodes.length < 8) {
              progressionNodes.push({
                id: q.id,
                status: "locked",
                title: q.title,
              });
            }
          }
        }
      }
    }
  }

  // Remplissage par défaut de la jauge si peu de quiz
  while (progressionNodes.length < 8) {
    progressionNodes.push({
      id: `placeholder-${progressionNodes.length}`,
      status: "locked",
      title: "Exercice",
    });
  }

  // Calcul des jours de la semaine courante (Lundi à Dimanche)
  const joursSemaine = ["L", "M", "M", "J", "V", "S", "D"];
  const aujourdhuiIndex = (new Date().getDay() + 6) % 7; // 0 = Lundi, 6 = Dimanche
  const streakCount = data?.streakCount ?? 0;
  const xpSemaine = texteXpSemaineAccueil(data?.weeklyXp ?? 0);

  async function recupererCadeau() {
    if (data?.dailyGiftClaimed || recuperationEnCours) return;
    setRecuperationEnCours(true);
    try {
      const res = await fetch("/api/quizzly/boutique", {
        body: JSON.stringify({ itemId: "offre-jour" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!res.ok) {
        throw new Error("Impossible de récupérer l'offre du jour.");
      }
      setFeteCadeau(true);
      toast.success("Cadeau quotidien récupéré ! +5 gemmes 💎");
      await resume.mutate();
      setTimeout(() => setFeteCadeau(false), 2500);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erreur de récupération.");
    } finally {
      setRecuperationEnCours(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 bg-white p-4 text-slate-900 sm:p-6 lg:p-8">
      <ConfettisBonneReponse actif={feteCadeau} />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Colonne Principale (Gauche - 8/12) */}
        <div className="flex flex-col gap-6 lg:col-span-8">
          {/* Hero Banner avec Quizzy — fond blanc pur sans ombre carrée pour les GIF */}
          <div className="relative overflow-hidden rounded-2xl border border-blue-100/90 bg-white p-6 shadow-xs sm:p-8">
            <div className="relative z-10 flex flex-col items-center gap-6 text-center sm:flex-row sm:text-left">
              {/* Mascotte Quizzy animée depuis public/quizzly */}
              <div className="relative shrink-0 bg-white">
                <Quizzy
                  className="q-float size-36 sm:size-44"
                  pose={streakCount > 0 ? "streak" : "cheer"}
                  taille="score"
                />
              </div>

              {/* Texte et appel à l'action */}
              <div className="flex flex-1 flex-col items-center gap-3 sm:items-start">
                <Badge
                  className="inline-flex items-center gap-1.5 border border-blue-200/80 bg-blue-50/80 px-3 py-1 text-xs font-medium text-blue-700"
                  tone="accent"
                >
                  <SparklesIcon className="size-3.5 text-blue-600" />
                  <span>
                    {schoolYear
                      ? libelleAnnee(schoolYear as SchoolYear)
                      : "Prêt à réviser ?"}
                  </span>
                </Badge>

                <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
                  Bonjour !
                </h1>

                <p className="max-w-md text-sm font-normal leading-relaxed text-slate-600 sm:text-base">
                  Prêt à progresser aujourd'hui et à consolider vos
                  connaissances ?
                </p>

                <div className="mt-2 flex flex-wrap items-center justify-center gap-3 sm:justify-start">
                  <Link
                    className="inline-flex min-h-11 items-center gap-2 rounded-full bg-blue-600 px-6 py-3 text-sm font-medium text-white shadow-xs transition-all hover:bg-blue-500 active:scale-98"
                    href={
                      prochainQuiz
                        ? `/quizzly/quiz/${prochainQuiz.id}`
                        : "/quizzly/apprentissage"
                    }
                  >
                    <span>Commencer une leçon</span>
                    <ChevronRightIcon className="size-4" />
                  </Link>

                  <Link
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
                    href="/quizzly/apprentissage"
                  >
                    <span>Explorer le parcours</span>
                  </Link>
                </div>
              </div>
            </div>

            {/* Barre de progression / Fil d'étapes */}
            <div className="mt-8 border-t border-blue-100/80 pt-6">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Votre progression récente
                </span>
                <Link
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                  href="/quizzly/apprentissage"
                >
                  <span>Voir tout</span>
                  <ChevronRightIcon className="size-3" />
                </Link>
              </div>

              {/* Ligne des nœuds */}
              <div className="no-scrollbar flex snap-x snap-mandatory items-center overflow-x-auto px-2 py-4">
                {progressionNodes.map((node, idx) => (
                  <div
                    className={cn(
                      "flex items-center",
                      idx < progressionNodes.length - 1 ? "flex-1" : "shrink-0"
                    )}
                    key={node.id}
                  >
                    <div className="flex flex-col items-center">
                      <div
                        className={cn(
                          "flex size-10 shrink-0 items-center justify-center rounded-full text-xs font-medium transition-all",
                          node.status === "completed" &&
                            "border border-blue-600 bg-blue-600 text-white",
                          node.status === "current" &&
                            "border-2 border-blue-500 bg-blue-100 text-blue-700 ring-4 ring-blue-500/15 q-float",
                          node.status === "locked" &&
                            "border border-slate-200 bg-slate-100 text-slate-400"
                        )}
                        title={node.title}
                      >
                        {node.status === "completed" ? (
                          <CheckIcon className="size-4" />
                        ) : node.status === "current" ? (
                          <BookOpenIcon className="size-4" />
                        ) : (
                          <LockIcon className="size-3.5" />
                        )}
                      </div>
                    </div>
                    {idx < progressionNodes.length - 1 && (
                      <div
                        className={cn(
                          "mx-1.5 h-1 min-w-2 flex-1 rounded-full",
                          node.status === "completed"
                            ? "bg-blue-600"
                            : "bg-slate-200"
                        )}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Section 3 Statistiques clés */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {/* Stat 1: Total XP */}
            <div className="flex items-center gap-4 rounded-2xl border border-blue-100/90 bg-white p-4 shadow-xs transition-colors sm:p-5">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-500">
                <ZapIcon className="size-5 fill-amber-500/20" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-500">Total XP</p>
                <p className="truncate text-2xl font-semibold tabular-nums text-slate-900">
                  {data?.xp ?? 0}
                </p>
                <p
                  className={cn(
                    "truncate text-[11px] font-medium",
                    xpSemaine.actif ? "text-amber-600" : "text-slate-500"
                  )}
                >
                  {xpSemaine.libelle}
                </p>
              </div>
            </div>

            {/* Stat 2: Niveau & Palier */}
            <div className="flex items-center gap-4 rounded-2xl border border-blue-100/90 bg-white p-4 shadow-xs transition-colors sm:p-5">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600">
                <GraduationCapIcon className="size-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-slate-500">Niveau</p>
                  <span className="text-xs font-medium text-blue-600">
                    Niv. {data?.niveau ?? 1}
                  </span>
                </div>
                <p className="truncate text-2xl font-semibold tabular-nums text-slate-900">
                  {data?.xpDansPalier ?? 0}{" "}
                  <span className="text-xs font-medium text-slate-400">
                    / {data?.xpPalier ?? 100}
                  </span>
                </p>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-blue-600"
                    style={{
                      width: `${Math.min(100, Math.max(5, ((data?.xpDansPalier ?? 0) / (data?.xpPalier || 100)) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Stat 3: Série & Record */}
            <div className="flex items-center gap-4 rounded-2xl border border-blue-100/90 bg-white p-4 shadow-xs transition-colors sm:p-5">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-orange-500/10 text-orange-500">
                <FlameIcon className="size-5 fill-orange-500/20" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-500">
                  Série active
                </p>
                <p className="truncate text-2xl font-semibold tabular-nums text-slate-900">
                  {data?.streakCount ?? 0}{" "}
                  <span className="text-xs font-medium text-slate-500">
                    {(data?.streakCount ?? 0) > 1 ? "jours" : "jour"}
                  </span>
                </p>
                <p className="truncate text-[11px] font-medium text-slate-500">
                  Record : {data?.streakBest ?? 0}{" "}
                  {(data?.streakBest ?? 0) > 1 ? "jours" : "jour"}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Colonne Latérale / Widgets Droite (4/12) */}
        <div className="flex flex-col gap-5 lg:col-span-4">
          {/* Widget 1: Semaine de Série en cours */}
          <div className="relative overflow-hidden rounded-2xl border border-blue-100/90 bg-white p-5 shadow-xs">
            {/* Flamme décorative transparente d'arrière-plan */}
            <div className="pointer-events-none absolute -right-4 -bottom-4 opacity-5">
              <FlameIcon className="size-36 text-orange-500 fill-orange-500" />
            </div>

            <div className="relative z-10 flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex size-8 items-center justify-center rounded-xl bg-orange-500/10 text-orange-500">
                    <FlameIcon className="size-4.5" />
                  </div>
                  <h2 className="text-sm font-medium text-slate-900">
                    Série en cours
                  </h2>
                </div>
                <Link
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-blue-600"
                  href="/quizzly/quetes"
                >
                  <span>Détails</span>
                  <ChevronRightIcon className="size-3" />
                </Link>
              </div>

              <div className="flex items-baseline gap-2">
                <span className="text-4xl font-semibold tabular-nums text-orange-500">
                  {streakCount}
                </span>
                <span className="text-sm font-normal text-slate-600">
                  {streakCount > 1 ? "jours d'affilée" : "jour d'affilée"}
                </span>
              </div>

              {/* Jauge des 7 jours de la semaine */}
              <div className="flex items-center justify-between gap-1.5 rounded-2xl bg-slate-50 p-2.5">
                {joursSemaine.map((jour, index) => {
                  const estAujourdhui = index === aujourdhuiIndex;
                  const dateJour = new Date(
                    Date.now() + (index - aujourdhuiIndex) * 86_400_000
                  );
                  const dateJourStr = jourParis(dateJour);
                  const valide = estJourSerieValide(
                    dateJourStr,
                    streakCount,
                    data?.streakLastDay
                  );

                  return (
                    <div
                      className="flex flex-col items-center gap-1.5"
                      key={jour}
                    >
                      <span className="text-[10px] font-medium text-slate-400">
                        {jour}
                      </span>
                      <div
                        className={cn(
                          "flex size-7 items-center justify-center rounded-full text-xs transition-all",
                          valide && "bg-orange-500 text-white font-medium",
                          !valide &&
                            estAujourdhui &&
                            "border-2 border-orange-400 bg-orange-50 text-orange-600",
                          !valide &&
                            !estAujourdhui &&
                            "bg-slate-200/80 text-slate-400"
                        )}
                      >
                        {valide ? (
                          <CheckIcon className="size-3.5" />
                        ) : estAujourdhui ? (
                          <span className="size-1.5 rounded-full bg-orange-500" />
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              {data?.streakFreezes ? (
                <p className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-600">
                  <ShieldIcon className="size-3.5 shrink-0" />
                  <span>
                    {data.streakFreezes} gel{data.streakFreezes > 1 ? "s" : ""}{" "}
                    de série actif{data.streakFreezes > 1 ? "s" : ""}
                  </span>
                </p>
              ) : null}
            </div>
          </div>

          {/* Widget 2: Récompense quotidienne */}
          <div className="rounded-2xl border border-blue-100/90 bg-linear-to-br from-blue-50/50 to-white p-5 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
                <GiftIcon className="size-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-medium text-slate-900">
                  Récompense quotidienne
                </h2>
                <p className="truncate text-xs text-slate-500">
                  {data?.dailyGiftClaimed
                    ? "Déjà récupérée aujourd'hui !"
                    : "Votre cadeau du jour est disponible"}
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600">
                <GemIcon className="size-3.5 shrink-0" />
                <span>+5 Gemmes</span>
              </span>

              <Button
                className={cn(
                  "min-h-10 rounded-full px-4 text-xs font-medium sm:min-h-9",
                  data?.dailyGiftClaimed
                    ? "cursor-not-allowed bg-slate-100 text-slate-400"
                    : "bg-blue-600 text-white hover:bg-blue-500"
                )}
                disabled={Boolean(
                  data?.dailyGiftClaimed || recuperationEnCours
                )}
                onClick={recupererCadeau}
                size="sm"
                type="button"
                variant={data?.dailyGiftClaimed ? "soft" : "solid"}
              >
                {recuperationEnCours ? (
                  "Récupération…"
                ) : data?.dailyGiftClaimed ? (
                  <span className="inline-flex items-center gap-1">
                    <CheckIcon className="size-3.5" />
                    Récupéré
                  </span>
                ) : (
                  "Récupérer"
                )}
              </Button>
            </div>
          </div>

          {/* Widget 3: Ligue actuelle et Prochain Quiz */}
          <div className="rounded-2xl border border-blue-100/90 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex size-8 items-center justify-center rounded-xl bg-amber-500/10 text-amber-500">
                  <TrophyIcon className="size-4.5" />
                </div>
                <h2 className="text-sm font-medium text-slate-900">
                  Ligue actuelle
                </h2>
              </div>
              <Link
                className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-500 hover:text-blue-600"
                href="/quizzly/ligues"
              >
                <span>Classement</span>
                <ChevronRightIcon className="size-3" />
              </Link>
            </div>

            <div className="mt-4 flex items-center gap-4 rounded-2xl bg-slate-50 p-3.5">
              <div className="relative shrink-0">
                {data?.league ? (
                  <IconeLigue className="size-11" league={data.league as any} />
                ) : (
                  <ShieldIcon className="size-11 text-slate-400" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-base font-semibold text-slate-900">
                  Ligue {data?.league ? nomLigue(data.league as any) : "Bronze"}
                </p>
                <p className="text-xs font-medium text-blue-600">
                  {texteXpSemaineLigue(data?.weeklyXp ?? 0)}
                </p>
              </div>
            </div>

            {/* Prochain Quiz Card */}
            {prochainQuiz ? (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Prochain quiz recommandé
                </p>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <IconeMatiere
                        className="size-3.5"
                        id={prochainQuiz.subjectId}
                      />
                      <span className="truncate text-xs font-medium text-slate-600">
                        {prochainQuiz.subjectLabel}
                      </span>
                    </div>
                    <p className="truncate text-sm font-medium text-slate-900">
                      {prochainQuiz.title}
                    </p>
                  </div>

                  <Link
                    className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500 active:scale-95 sm:min-h-8"
                    href={`/quizzly/quiz/${prochainQuiz.id}`}
                  >
                    <span>Lancer</span>
                    <PlayIcon className="size-3 fill-current" />
                  </Link>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
