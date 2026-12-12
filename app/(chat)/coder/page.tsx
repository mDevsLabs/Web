import type { Metadata } from "next";
import { CoderExperienceView } from "@/components/coder/coder-experience-view";

export const metadata: Metadata = {
  description:
    "mAI Code et mAI CLI : agent de code autonome et terminal unifiés sur votre compte mAI unique (OTP/2FA) et votre quota hebdomadaire.",
  title: "mAI Code & CLI | mAI",
};

export default async function CoderPage() {
  return <CoderExperienceView />;
}
