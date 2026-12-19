"use client";

import {
  ArrowRightIcon as ArrowRight,
  CpuIcon as Cpu,
  DownloadIcon as Download,
  MessageSquareIcon as MessageSquare,
} from "@mdevs/icons";
import { HostLink, Link } from "@/components/site/router";
import { getModelStats, SITE_BRAND } from "@/lib/site/site-config";

const QUICK_PATHS = [
  {
    description: "Ouvrez mAI Web et commencez une conversation gratuitement.",
    externalHost: true,
    href: SITE_BRAND.ctaPrimaryHref,
    icon: MessageSquare,
    title: "Discuter",
  },
  {
    description: "Comparez les capacités de nos modèles cloud et locaux.",
    externalHost: false,
    href: SITE_BRAND.ctaSecondaryHref,
    icon: Cpu,
    title: "Découvrir les modèles",
  },
  {
    description: "Installez mAI Desktop sur ordinateur ou mobile.",
    externalHost: false,
    href: "/downloads",
    icon: Download,
    title: "Télécharger",
  },
] as const;

export function HeroSection() {
  const stats = getModelStats();

  return (
    <section className="relative z-10 flex w-full flex-col items-center justify-center overflow-x-clip px-1 pt-4 pb-6 text-center">
      <div className="flex w-full max-w-4xl flex-col items-center">
        <p className="mb-4 inline-flex items-center rounded-full border border-zinc-200 bg-zinc-50 px-3.5 py-1 text-xs font-semibold text-zinc-700">
          mAI 1.0.0 — Disponible pour tous
        </p>

        <h1
          className="mb-5 max-w-3xl text-balance font-bold tracking-tight text-zinc-950 leading-[1.08]"
          style={{ fontSize: "clamp(2.1rem, 6vw, 4.25rem)" }}
        >
          L&apos;assistant IA simple et complet, pour le quotidien comme pour le
          travail.
        </h1>

        <p className="mb-8 max-w-2xl px-2 text-base font-normal leading-relaxed text-zinc-600 sm:text-lg">
          mAI est une plateforme d&apos;intelligence artificielle conçue pour
          tous, qui vous permet de discuter, rechercher, rédiger, planifier et
          créer au même endroit.
        </p>

        {/* Actions principales */}
        <div className="mb-10 flex w-full max-w-md flex-col items-stretch gap-3 sm:max-w-none sm:w-auto sm:flex-row sm:items-center">
          <HostLink
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-zinc-950 px-7 py-3 text-sm font-semibold text-white transition-colors hover:bg-zinc-800 sm:w-auto dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
            href={SITE_BRAND.ctaPrimaryHref}
          >
            {SITE_BRAND.ctaPrimaryLabel}
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </HostLink>

          <Link
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-zinc-300 bg-white px-7 py-3 text-sm font-semibold text-zinc-900 transition-colors hover:bg-zinc-50 sm:w-auto"
            href={SITE_BRAND.ctaSecondaryHref}
          >
            {SITE_BRAND.ctaSecondaryLabel}
          </Link>
        </div>

        {/* Chiffres calculés depuis le catalogue */}
        <dl className="mb-10 grid w-full max-w-3xl grid-cols-3 gap-3 sm:gap-4">
          <div className="rounded-2xl border border-zinc-200 bg-white px-3 py-4 text-center sm:px-5">
            <dt className="text-[11px] font-medium text-zinc-600 sm:text-xs">
              Modèles au catalogue
            </dt>
            <dd className="mt-1 text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl">
              {stats.total}
            </dd>
          </div>
          <div className="rounded-2xl border border-zinc-200 bg-white px-3 py-4 text-center sm:px-5">
            <dt className="text-[11px] font-medium text-zinc-600 sm:text-xs">
              Contexte maximal
            </dt>
            <dd className="mt-1 text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl">
              {stats.maxContextLabel}
            </dd>
          </div>
          <div className="rounded-2xl border border-zinc-200 bg-white px-3 py-4 text-center sm:px-5">
            <dt className="text-[11px] font-medium text-zinc-600 sm:text-xs">
              Génération actuelle
            </dt>
            <dd className="mt-1 text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl">
              mAI-3
            </dd>
          </div>
        </dl>

        {/* 3 parcours rapides */}
        <div className="grid w-full max-w-4xl grid-cols-1 gap-3 text-left sm:grid-cols-3 sm:gap-4">
          {QUICK_PATHS.map((item) => {
            const Icon = item.icon;
            const content = (
              <div
                className="flex h-full items-start gap-3 rounded-2xl border border-zinc-200 bg-white p-4 transition-colors hover:border-zinc-400"
                key={item.title}
              >
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                  <Icon aria-hidden="true" className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-zinc-950">
                    {item.title}
                  </h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-zinc-600">
                    {item.description}
                  </p>
                </div>
              </div>
            );

            return item.externalHost ? (
              <HostLink
                className="block min-h-[44px]"
                href={item.href}
                key={item.title}
              >
                {content}
              </HostLink>
            ) : (
              <Link
                className="block min-h-[44px]"
                href={item.href}
                key={item.title}
              >
                {content}
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
