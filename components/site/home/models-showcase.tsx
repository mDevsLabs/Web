"use client";

import { ArrowRightIcon as ArrowRight, CpuIcon as Cpu } from "@mdevs/icons";
import Image from "next/image";
import Link from "@/components/site/router";
import { SiteReveal } from "@/components/site/ui/reveal";
import { modelsData } from "@/lib/site/models-data";
import { getModelStats } from "@/lib/site/site-config";

export function ModelsShowcase() {
  const stats = getModelStats();
  const currentModels = modelsData.filter((m) => m.id.startsWith("mai-3"));

  return (
    <section
      aria-labelledby="models-showcase-heading"
      className="w-full space-y-6"
    >
      <SiteReveal>
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="space-y-1.5">
            <h2
              className="text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl"
              id="models-showcase-heading"
            >
              Modèles mAI-3
            </h2>
            <p className="max-w-2xl text-sm text-zinc-600 sm:text-base">
              La génération actuelle réunit {stats.currentGenCount} modèles : 3
              modèles cloud (1 million de tokens) et 3 modèles open source
              (256K), tous compatibles avec les images et les outils.
            </p>
          </div>

          <Link
            className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-full border border-zinc-300 bg-white px-5 py-2 text-sm font-semibold text-zinc-900 transition-colors hover:bg-zinc-50"
            href="/models"
          >
            Tout voir ({stats.total})
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
      </SiteReveal>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {currentModels.map((model, index) => (
          <SiteReveal delayMs={Math.min(index * 60, 300)} key={model.id}>
            <Link
              className="site-card-interactive group flex h-full flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 hover:border-zinc-400"
              href={`/models/${model.id}`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
                    {model.squareImage ? (
                      <Image
                        alt={model.name}
                        className="h-full w-full object-cover"
                        height={44}
                        src={model.squareImage}
                        width={44}
                      />
                    ) : (
                      <Cpu
                        aria-hidden="true"
                        className="h-5 w-5 text-zinc-700"
                      />
                    )}
                  </div>
                  <span className="inline-flex items-center rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-700">
                    {model.cloud ? "Cloud" : "Local et cloud"}
                  </span>
                </div>

                <div>
                  <h3 className="text-lg font-bold text-zinc-950">
                    {model.name}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-zinc-600">
                    {model.tagline}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-3 text-xs text-zinc-600">
                <span>
                  Contexte :{" "}
                  <strong className="text-zinc-900">{model.context}</strong>
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-zinc-950 group-hover:underline">
                  Fiche
                  <ArrowRight
                    aria-hidden="true"
                    className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                  />
                </span>
              </div>
            </Link>
          </SiteReveal>
        ))}
      </div>
    </section>
  );
}
