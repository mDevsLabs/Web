import type { Metadata } from "next";
import { Suspense } from "react";
import { DocsClient } from "@/app/(chat)/site/docs/DocsClient";
import { getAllDocs } from "@/lib/site/docs";

export const metadata: Metadata = {
  description:
    "Documentation technique officielle mAI : forfaits, modes, May, mAI Voice, Tools, fiches modèles, support et API.",
  title: "Documentation | mAI",
};

export default function SiteDocsPage() {
  const initialDocs = getAllDocs();

  return (
    <div className="w-full max-w-7xl mx-auto px-2 sm:px-4 py-4 md:py-8">
      <Suspense
        fallback={
          <div className="p-8 text-center text-slate-500">
            Chargement de la documentation...
          </div>
        }
      >
        <DocsClient initialDocs={initialDocs} />
      </Suspense>
    </div>
  );
}
