"use client";

import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  GraduationCapIcon,
  LockIcon,
  SparklesIcon,
} from "@mdevs/icons";
import { Spinner } from "@mdevs/ui/primitives";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { useResumeQuizzly } from "@/components/quizzly/shell";
import { MentionIa } from "@/components/quizzly/signalement";
import { IconeMatiere } from "@/components/quizzly/subject-icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { libelleAnnee, type SchoolYear } from "@/lib/quizzly/program";
import { cn, fetcher } from "@/lib/utils";

type QuizNode = {
  id: string;
  passed: boolean;
  title: string;
  unlocked: boolean;
};

type Parcours = {
  recommendation?: {
    masteryPercent: number;
    quizId: string;
    reason: string;
    subjectId: string;
    subjectLabel: string;
    title: string;
  } | null;
  schoolYear: SchoolYear;
  subjects: {
    chapters: {
      id: string;
      masteryPercent?: number;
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
  yearChosen: boolean;
  years: SchoolYear[];
};

function MenuDeroulantClasse({
  desactive,
  onChoisir,
  options,
  valeur,
}: {
  desactive?: boolean;
  onChoisir: (id: string) => void;
  options: { id: string; label: string }[];
  valeur: string;
}) {
  const actif = options.find((option) => option.id === valeur);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground shadow-xs transition-colors hover:border-q-level/60 hover:bg-q-level/5 sm:min-h-9"
        disabled={desactive}
        type="button"
      >
        <span className="flex items-center gap-2 truncate">
          <GraduationCapIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">
            {actif?.label ?? "Choisir la classe"}
          </span>
        </span>
        <ChevronDownIcon className="size-3.5 text-muted-foreground shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-80 w-56 rounded-xl p-1 border-border">
        {options.map((option) => (
          <DropdownMenuItem
            className={cn(
              "cursor-pointer rounded-lg px-3 py-2 text-xs font-medium",
              option.id === valeur && "bg-q-level/15 text-q-level"
            )}
            key={option.id}
            onSelect={() => onChoisir(option.id)}
          >
            {option.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

async function envoyer(url: string, body: unknown) {
  const reponse = await fetch(url, {
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
    method: "PUT",
  });
  const corps = (await reponse.json().catch(() => null)) as {
    message?: string;
  } | null;
  if (!reponse.ok) {
    throw new Error(corps?.message || "La requête a échoué.");
  }
}

export function ParcoursQuizzly() {
  const resume = useResumeQuizzly();
  const [anneeDemandee, setAnneeDemandee] = useState<string | null>(null);
  const annee = anneeDemandee ?? resume.data?.schoolYear;
  const { data, error, isLoading, mutate } = useSWR<Parcours>(
    annee ? `/api/quizzly/parcours?year=${annee}` : null,
    fetcher
  );
  const [matiereId, setMatiereId] = useState<string | null>(null);
  const [enregistrement, setEnregistrement] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function choisir(year: SchoolYear) {
    setEnregistrement(true);
    setMessage(null);
    try {
      await envoyer("/api/quizzly/profil", { schoolYear: year });
      setAnneeDemandee(year);
      await resume.mutate();
      await mutate();
    } catch (erreur) {
      setMessage(
        erreur instanceof Error
          ? erreur.message
          : "Impossible d'enregistrer l'année."
      );
    } finally {
      setEnregistrement(false);
    }
  }

  if (resume.isLoading || isLoading) {
    return (
      <div className="flex h-64 items-center justify-center p-8 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <Spinner label="Chargement du parcours" />
          <span>Chargement du parcours…</span>
        </div>
      </div>
    );
  }

  if (error || resume.error) {
    return (
      <div className="mx-auto max-w-md p-8 text-center text-sm text-destructive">
        Le parcours n'a pas pu être chargé.
      </div>
    );
  }

  if (!data) {
    return null;
  }

  if (!data.yearChosen) {
    return (
      <section className="mx-auto flex max-w-md flex-col gap-4 p-6">
        <div className="surface-quizzly-card flex flex-col gap-4 text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-3xl bg-q-level/15 text-q-level">
            <SparklesIcon className="size-7" />
          </div>
          <h1 className="text-xl font-semibold text-foreground">
            Quelle est votre classe ?
          </h1>
          <p className="text-xs text-muted-foreground">
            Le parcours s'adapte à votre niveau scolaire. Vous pourrez changer à
            tout moment dans les réglages.
          </p>
          <MenuDeroulantClasse
            desactive={enregistrement}
            onChoisir={(id) => choisir(id as SchoolYear)}
            options={data.years.map((year) => ({
              id: year,
              label: libelleAnnee(year),
            }))}
            valeur=""
          />
          {message ? (
            <p className="text-xs text-destructive">{message}</p>
          ) : null}
        </div>
      </section>
    );
  }

  const matiere =
    data.subjects.find((entree) => entree.id === matiereId) ?? data.subjects[0];

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Barre compacte mobile pour la classe et le rail de matières */}
      <div className="sticky top-0 z-20 -mx-4 -mt-4 mb-2 flex items-center gap-2 border-b border-border bg-background/95 px-4 py-2.5 backdrop-blur-md sm:hidden">
        <div className="w-36 shrink-0">
          <MenuDeroulantClasse
            onChoisir={(id) => {
              setAnneeDemandee(id);
              setMatiereId(null);
            }}
            options={data.years.map((year) => ({
              id: year,
              label: libelleAnnee(year),
            }))}
            valeur={data.year}
          />
        </div>
        {data.subjects.length > 0 && (
          <nav
            aria-label="Matières (mobile)"
            className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5"
          >
            {data.subjects.map((entree) => (
              <button
                className={cn(
                  "inline-flex min-h-10 shrink-0 touch-manipulation items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                  entree.id === matiere?.id
                    ? "bg-q-level text-q-on"
                    : "bg-muted text-muted-foreground hover:bg-muted/80"
                )}
                key={entree.id}
                onClick={() => setMatiereId(entree.id)}
                type="button"
              >
                <IconeMatiere className="size-3.5" id={entree.id} />
                <span>{entree.label}</span>
              </button>
            ))}
          </nav>
        )}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Volet Latéral des Matières (Desktop - 3.5 / 12) */}
        <aside className="surface-quizzly-card sticky top-6 hidden max-h-[calc(100dvh-6rem)] shrink-0 flex-col gap-4 overflow-y-auto p-4 sm:flex lg:col-span-3">
          <div>
            <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Ma classe
            </span>
            <MenuDeroulantClasse
              onChoisir={(id) => {
                setAnneeDemandee(id);
                setMatiereId(null);
              }}
              options={data.years.map((year) => ({
                id: year,
                label: libelleAnnee(year),
              }))}
              valeur={data.year}
            />
          </div>

          <div className="border-t border-border pt-3">
            <span className="mb-2 block text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Matières au programme
            </span>
            <nav aria-label="Matières" className="flex flex-col gap-1">
              {data.subjects.map((entree) => {
                const actif = entree.id === matiere?.id;
                return (
                  <button
                    className={cn(
                      "group flex items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors",
                      actif
                        ? "bg-q-level/15 text-q-level ring-1 ring-q-level/30"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    )}
                    key={entree.id}
                    onClick={() => setMatiereId(entree.id)}
                    type="button"
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <IconeMatiere className="size-4" id={entree.id} />
                      <span className="truncate">{entree.label}</span>
                    </div>
                    {actif && (
                      <ChevronRightIcon className="size-3.5 shrink-0 text-q-level" />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        {/* Espace Central d'Apprentissage (9 / 12) */}
        <main className="flex min-w-0 flex-1 flex-col gap-6 lg:col-span-9">
          {data.recommendation && (
            <div className="surface-card flex flex-wrap items-center justify-between gap-4 border-info/30 bg-info/5">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-info">
                  Parcours adaptatif · Prochaine leçon conseillée
                </p>
                <p className="truncate text-sm font-semibold text-foreground">
                  {data.recommendation.subjectLabel} —{" "}
                  {data.recommendation.title}
                </p>
                <p className="text-xs text-muted-foreground">
                  {data.recommendation.reason}
                </p>
              </div>
              <Link
                className="chip"
                data-active="true"
                href={`/quizzly/quiz/${data.recommendation.quizId}`}
              >
                Commencer
              </Link>
            </div>
          )}
          {data.subjects.length === 0 ? (
            <div className="surface-quizzly-card p-6 text-center text-sm text-muted-foreground">
              Aucun chapitre n'est encore disponible pour cette classe.
            </div>
          ) : (
            matiere?.chapters.map((chapitre, chapIndex) => (
              <section
                className="surface-quizzly-card relative overflow-hidden p-6 sm:p-8"
                key={chapitre.id}
              >
                {/* En-tête du Chapitre */}
                <div className="flex flex-col justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-center">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2 text-xs font-medium text-q-level">
                      <span>{matiere.label}</span>
                      <span>›</span>
                      <span>Chapitre {chapIndex + 1}</span>
                      {typeof chapitre.masteryPercent === "number" && (
                        <span className="rounded-full bg-q-level/15 px-2 py-0.5 text-[10px] font-semibold text-q-level">
                          Maîtrise {chapitre.masteryPercent} %
                        </span>
                      )}
                    </div>
                    <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                      {chapitre.title}
                    </h1>
                  </div>

                  {/* Mascotte May décorative en haut à droite */}
                  <div className="q-float relative hidden size-20 shrink-0 sm:block">
                    <Image
                      alt="May"
                      className="object-contain"
                      fill
                      priority={chapIndex === 0}
                      sizes="80px"
                      src="/may/avatar-192.webp"
                    />
                  </div>
                </div>

                {/* Unités du chapitre avec chemin ondulé/horizontal */}
                <div className="mt-8 flex flex-col gap-10">
                  {chapitre.units.map((unite) => {
                    const courant = unite.quizzes.find(
                      (quiz) => quiz.unlocked && !quiz.passed
                    );

                    return (
                      <div className="flex flex-col gap-4" key={unite.id}>
                        <h2 className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
                          {unite.title}
                        </h2>

                        {/* Chemin horizontal serpentin avec ligne pointillée */}
                        <div className="relative py-4">
                          <ol className="flex flex-wrap items-start justify-start gap-6 sm:gap-10">
                            {unite.quizzes.map((quiz, quizIdx) => {
                              const estCourant = quiz.id === courant?.id;

                              return (
                                <li
                                  className="group relative flex w-24 flex-col items-center text-center sm:w-[100px]"
                                  key={quiz.id}
                                >
                                  {quiz.unlocked ? (
                                    <Link
                                      className={cn(
                                        "relative flex size-16 items-center justify-center rounded-full text-base font-semibold transition-all shadow-xs",
                                        quiz.passed
                                          ? "border border-success bg-success text-q-on hover:scale-105"
                                          : estCourant
                                            ? "border-2 border-q-level bg-q-level text-q-on ring-4 ring-q-level/15 q-float hover:scale-105"
                                            : "border border-q-level/70 bg-q-level/90 text-q-on hover:scale-105"
                                      )}
                                      href={`/quizzly/quiz/${quiz.id}`}
                                      title={quiz.title}
                                    >
                                      {/* Étoiles décoratives pour le quiz en cours */}
                                      {estCourant && (
                                        <div className="absolute -top-1 -right-1 text-warning">
                                          <SparklesIcon className="size-4" />
                                        </div>
                                      )}

                                      {quiz.passed ? (
                                        <CheckIcon className="size-6" />
                                      ) : (
                                        <span>{quizIdx + 1}</span>
                                      )}
                                    </Link>
                                  ) : (
                                    <div
                                      className="flex size-16 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground"
                                      title={quiz.title}
                                    >
                                      <LockIcon className="size-5" />
                                    </div>
                                  )}

                                  {/* Titre de l'étape sous le nœud */}
                                  <span className="mt-2.5 line-clamp-2 text-[11px] font-medium leading-tight text-foreground group-hover:text-q-level">
                                    {quiz.title}
                                  </span>
                                </li>
                              );
                            })}
                          </ol>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-6 border-t border-border pt-4">
                  <MentionIa />
                </div>
              </section>
            ))
          )}
        </main>
      </div>
    </div>
  );
}
