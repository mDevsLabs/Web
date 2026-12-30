import type { Metadata } from "next";
import { CommunitySection } from "@/components/site/home/community-section";
import { HeroSection } from "@/components/site/home/hero-section";
import { MayShowcase } from "@/components/site/home/may-showcase";
import { ModelsShowcase } from "@/components/site/home/models-showcase";
import { NewsAndUpdates } from "@/components/site/home/news-and-updates";
import { getCachedNewsArticles } from "@/lib/site/news";

export const metadata: Metadata = {
  description:
    "mAI est une plateforme d'intelligence artificielle conçue pour tous : discutez, recherchez, rédigez, planifiez et explorez les modèles mAI-3.",
  title: "Accueil — mAI",
};

export default async function Home() {
  const news = await getCachedNewsArticles();

  return (
    <div className="relative z-10 flex w-full flex-col gap-12 md:gap-16">
      <HeroSection />
      <MayShowcase />
      <ModelsShowcase />
      <NewsAndUpdates news={news} />
      <CommunitySection />
    </div>
  );
}
