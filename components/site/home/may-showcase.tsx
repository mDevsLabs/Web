"use client";

import {
  BellIcon as Bell,
  MoodHappyIcon,
  ShieldCheck,
  Sparkles,
} from "@mdevs/icons";
import Image from "next/image";
import { Link } from "@/components/site/router";

/**
 * Section vitrine May sur la landing mAI 1.0.0.
 * L'avatar étoile arc-en-ciel de May reste la seule touche colorée permanente.
 */
export function MayShowcase() {
  return (
    <section className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
      <div className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-10">
        <div className="grid items-center gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700">
              <span>Nouveau dans mAI 1.0.0 · Plus, Pro &amp; Max</span>
            </div>
            <h2 className="text-3xl font-bold tracking-tight text-zinc-900 sm:text-4xl">
              Rencontrez May, votre assistante personnelle continue
            </h2>
            <p className="text-sm leading-relaxed text-zinc-600 sm:text-base">
              Quatrième mode de mAI aux côtés de Chat, Agent et Plan, May vit
              dans un fil unique et infini synchronisé sur Web, Desktop et
              mobile. À la première ouverture du jour, elle vous prépare un
              briefing sur mesure et passe vos plugins en revue en silence.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                className="inline-flex items-center justify-center rounded-xl bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-zinc-800"
                href="/pricing"
              >
                Découvrir Plus, Pro et Max
              </Link>
              <Link
                className="inline-flex items-center justify-center rounded-xl border border-zinc-200 px-4 py-2.5 text-xs font-semibold text-zinc-900 transition hover:bg-zinc-50"
                href="/docs?doc=may"
              >
                Lire la documentation May
              </Link>
            </div>
          </div>

          <div className="flex flex-col items-center gap-4 lg:col-span-5">
            <div className="flex size-28 items-center justify-center rounded-3xl border border-zinc-200 bg-zinc-50 p-3 shadow-xs">
              <Image
                alt="May"
                className="size-20 rounded-2xl object-cover"
                height={80}
                src="/may/avatar-192.webp"
                width={80}
              />
            </div>
            <p className="text-center text-xs text-zinc-500">
              Fil unique · Mémoire partagée · 100 % cloud · Zéro réglage
              technique
            </p>
          </div>
        </div>

        <div className="mt-8 grid gap-4 border-t border-zinc-100 pt-8 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5 rounded-2xl border border-zinc-100 bg-zinc-50/60 p-4">
            <Sparkles className="size-4 text-zinc-900" />
            <h3 className="text-sm font-semibold text-zinc-900">
              Briefing &amp; rattrapage
            </h3>
            <p className="text-xs leading-relaxed text-zinc-600">
              Généré en streaming dès la première ouverture après minuit, avec
              sources cliquables et rattrapage unique après plusieurs jours
              d&apos;absence.
            </p>
          </div>

          <div className="space-y-1.5 rounded-2xl border border-zinc-100 bg-zinc-50/60 p-4">
            <ShieldCheck className="size-4 text-zinc-900" />
            <h3 className="text-sm font-semibold text-zinc-900">
              Revue intelligente des plugins
            </h3>
            <p className="text-xs leading-relaxed text-zinc-600">
              Silencieuse s&apos;il n&apos;y a rien à signaler ; alerte
              immédiate en cas de faille ou d&apos;élargissement de permissions,
              jamais appliqué sans votre accord.
            </p>
          </div>

          <div className="space-y-1.5 rounded-2xl border border-zinc-100 bg-zinc-50/60 p-4">
            <MoodHappyIcon className="size-4 text-zinc-900" />
            <h3 className="text-sm font-semibold text-zinc-900">
              Fil infini &amp; réactions emoji
            </h3>
            <p className="text-xs leading-relaxed text-zinc-600">
              Recherche plein texte, saut à une date, épingles, favoris et
              réactions emoji vivantes, par vous et par May elle-même.
            </p>
          </div>

          <div className="space-y-1.5 rounded-2xl border border-zinc-100 bg-zinc-50/60 p-4">
            <Bell className="size-4 text-zinc-900" />
            <h3 className="text-sm font-semibold text-zinc-900">
              Permissions &amp; push urgent
            </h3>
            <p className="text-xs leading-relaxed text-zinc-600">
              Écritures réglables par catégorie, approbation obligatoire pour
              toute action sensible et notifications push strictement réservées
              à l&apos;urgent.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
