import type { Metadata } from "next";
import { SITE_LABELS } from "@/lib/site/site-config";

export const metadata: Metadata = {
  description:
    "Comparez les forfaits Free, Plus, Pro et Max de mAI : tarifs mensuels clairs en euros et en dollars, quotas hebdomadaires et activation par code.",
  title: SITE_LABELS.pricing,
};

export default function PricingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
