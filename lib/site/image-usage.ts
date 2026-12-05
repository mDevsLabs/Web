import "server-only";

/**
 * Usage d'images d'un compte, pour la section « Génération d'images » de
 * `/site/account`.
 *
 * POURQUOI CETTE SOURCE
 *
 * Cette section lisait `mprojects_daily_image_usage`, une table historique du
 * backend Val Town que l'hôte Next n'alimente plus : elle affichait donc
 * toujours « 0 % consommé » alors que les paramètres mAI et la page Création
 * comptaient la génération réelle. Le compte vient désormais de
 * `countTodayImageGenerations`, la même fonction que `/api/settings`, et la
 * limite de `lib/plans/tier-limits.ts` — le serveur tranche, l'affichage suit.
 *
 * L'historique est lu par les requêtes Drizzle du compte (filtre `userId`
 * compris) plutôt que par un SQL direct : une ligne d'un autre compte ne
 * pourrait pas matcher.
 */

import {
  countTodayImageGenerations,
  getImageGenerations,
} from "@/lib/db/queries/generations";
import { getTierImageDailyLimit } from "@/lib/plans/tier-limits";

export interface UserImageUsageData {
  dailyLimit: number;
  history: Array<{
    id: string;
    model: string;
    prompt: string;
    negativePrompt?: string;
    width: number;
    height: number;
    imageUrl?: string;
    status: string;
    createdAt: string;
  }>;
  plan: string;
  resetAt: string;
  usedToday: number;
}

export async function getUserImageUsageForUser(
  userId: string,
  tierFromSession?: string
): Promise<{
  success: boolean;
  data?: UserImageUsageData;
  error?: string;
}> {
  try {
    // Le forfait vient de la session vérifiée quand elle la porte ; un tier
    // illisible vaut Free, jamais un privilège (fail-safe maison).
    const tier = tierFromSession?.trim() || "Free";

    const [usedToday, historyResult] = await Promise.all([
      countTodayImageGenerations(userId),
      getImageGenerations({ limit: 30, userId }),
    ]);

    const now = new Date();
    const tomorrowMidnight = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1,
        0,
        0,
        0
      )
    );

    return {
      data: {
        dailyLimit: getTierImageDailyLimit(tier),
        history: historyResult.items.map((row) => ({
          createdAt: row.created_at ?? "",
          height: row.height,
          id: row.id,
          imageUrl: row.image_url || undefined,
          model: row.model ?? "",
          negativePrompt: row.negative_prompt || undefined,
          prompt: row.prompt,
          status: row.status,
          width: row.width,
        })),
        plan: tier,
        resetAt: tomorrowMidnight.toISOString(),
        usedToday,
      },
      success: true,
    };
  } catch (err) {
    console.error("Erreur getUserImageUsage:", err);
    return {
      error: "Impossible de récupérer l'usage image.",
      success: false,
    };
  }
}
