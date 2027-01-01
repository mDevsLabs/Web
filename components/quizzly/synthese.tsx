"use client";

import {
  ArrowRightIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  GraduationCapIcon,
  LightbulbIcon,
  SearchIcon,
  SparklesIcon,
  TriangleAlertIcon,
  XIcon,
} from "@mdevs/icons";
import { Badge, Button, Input } from "@mdevs/ui/primitives";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useResumeQuizzly } from "@/components/quizzly/shell";
import { IconeMatiere } from "@/components/quizzly/subject-icon";
import { PROGRAM, SCHOOL_YEARS, type SchoolYear } from "@/lib/quizzly/program";
import { FICHES_SYNTHESE } from "@/lib/quizzly/synthese-data";
import { cn } from "@/lib/utils";

const NIVEAUX = [
  { id: "tous", label: "Tous niveaux" },
  { id: "6e", label: "6e" },
  { id: "5e", label: "5e" },
  { id: "4e", label: "4e" },
  { id: "3e", label: "3e" },
  { id: "2nde", label: "2nde" },
  { id: "1ere", label: "1ère" },
  { id: "terminale", label: "Terminale" },
];

export function SyntheseQuizzly() {
  const resume = useResumeQuizzly();
  const niveauCompte = resume.data?.schoolYear;

  const [niveauSelectionne, setNiveauSelectionne] = useState<string>("tous");
  const [filtreManuel, setFiltreManuel] = useState(false);
  const [matiereSelectionnee, setMatiereSelectionnee] =
    useState<string>("toutes");
  const [recherche, setRecherche] = useState("");
  const [ficheOuverte, setFicheOuverte] = useState<string | null>(null);

  useEffect(() => {
    if (!filtreManuel && niveauCompte && niveauSelectionne === "tous") {
      setNiveauSelectionne(niveauCompte);
    }
  }, [filtreManuel, niveauCompte, niveauSelectionne]);

  const matieresDisponibles = useMemo(() => {
    const map = new Map<string, string>();
    const annees =
      niveauSelectionne !== "tous" &&
      (SCHOOL_YEARS as readonly string[]).includes(niveauSelectionne)
        ? [niveauSelectionne as SchoolYear]
        : SCHOOL_YEARS;
    for (const annee of annees) {
      for (const spec of PROGRAM[annee] ?? []) {
        if (!map.has(spec.id)) {
          map.set(spec.id, spec.label);
        }
      }
    }
    return [
      { id: "toutes", label: "Toutes matières" },
      ...[...map.entries()].map(([id, label]) => ({ id, label })),
    ];
  }, [niveauSelectionne]);

  useEffect(() => {
    if (
      matiereSelectionnee !== "toutes" &&
      !matieresDisponibles.some((m) => m.id === matiereSelectionnee)
    ) {
      setMatiereSelectionnee("toutes");
    }
  }, [matiereSelectionnee, matieresDisponibles]);

  const fichesFiltrees = useMemo(
    () =>
      FICHES_SYNTHESE.filter((fiche) => {
        if (
          niveauSelectionne !== "tous" &&
          !fiche.schoolYears.includes(niveauSelectionne)
        ) {
          return false;
        }
        if (
          matiereSelectionnee !== "toutes" &&
          fiche.subjectId !== matiereSelectionnee
        ) {
          return false;
        }
        if (recherche.trim()) {
          const query = recherche.toLowerCase().trim();
          const matchTitle = fiche.title.toLowerCase().includes(query);
          const matchSummary = fiche.summary.toLowerCase().includes(query);
          const matchKeyPoints = fiche.keyPoints.some((p) =>
            p.toLowerCase().includes(query)
          );
          const matchFormula = fiche.formulaOrRule
            ?.toLowerCase()
            .includes(query);
          const matchSubject = fiche.subjectLabel.toLowerCase().includes(query);
          return (
            matchTitle ||
            matchSummary ||
            matchKeyPoints ||
            matchFormula ||
            matchSubject
          );
        }
        return true;
      }),
    [niveauSelectionne, matiereSelectionnee, recherche]
  );

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* En-tête de section */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 text-q-level">
          <GraduationCapIcon className="size-5" />
          <span className="text-xs font-extrabold uppercase tracking-wider">
            Espace Révision & Synthèse
          </span>
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
          Fiches de Synthèse & Essentiels du Cours
        </h1>
        <p className="max-w-3xl text-sm font-medium text-muted-foreground">
          Révisez les notions clés, les formules incontournables et les règles
          d'or pour vos devoirs et examens.
        </p>
      </div>

      {/* Barre de Recherche Moderne */}
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="h-auto w-full rounded-2xl border-border bg-card py-3.5 pr-11 pl-12 text-sm font-normal text-foreground placeholder:text-muted-foreground focus:border-q-level"
          onChange={(e) => setRecherche(e.target.value)}
          placeholder="Rechercher une notion, théorème, formule, règle de grammaire…"
          type="text"
          value={recherche}
        />
        {recherche && (
          <Button
            aria-label="Effacer la recherche"
            className="absolute top-1/2 right-2 size-9 -translate-y-1/2 rounded-full p-0 text-muted-foreground hover:text-foreground"
            onClick={() => setRecherche("")}
            size="sm"
            type="button"
            variant="ghost"
          >
            <XIcon className="size-4" />
          </Button>
        )}
      </div>

      {/* Barre des Filtres (Niveau scolaire & Matière) */}
      <div className="flex flex-col gap-3">
        {/* Niveaux scolaires */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-24 text-xs font-medium text-muted-foreground">
            Niveau scolaire :
          </span>
          <div className="flex flex-wrap gap-1.5">
            {NIVEAUX.map((niv) => {
              const actif = niveauSelectionne === niv.id;
              return (
                <button
                  className={cn(
                    "min-h-11 cursor-pointer touch-manipulation rounded-full px-3.5 py-1 text-xs font-medium transition-colors sm:min-h-8",
                    actif
                      ? "bg-q-level text-q-on"
                      : "border border-border bg-card text-muted-foreground hover:bg-muted"
                  )}
                  key={niv.id}
                  onClick={() => {
                    setFiltreManuel(true);
                    setNiveauSelectionne(niv.id);
                  }}
                  type="button"
                >
                  {niv.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Matières */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-24 text-xs font-medium text-muted-foreground">
            Matière :
          </span>
          <div className="flex flex-wrap gap-1.5">
            {matieresDisponibles.map((mat) => {
              const actif = matiereSelectionnee === mat.id;
              return (
                <button
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer touch-manipulation items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium transition-colors sm:min-h-8",
                    actif
                      ? "bg-q-level text-q-on"
                      : "border border-border bg-card text-muted-foreground hover:bg-muted"
                  )}
                  key={mat.id}
                  onClick={() => setMatiereSelectionnee(mat.id)}
                  type="button"
                >
                  {mat.id !== "toutes" && (
                    <IconeMatiere className="size-3.5" id={mat.id} />
                  )}
                  <span>{mat.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Liste des Fiches de Synthèse */}
      <div className="mt-2 flex flex-col gap-4">
        {fichesFiltrees.length === 0 ? (
          <div className="surface-quizzly-card p-12 text-center">
            <p className="text-base font-medium text-foreground">
              Aucune fiche ne correspond à votre recherche.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Essayez d'ajuster les filtres de niveau ou de matière.
            </p>
          </div>
        ) : (
          fichesFiltrees.map((fiche) => {
            const ouverte = ficheOuverte === fiche.id;

            return (
              <div
                className="surface-quizzly-card group flex flex-col gap-4 p-5 sm:p-6 transition-colors hover:border-q-level/40"
                key={fiche.id}
              >
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                  <div className="flex flex-1 flex-col gap-2">
                    {/* Badges matière & classes */}
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        className="inline-flex items-center gap-1.5 bg-q-level/10 text-q-level"
                        tone="accent"
                      >
                        <IconeMatiere
                          className="size-3.5"
                          id={fiche.subjectId}
                        />
                        <span>{fiche.subjectLabel}</span>
                      </Badge>

                      {fiche.schoolYears.map((annee) => (
                        <Badge
                          className="text-[11px]"
                          key={annee}
                          tone="neutral"
                        >
                          {annee}
                        </Badge>
                      ))}
                    </div>

                    <h2 className="text-lg font-semibold text-foreground">
                      {fiche.title}
                    </h2>
                    <p className="text-xs font-normal text-muted-foreground">
                      {fiche.summary}
                    </p>
                  </div>

                  {/* Formule clé / Règle d'or mise en valeur */}
                  {fiche.formulaOrRule && (
                    <div className="rounded-2xl border border-q-level/25 bg-q-level/10 p-3 sm:p-4 text-left lg:max-w-md shrink-0">
                      <span className="text-[10px] font-medium uppercase tracking-wider text-q-level">
                        Règle d'or / Formule clé
                      </span>
                      <p className="mt-1 font-mono text-xs sm:text-sm font-medium text-foreground">
                        {fiche.formulaOrRule}
                      </p>
                    </div>
                  )}

                  {/* Bouton Consulter / Replier */}
                  <div className="shrink-0">
                    <Button
                      className="min-h-11 rounded-full bg-q-level px-5 text-xs font-medium text-q-on hover:opacity-90 sm:min-h-9"
                      onClick={() => setFicheOuverte(ouverte ? null : fiche.id)}
                      size="sm"
                      type="button"
                      variant="solid"
                    >
                      <span>{ouverte ? "Masquer" : "Consulter la fiche"}</span>
                      {ouverte ? (
                        <ChevronDownIcon className="size-3.5 rotate-180 transition-transform" />
                      ) : (
                        <ArrowRightIcon className="size-3.5" />
                      )}
                    </Button>
                  </div>
                </div>

                {/* Contenu Déplié de la Fiche */}
                {ouverte && (
                  <div className="mt-4 flex flex-col gap-5 border-t border-border pt-5">
                    {/* Points clés */}
                    <div>
                      <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        Ce qu'il faut retenir absolument :
                      </h3>
                      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {fiche.keyPoints.map((point) => (
                          <li
                            className="flex items-start gap-2.5 rounded-xl bg-muted/60 p-3 text-xs font-normal text-foreground"
                            key={point}
                          >
                            <span className="flex size-4.5 shrink-0 items-center justify-center rounded-full bg-q-level text-q-on">
                              <CheckIcon className="size-3" />
                            </span>
                            <span>{point}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Pièges fréquents & Mnémonique */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {fiche.commonMistakes.length > 0 && (
                        <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4">
                          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-destructive">
                            <TriangleAlertIcon className="size-4" />
                            <span>Pièges fréquents à éviter :</span>
                          </div>
                          <ul className="flex flex-col gap-1.5">
                            {fiche.commonMistakes.map((erreur) => (
                              <li
                                className="text-xs font-normal text-foreground"
                                key={erreur}
                              >
                                • {erreur}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {fiche.mnemonic && (
                        <div className="rounded-2xl border border-warning/30 bg-warning/10 p-4">
                          <div className="mb-1.5 flex items-center gap-2 text-xs font-medium text-warning">
                            <LightbulbIcon className="size-4" />
                            <span>Astuce mnémonique :</span>
                          </div>
                          <p className="text-xs font-medium text-foreground">
                            {fiche.mnemonic}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Passerelle directe vers le Coach mAI avec le contexte */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-q-level/10 p-4">
                      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                        <BotIcon className="size-4 text-q-level" />
                        <span>
                          Une question ou un exercice sur ce chapitre ?
                        </span>
                      </div>
                      <Link
                        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full bg-q-level px-4 py-2 text-xs font-medium text-q-on hover:opacity-90 sm:min-h-8"
                        href={`/quizzly/coach?sheet=${encodeURIComponent(fiche.id)}&subject=${encodeURIComponent(fiche.subjectId)}&title=${encodeURIComponent(fiche.title)}`}
                      >
                        <SparklesIcon className="size-3.5" />
                        <span>Réviser cette notion avec May</span>
                      </Link>
                      {fiche.chapterFile && (
                        <Link
                          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted sm:min-h-8"
                          href={`/quizzly/quiz/${
                            niveauSelectionne !== "tous" &&
                            fiche.schoolYears.includes(niveauSelectionne)
                              ? niveauSelectionne
                              : niveauCompte &&
                                  fiche.schoolYears.includes(niveauCompte)
                                ? niveauCompte
                                : (fiche.schoolYears[0] ?? "6e")
                          }/${fiche.subjectId}/${fiche.chapterFile}/u1/q01`}
                        >
                          <span>Quiz du chapitre</span>
                          <ArrowRightIcon className="size-3.5" />
                        </Link>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
