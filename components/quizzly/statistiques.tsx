"use client";

import useSWR from "swr";
import type { ResumeClient } from "@/components/quizzly/shell";
import type { SuccesVue } from "@/lib/quizzly/achievements";
import { couleurMatiere } from "@/lib/quizzly/palette";
import type { StatistiquesQuizzly as StatistiquesQuizzlyDonnees } from "@/lib/quizzly/statistics";
import { libelleSemaine, maxActivite } from "@/lib/quizzly/statistics";
import { cn, fetcher } from "@/lib/utils";

export type ReponseStatistiques = {
  resume: ResumeClient;
  statistiques: StatistiquesQuizzlyDonnees;
  succes: SuccesVue[];
};

const URL_STATISTIQUES = "/api/quizzly/statistiques";

/** Ne déclenche la requête qu'à l'ouverture de l'onglet ou de la carte. */
export function useStatistiquesQuizzly(actif = true) {
  return useSWR<ReponseStatistiques>(actif ? URL_STATISTIQUES : null, fetcher, {
    revalidateOnFocus: false,
  });
}

function CarteKpi({
  label,
  valeur,
  detail,
}: {
  detail?: string;
  label: string;
  valeur: string | number;
}) {
  return (
    <li className="surface-card flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-2xl font-semibold tabular-nums">{valeur}</span>
      {detail ? (
        <span className="text-[11px] text-muted-foreground">{detail}</span>
      ) : null}
    </li>
  );
}

export function StatistiquesQuizzly() {
  const { data, error, isLoading } = useStatistiquesQuizzly();
  if (isLoading) {
    return (
      <p className="p-6 text-sm text-muted-foreground">
        Calcul des statistiques…
      </p>
    );
  }
  if (error || !data) {
    return (
      <p className="p-6 text-sm text-destructive">
        Les statistiques n'ont pas pu être chargées.
      </p>
    );
  }
  const { statistiques, succes } = data;
  const kpis = statistiques.kpis;
  const records = statistiques.records;
  const maximum = maxActivite(statistiques.activite);
  const debloques = succes.filter((entree) => entree.debloque).length;

  return (
    <div className="flex flex-col gap-4">
      <ul className="grid grid-cols-2 gap-3">
        <CarteKpi label="Quiz tentés" valeur={kpis.quizTentes} />
        <CarteKpi
          detail={
            kpis.quizTentes > 0
              ? `${Math.round((kpis.quizReussis / kpis.quizTentes) * 100)} % des tentatives`
              : undefined
          }
          label="Quiz réussis"
          valeur={kpis.quizReussis}
        />
        <CarteKpi label="Précision" valeur={`${kpis.precision} %`} />
        <CarteKpi
          detail={`sur ${kpis.totalReponses}`}
          label="Bonnes réponses"
          valeur={kpis.bonnesReponses}
        />
        <CarteKpi label="Quiz parfaits" valeur={kpis.parfaits} />
        <CarteKpi
          detail="débloqués"
          label="Succès"
          valeur={`${debloques}/${succes.length}`}
        />
      </ul>

      <section className="surface-card flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold">Précision globale</h2>
          <span className="text-sm font-semibold tabular-nums text-q-level">
            {kpis.precision} %
          </span>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-q-level transition-all"
            style={{ width: `${Math.max(2, kpis.precision)}%` }}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Sur la dernière tentative de chaque quiz : {kpis.bonnesReponses}{" "}
          bonnes réponses sur {kpis.totalReponses}. Les quiz parfaits comptent
          pour {kpis.parfaits}.
        </p>
      </section>

      <section className="surface-card flex flex-col gap-3">
        <h2 className="text-sm font-semibold">Par matière</h2>
        {statistiques.matieres.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aucun quiz terminé pour le moment.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {statistiques.matieres.map((matiere) => (
              <li className="flex flex-col gap-1.5" key={matiere.id}>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="truncate font-medium">{matiere.label}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {matiere.quizReussis}/{matiere.quizTentes} ·{" "}
                    {matiere.precision} %
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full"
                    style={{
                      backgroundColor: couleurMatiere(matiere.id),
                      width: `${Math.max(2, matiere.precision)}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="surface-card flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold">
            Activité · 28 derniers jours
          </h2>
          <span className="text-xs text-muted-foreground">
            {statistiques.activite.reduce(
              (total, jour) => total + jour.quiz,
              0
            )}{" "}
            quiz
          </span>
        </div>
        <div className="flex h-28 items-end gap-1">
          {statistiques.activite.map((jour) => (
            <div
              className="group flex h-full flex-1 items-end"
              key={jour.jour}
              title={`${jour.label} · ${jour.quiz} quiz · ${jour.bonnesReponses} bonnes réponses`}
            >
              <div
                className={cn(
                  "w-full rounded-t-sm transition-all",
                  jour.quiz > 0 ? "bg-q-level" : "bg-muted"
                )}
                style={{
                  height: `${Math.max(4, (jour.bonnesReponses / maximum) * 100)}%`,
                  opacity: jour.quiz > 0 ? 1 : 0.45,
                }}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-between text-[10px] text-muted-foreground">
          <span>{statistiques.activite[0]?.label ?? ""}</span>
          <span>{statistiques.activite.at(-1)?.label ?? ""}</span>
        </div>
      </section>

      <section className="surface-card flex flex-col gap-3">
        <h2 className="text-sm font-semibold">Records</h2>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <li className="rounded-xl bg-muted/60 p-3">
            <span className="text-[11px] text-muted-foreground">
              Meilleur score
            </span>
            <p className="text-sm font-semibold">
              {records.meilleurQuiz
                ? `${records.meilleurQuiz.score}/${records.meilleurQuiz.total} · ${records.meilleurQuiz.titre}`
                : "Aucun quiz"}
            </p>
          </li>
          <li className="rounded-xl bg-muted/60 p-3">
            <span className="text-[11px] text-muted-foreground">
              Meilleure précision
            </span>
            <p className="text-sm font-semibold">
              {records.meilleurePrecision
                ? `${records.meilleurePrecision.precision} % · ${records.meilleurePrecision.titre}`
                : "Aucun quiz"}
            </p>
          </li>
          <li className="rounded-xl bg-muted/60 p-3">
            <span className="text-[11px] text-muted-foreground">
              Meilleure semaine
            </span>
            <p className="text-sm font-semibold">
              {records.meilleureSemaine
                ? `${records.meilleureSemaine.bonnesReponses} bonnes réponses · ${libelleSemaine(records.meilleureSemaine.semaine)}`
                : "Aucune activité"}
            </p>
          </li>
          <li className="rounded-xl bg-muted/60 p-3">
            <span className="text-[11px] text-muted-foreground">
              Série record
            </span>
            <p className="text-sm font-semibold">
              {records.serieRecord} jour{records.serieRecord > 1 ? "s" : ""}
            </p>
          </li>
        </ul>
      </section>
    </div>
  );
}
