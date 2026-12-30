import type { Metadata } from "next";
import { Suspense } from "react";
import { getAllDocs } from "@/lib/site/docs";
import { DocsClient } from "./DocsClient";

export const metadata: Metadata = {
  description:
    "Documentation officielle mAI : forfaits, modes Chat/Agent/Plan/May, création multimédia, mAI Voice, Tools, CLI, Vibe, fiches modèles et support.",
  title: "Documentation | mAI",
};

export default function SiteDocsPage() {
  const initialDocs = getAllDocs();

  return (
    <div className="w-full py-2 md:py-4">
      <Suspense
        fallback={
          <div className="p-8 text-center text-zinc-500">
            Chargement de la documentation...
          </div>
        }
      >
        <DocsClient initialDocs={initialDocs} />
      </Suspense>
    </div>
  );
}
