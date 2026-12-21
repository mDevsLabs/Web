import "server-only";

import { fetchUsageBundle, toUsageSummary } from "@/lib/account/usage";
import type { MaiUser } from "@/lib/auth/session";
import type { StatsKind, StatsPeriod } from "@/lib/stats/stats-types";
import { getUsageStats } from "@/lib/stats/usage-stats";

/**
 * Fonctions partagées de lecture des statistiques de compte et d'activité,
 * réutilisées de façon uniforme par les modes Chat, Agent/Plan et May.
 */

export async function readAccountUsageSnapshot(params: {
  maiUser: MaiUser;
  sessionToken: string;
}) {
  const bundle = await fetchUsageBundle({
    fallbackUser: params.maiUser,
    sessionToken: params.sessionToken,
  });
  return toUsageSummary(bundle);
}

export async function readDetailedActivityStats(params: {
  kinds?: StatsKind[];
  mode?: "chat" | "agent" | null;
  model?: string | null;
  period?: StatsPeriod;
  projectId?: string | null;
  userEmail?: string | null;
  userId?: string | null;
}) {
  const period: StatsPeriod = params.period ?? "30d";
  const kinds: StatsKind[] = params.kinds ?? ["text", "image", "audio"];
  const stats = await getUsageStats(
    { email: params.userEmail, id: params.userId },
    {
      kinds,
      mode: params.mode ?? null,
      model: params.model ?? null,
      period,
      projectId: params.projectId ?? null,
    }
  );

  return {
    activity: {
      agentShare: Number(stats.activity.agentShare.toFixed(3)),
      chatShare: Number(stats.activity.chatShare.toFixed(3)),
      longestAgentTaskMs: stats.activity.longestAgentTaskMs,
      peakWeekStart: stats.activity.peakWeekStart,
      streaks: stats.activity.streaks,
      topReasoning: stats.activity.topReasoning,
      topTools: stats.activity.tools,
      totals: stats.activity.totals,
    },
    models: stats.models.map((entry) => ({
      model: entry.model,
      name: entry.name,
      share: Number(entry.share.toFixed(3)),
      tokens: entry.tokens,
    })),
    overview: stats.overview,
    period: stats.period,
    warnings: stats.warnings,
  };
}
