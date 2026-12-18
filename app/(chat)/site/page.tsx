import { CommunitySection } from "@/components/site/home/community-section";
import { HeroSection } from "@/components/site/home/hero-section";
import { MayShowcase } from "@/components/site/home/may-showcase";
import { ModelsShowcase } from "@/components/site/home/models-showcase";
import { NewsAndUpdates } from "@/components/site/home/news-and-updates";
import { getNewsArticles } from "@/lib/site/news";

export default async function Home() {
  const news = getNewsArticles();

  return (
    <div className="flex flex-col gap-6 md:gap-12 w-full relative z-10">
      {/* 1. Hero Section Unifié */}
      <HeroSection />

      {/* 2. Showcase des Modèles Phares (mAI-2 & mAI-1.5) */}
      <ModelsShowcase />

      {/* 2b. Présentation de May (4e mode mAI 1.0.0) */}
      <MayShowcase />

      {/* 3. Activité Récente (3 Derniers Articles de Blog) */}
      <NewsAndUpdates news={news} />

      {/* 4. Communauté & Bandeau Call to Action */}
      <CommunitySection />
    </div>
  );
}
