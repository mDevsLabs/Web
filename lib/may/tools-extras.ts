import "server-only";

import { tool } from "ai";
import { z } from "zod";
import type { CanonicalTier } from "@/lib/auth/plan";
import { STATS_PERIODS } from "@/lib/stats/stats-types";
import {
  readAccountUsageSnapshot,
  readDetailedActivityStats,
} from "@/lib/tools/account-stats-tools";

/** Outils statistiques enrichis (forfait + activité détaillée) pour May. */
export function buildMayStatsTools(params: {
  email: string;
  sessionToken?: string | null;
  tier: CanonicalTier;
  userId: string;
}) {
  const { email, sessionToken, tier, userId } = params;

  return {
    get_account_usage: tool({
      description:
        "Consulte l'état du forfait et des quotas hebdomadaires/journaliers (Chat, Audio, Images, Stockage cloud).",
      execute: async () =>
        readAccountUsageSnapshot({
          maiUser: {
            email,
            id: userId,
            limit: 0,
            tier,
            tokensUsed: 0,
            username: "",
          },
          sessionToken: sessionToken ?? "",
        }),
      inputSchema: z.object({}),
    }),

    get_activity_stats: tool({
      description:
        "Analyse les statistiques détaillées d'activité mAI (séries de jours, pic hebdomadaire, répartition Chat/Agent, top modèles et top outils).",
      execute: async (input) =>
        readDetailedActivityStats({
          kinds: input.kind,
          mode: input.mode ?? null,
          period: input.period ?? "30d",
          userEmail: email,
          userId,
        }),
      inputSchema: z.object({
        kind: z.array(z.enum(["text", "image", "audio"])).optional(),
        mode: z.enum(["chat", "agent"]).optional(),
        period: z.enum(STATS_PERIODS).optional(),
      }),
    }),
  };
}
