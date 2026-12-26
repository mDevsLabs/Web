"use client";

import { CheckIcon, LockIcon } from "@mdevs/icons";
import { useStatistiquesQuizzly } from "@/components/quizzly/statistiques";
import type { CategorieSucces, SuccesVue } from "@/lib/quizzly/achievements";
import { cn } from "@/lib/utils";

const LIBELLES_CATEGORIES: Record<CategorieSucces, string> = {
  exploration: "Exploration",
  maitrise: "Maîtrise",
  progression: "Progression",
  serie: "Série",
  volume: "Volume",
};

function formaterDate(iso: string | null): string {
  if (!iso) {
    return "";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function CarteSucces({ succes }: { succes: SuccesVue }) {
  const pourcentage = Math.round(
    (Math.min(succes.progression, succes.cible) / Math.max(1, succes.cible)) *
      100
  );
  return (
    <li
      className={cn(
        "surface-card flex flex-col gap-2",
        succes.debloque ? "border-q-level/40" : "opacity-80"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            {LIBELLES_CATEGORIES[succes.categorie]}
          </span>
          <h3 className="truncate text-sm font-semibold">{succes.titre}</h3>
        </div>
        <span
          aria-label={succes.debloque ? "Débloqué" : "Verrouillé"}
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold",
            succes.debloque
              ? "bg-q-level/15 text-q-level"
              : "bg-muted text-muted-foreground"
          )}
        >
          {succes.debloque ? (
            <CheckIcon className="size-3.5" />
          ) : (
            <LockIcon className="size-3" />
          )}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {succes.description}
      </p>
      {succes.debloque ? (
        <p className="text-[11px] font-medium text-q-level">
          Débloqué le {formaterDate(succes.debloqueLe)}
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-q-level/70"
              style={{ width: `${Math.max(2, pourcentage)}%` }}
            />
          </div>
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {succes.progression}/{succes.cible}
          </span>
        </div>
      )}
    </li>
  );
}

export function SuccesQuizzly() {
  const { data, error, isLoading } = useStatistiquesQuizzly();
  if (isLoading) {
    return (
      <p className="p-6 text-sm text-muted-foreground">
        Chargement des succès…
      </p>
    );
  }
  if (error || !data) {
    return (
      <p className="p-6 text-sm text-destructive">
        Les succès n'ont pas pu être chargés.
      </p>
    );
  }
  const debloques = data.succes.filter((succes) => succes.debloque).length;
  return (
    <div className="flex flex-col gap-4">
      <div className="surface-card flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Collection de succès</h2>
          <p className="text-xs text-muted-foreground">
            Chaque succès est daté au moment de son déblocage.
          </p>
        </div>
        <span className="shrink-0 text-lg font-semibold tabular-nums">
          {debloques}/{data.succes.length}
        </span>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {data.succes.map((succes) => (
          <CarteSucces key={succes.id} succes={succes} />
        ))}
      </ul>
    </div>
  );
}
