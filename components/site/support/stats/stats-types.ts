// Les types de statistiques vivent désormais dans le module partagé
// `lib/support/types.ts` : une seule définition pour l'hôte et `apps/site`.
export type {
  SupportCategoryDatum,
  SupportPriorityDatum,
  SupportProjectDatum,
  SupportStatsData,
  SupportStatsResult,
  SupportTimelineDatum,
} from "@/lib/support/types";
