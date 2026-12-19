import type { Metadata } from "next";
import { SITE_LABELS } from "@/lib/site/site-config";

export const metadata: Metadata = {
  description:
    "Découvrez et comparez les modèles d'intelligence artificielle mAI : génération actuelle mAI-3, générations cloud et modèles open source exécutables en local.",
  title: SITE_LABELS.models,
};

export default function ModelsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
