"use client";

import {
  BotIcon as Bot,
  CalendarIcon as Calendar,
  MessageSquareIcon as MessageSquare,
  SparklesIcon as Sparkles,
} from "@mdevs/icons";
import Image from "next/image";
import { Link } from "@/components/site/router";
import { SiteReveal } from "@/components/site/ui/reveal";

const MODES = [
  {
    description:
      "Posez vos questions, rédigez un texte, résumez un document ou traduisez en quelques secondes.",
    icon: MessageSquare,
    meta: "Tous les forfaits",
    title: "Chat",
  },
  {
    description:
      "Confiez une tâche en plusieurs étapes : mAI recherche, vérifie et prépare le résultat.",
    icon: Bot,
    meta: "Forfaits Plus, Pro et Max",
    title: "Agent",
  },
  {
    description:
      "Structurez un projet, découpez vos objectifs et suivez l'avancement point par point.",
    icon: Calendar,
    meta: "Tous les forfaits",
    title: "Plan",
  },
  {
    description:
      "Votre assistante personnelle continue : briefing quotidien, mémoire partagée et fil unique synchronisé.",
    icon: Sparkles,
    meta: "Forfaits Plus, Pro et Max",
    title: "May",
  },
] as const;

/**
 * Présentation des quatre modes principaux de mAI 1.0.0 en langage grand public.
 * L'avatar de May reste la seule touche colorée permanente du site.
 */
export function MayShowcase() {
  return (
    <section aria-labelledby="modes-heading" className="w-full space-y-6">
      <SiteReveal>
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="space-y-1.5">
            <h2
              className="text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl"
              id="modes-heading"
            >
              Quatre modes pour s&apos;adapter à vos besoins
            </h2>
            <p className="max-w-2xl text-sm text-zinc-600 sm:text-base">
              Une même interface, quatre façons de travailler avec l&apos;IA
              selon ce que vous avez à faire.
            </p>
          </div>

          <Link
            className="inline-flex min-h-[44px] w-fit items-center rounded-full border border-zinc-300 bg-white px-5 py-2 text-sm font-semibold text-zinc-900 transition-colors hover:bg-zinc-50"
            href="/pricing"
          >
            Voir les forfaits
          </Link>
        </div>
      </SiteReveal>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {MODES.map((mode, index) => {
          const Icon = mode.icon;
          const isMay = mode.title === "May";

          return (
            <SiteReveal delayMs={Math.min(index * 65, 260)} key={mode.title}>
              <article className="site-card-interactive flex h-full flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 hover:border-zinc-400">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    {isMay ? (
                      <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 p-1">
                        <Image
                          alt="Avatar de May"
                          className="h-full w-full rounded-lg object-cover"
                          height={32}
                          src="/may/avatar-192.webp"
                          width={32}
                        />
                      </div>
                    ) : (
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                        <Icon aria-hidden="true" className="h-5 w-5" />
                      </span>
                    )}
                  </div>

                  <h3 className="text-lg font-bold text-zinc-950">
                    {mode.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-zinc-600">
                    {mode.description}
                  </p>
                </div>

                <p className="mt-4 border-t border-zinc-100 pt-3 text-xs font-medium text-zinc-600">
                  {mode.meta}
                </p>
              </article>
            </SiteReveal>
          );
        })}
      </div>
    </section>
  );
}
