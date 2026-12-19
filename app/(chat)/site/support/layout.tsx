import { PlusCircleIcon as PlusCircle } from "@mdevs/icons";
import type { Metadata } from "next";
import Link from "@/components/site/router";
import { SupportNav } from "@/components/site/support/SupportNav";
import { SITE_LABELS } from "@/lib/site/site-config";

export const metadata: Metadata = {
  description:
    "Assistance mAI : questions fréquentes, accès rapides, statut des services, signalement d'anomalies et suivi de vos tickets.",
  title: SITE_LABELS.support,
};

export default function SupportLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-[calc(100vh-140px)] w-full flex-col">
      <div className="mx-auto mb-8 w-full max-w-7xl space-y-6">
        <div className="flex flex-col justify-between gap-6 pb-2 md:flex-row md:items-end">
          <div className="space-y-3 text-left">
            <h1 className="text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl md:text-5xl">
              {SITE_LABELS.support}
            </h1>
            <p className="max-w-2xl text-sm text-zinc-600 md:text-base">
              Une question sur un modèle, un quota ou une anomalie ? Consultez
              les réponses ci-dessous ou ouvrez un ticket auprès de
              l&apos;équipe mAI.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-zinc-950 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-zinc-800"
              href="/support/new"
            >
              <PlusCircle aria-hidden="true" className="h-4 w-4" />
              Créer un ticket
            </Link>
          </div>
        </div>

        <SupportNav />
      </div>

      <div className="mx-auto w-full flex-1 max-w-7xl">{children}</div>
    </div>
  );
}
