import { FileTextIcon, ShieldCheckIcon } from "@mdevs/icons";
import type { Metadata } from "next";
import Link from "@/components/site/router";

export const metadata: Metadata = {
  description:
    "Mentions légales, conditions d'utilisation et politique de confidentialité de mAI.",
  title: "Mentions légales",
};

export default async function LegalIndexPage() {
  return (
    <div className="mx-auto max-w-4xl py-8">
      <header className="mb-10 space-y-3 text-center">
        <p className="text-xs font-semibold uppercase tracking-wider text-zinc-600">
          Informations légales
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl">
          Mentions légales
        </h1>
        <p className="mx-auto max-w-2xl text-base leading-relaxed text-zinc-600">
          mAI est édité par mDevsLabs. Retrouvez ci-dessous les conditions
          d&apos;utilisation du service et la politique de confidentialité.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        <Link
          className="group rounded-2xl border border-zinc-200 bg-white p-6 transition-colors hover:border-zinc-400"
          href="/legal/terms"
        >
          <FileTextIcon
            aria-hidden="true"
            className="mb-4 h-6 w-6 text-zinc-900"
          />
          <h2 className="text-lg font-bold text-zinc-950 group-hover:underline">
            Conditions d&apos;utilisation
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            Les règles à respecter pour utiliser mAI.
          </p>
        </Link>

        <Link
          className="group rounded-2xl border border-zinc-200 bg-white p-6 transition-colors hover:border-zinc-400"
          href="/legal/privacy"
        >
          <ShieldCheckIcon
            aria-hidden="true"
            className="mb-4 h-6 w-6 text-zinc-900"
          />
          <h2 className="text-lg font-bold text-zinc-950 group-hover:underline">
            Politique de confidentialité
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            Comment vos informations sont utilisées et protégées.
          </p>
        </Link>
      </div>
    </div>
  );
}
