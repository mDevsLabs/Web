import { z } from "zod";
import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import { toolFailure, toolSuccess } from "@/lib/agent/types";
import { STATS_PERIODS } from "@/lib/stats/stats-types";
import {
  readAccountUsageSnapshot,
  readDetailedActivityStats,
} from "@/lib/tools/account-stats-tools";

/** Outils de statistiques de compte et d'activité pour Agent et Plan (lecture seule). */

export const getAccountUsageAgentTool = defineTool({
  ...requireAgentToolMetadata("get_account_usage"),
  execute: async (_input, context) => {
    try {
      const snapshot = await readAccountUsageSnapshot({
        maiUser: {
          email: context.userEmail ?? "",
          id: context.userId,
          limit: 0,
          tier: context.tier ?? "free",
          tokensUsed: 0,
          username: "",
        },
        sessionToken: context.sessionToken ?? "",
      });
      return toolSuccess(snapshot);
    } catch (err) {
      return toolFailure(
        "stats_unavailable",
        err instanceof Error
          ? err.message
          : "Impossible de consulter le forfait et l'usage."
      );
    }
  },
  schema: z.object({}),
  summarize: () => "Forfait et consommation consultés",
});

export const getUsageStatsAgentTool = defineTool({
  ...requireAgentToolMetadata("get_usage_stats"),
  execute: async (input, context) => {
    try {
      const stats = await readDetailedActivityStats({
        kinds: input.kind,
        mode: input.mode ?? null,
        period: input.period ?? "30d",
        userEmail: context.userEmail,
        userId: context.userId,
      });
      return toolSuccess(stats);
    } catch (err) {
      return toolFailure(
        "stats_unavailable",
        err instanceof Error
          ? err.message
          : "Impossible de lire les statistiques d'activité."
      );
    }
  },
  schema: z.object({
    kind: z.array(z.enum(["text", "image", "audio"])).optional(),
    mode: z.enum(["chat", "agent"]).optional(),
    period: z.enum(STATS_PERIODS).optional(),
  }),
  summarize: (data) => {
    if (data && typeof data === "object" && "period" in data) {
      return `Statistiques d'activité analysées (${String((data as { period: unknown }).period)})`;
    }
    return "Statistiques analysées";
  },
});
