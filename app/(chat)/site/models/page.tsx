"use client";

import {
  ArrowRightIcon as ArrowRight,
  CloudIcon as Cloud,
  CpuIcon as Cpu,
  EyeIcon as Eye,
  EyeOffIcon as EyeOff,
  LayersIcon as Layers,
} from "@mdevs/icons";
import Image from "next/image";
import { useMemo, useState } from "react";
import Link from "@/components/site/router";
import { PageSearch } from "@/components/site/ui/search-bar";
import { type ModelInfo, modelsData } from "@/lib/site/models-data";
import {
  getModelSeriesId,
  getModelStats,
  getModelStatus,
  MODEL_SERIES,
} from "@/lib/site/site-config";

type UsageFilter = "all" | "cloud" | "local" | "vision";

const USAGE_FILTERS: { id: UsageFilter; label: string }[] = [
  { id: "all", label: "Tous les usages" },
  { id: "cloud", label: "Cloud mAI" },
  { id: "local", label: "Local et cloud" },
  { id: "vision", label: "Avec images (vision)" },
];

function formatAccessLabel(model: Omit<ModelInfo, "readmeContent">): string {
  if (model.cloud) {
    return model.cloudAccess === "free"
      ? "Cloud · Gratuit"
      : "Cloud · Plus, Pro, Max";
  }
  return model.cloudAccess === "free"
    ? "Local et cloud gratuit"
    : "Local et cloud (Plus+)";
}

function ModelCompactCard({
  model,
}: {
  model: Omit<ModelInfo, "readmeContent">;
}) {
  const status = getModelStatus(model.id);

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 transition-colors hover:border-zinc-400">
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
              <Image
                alt={model.name}
                className="h-full w-full object-cover"
                height={48}
                sizes="48px"
                src={model.squareImage}
                width={48}
              />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-base font-bold text-zinc-950">
                {model.name}
              </h3>
              <p className="text-xs text-zinc-600">
                {formatAccessLabel(model)}
              </p>
            </div>
          </div>

          <span className="shrink-0 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 text-[11px] font-medium text-zinc-700">
            {status === "preview" ? "Preview" : "Stable"}
          </span>
        </div>

        <p className="line-clamp-2 text-sm leading-relaxed text-zinc-600">
          {model.tagline}
        </p>

        <div className="flex flex-wrap gap-2 text-xs text-zinc-700">
          <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1">
            {model.cloud ? (
              <Cloud aria-hidden="true" className="h-3.5 w-3.5" />
            ) : (
              <Cpu aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            {model.cloud ? "Cloud" : model.parameters || "Local"}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1">
            <Layers aria-hidden="true" className="h-3.5 w-3.5" />
            {model.context}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1">
            {model.vision ? (
              <Eye aria-hidden="true" className="h-3.5 w-3.5" />
            ) : (
              <EyeOff aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            {model.vision ? "Vision" : "Texte"}
          </span>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-3">
        <span className="text-xs text-zinc-600">
          Sortie : {model.releaseDate}
        </span>
        <Link
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-zinc-950 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-zinc-800"
          href={`/models/${model.id}`}
        >
          Voir la fiche
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
        </Link>
      </div>
    </article>
  );
}

export default function ModelsPage() {
  const stats = getModelStats();
  const [selectedSeries, setSelectedSeries] = useState<string>("all");
  const [usageFilter, setUsageFilter] = useState<UsageFilter>("all");

  const filteredModels = useMemo(
    () =>
      modelsData.filter((model) => {
        if (
          selectedSeries !== "all" &&
          getModelSeriesId(model.id) !== selectedSeries
        ) {
          return false;
        }
        if (usageFilter === "cloud" && !model.cloud) return false;
        if (usageFilter === "local" && model.cloud) return false;
        if (usageFilter === "vision" && !model.vision) return false;
        return true;
      }),
    [selectedSeries, usageFilter]
  );

  const groupedSeries = useMemo(
    () =>
      MODEL_SERIES.map((series) => ({
        ...series,
        models: filteredModels.filter(
          (m) => getModelSeriesId(m.id) === series.id
        ),
      })).filter((group) => group.models.length > 0),
    [filteredModels]
  );

  return (
    <div className="flex flex-col gap-10">
      {/* En-tête */}
      <header className="space-y-4">
        <p className="inline-flex items-center rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-semibold text-zinc-700">
          {stats.total} modèles au catalogue · Génération actuelle : mAI-3
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl md:text-5xl">
          Modèles mAI
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-zinc-600 md:text-lg">
          Comparez nos modèles cloud et nos modèles open source exécutables en
          local. Tous les modèles mAI-3 sont stables et intégrés à mAI 1.0.0.
        </p>

        <div className="pt-1">
          <PageSearch placeholder="Rechercher un modèle…" type="model" />
        </div>
      </header>

      {/* Filtres */}
      <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4">
        <div
          aria-label="Filtrer par série"
          className="flex flex-wrap items-center gap-2"
        >
          <span className="mr-1 text-xs font-semibold text-zinc-600">
            Série :
          </span>
          <button
            aria-pressed={selectedSeries === "all"}
            className={`min-h-[38px] rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              selectedSeries === "all"
                ? "border-zinc-950 bg-zinc-950 text-white"
                : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50"
            }`}
            onClick={() => setSelectedSeries("all")}
            type="button"
          >
            Toutes ({stats.total})
          </button>
          {MODEL_SERIES.map((series) => {
            const count = modelsData.filter(
              (m) => getModelSeriesId(m.id) === series.id
            ).length;
            return (
              <button
                aria-pressed={selectedSeries === series.id}
                className={`min-h-[38px] rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  selectedSeries === series.id
                    ? "border-zinc-950 bg-zinc-950 text-white"
                    : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50"
                }`}
                key={series.id}
                onClick={() => setSelectedSeries(series.id)}
                type="button"
              >
                {series.label} ({count})
              </button>
            );
          })}
        </div>

        <div
          aria-label="Filtrer par usage"
          className="flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3"
        >
          <span className="mr-1 text-xs font-semibold text-zinc-600">
            Usage :
          </span>
          {USAGE_FILTERS.map((filter) => (
            <button
              aria-pressed={usageFilter === filter.id}
              className={`min-h-[38px] rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                usageFilter === filter.id
                  ? "border-zinc-950 bg-zinc-950 text-white"
                  : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50"
              }`}
              key={filter.id}
              onClick={() => setUsageFilter(filter.id)}
              type="button"
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>

      {/* Cartes compactes par série */}
      {groupedSeries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-600">
          Aucun modèle ne correspond à ces filtres.
        </div>
      ) : (
        <div className="space-y-10">
          {groupedSeries.map((series) => (
            <section
              className="scroll-mt-28 space-y-4"
              id={series.id}
              key={series.id}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-2xl font-bold tracking-tight text-zinc-950">
                    Série {series.label}
                  </h2>
                  <p className="mt-1 max-w-2xl text-sm text-zinc-600">
                    {series.description}
                  </p>
                </div>
                <span className="text-xs font-medium text-zinc-600">
                  {series.models.length} modèle
                  {series.models.length > 1 ? "s" : ""}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {series.models.map((model) => (
                  <ModelCompactCard key={model.id} model={model} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Tableau comparatif */}
      <section aria-labelledby="models-table-heading" className="space-y-4">
        <div className="space-y-1">
          <h2
            className="text-2xl font-bold tracking-tight text-zinc-950"
            id="models-table-heading"
          >
            Tableau comparatif
          </h2>
          <p className="text-sm text-zinc-600">
            Vue d&apos;ensemble du catalogue filtré : contexte, disponibilité et
            statut.
          </p>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase tracking-wider text-zinc-700">
                <th className="px-4 py-3 font-semibold" scope="col">
                  Modèle
                </th>
                <th className="px-4 py-3 font-semibold" scope="col">
                  Contexte
                </th>
                <th className="px-4 py-3 font-semibold" scope="col">
                  Exécution
                </th>
                <th className="px-4 py-3 font-semibold" scope="col">
                  Vision
                </th>
                <th className="px-4 py-3 font-semibold" scope="col">
                  Accès
                </th>
                <th className="px-4 py-3 font-semibold" scope="col">
                  Statut
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs sm:text-sm">
              {filteredModels.map((model) => (
                <tr className="hover:bg-zinc-50" key={model.id}>
                  <th
                    className="px-4 py-3 font-semibold text-zinc-950"
                    scope="row"
                  >
                    <Link
                      className="underline-offset-4 hover:underline"
                      href={`/models/${model.id}`}
                    >
                      {model.name}
                    </Link>
                  </th>
                  <td className="px-4 py-3 text-zinc-700">{model.context}</td>
                  <td className="px-4 py-3 text-zinc-700">
                    {model.cloud
                      ? "Cloud"
                      : `Local (${model.parameters || "—"}) & cloud`}
                  </td>
                  <td className="px-4 py-3 text-zinc-700">
                    {model.vision ? "Oui" : "Non"}
                  </td>
                  <td className="px-4 py-3 text-zinc-700">
                    {model.cloudAccess === "free"
                      ? "Gratuit"
                      : "Plus, Pro, Max"}
                  </td>
                  <td className="px-4 py-3 text-zinc-700">
                    {getModelStatus(model.id) === "preview"
                      ? "Preview"
                      : "Stable"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
