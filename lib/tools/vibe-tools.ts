import "server-only";

import { resolveVibeNumericUid } from "@/lib/tools/vibe-bridge";
import { executeAnalyticsTool } from "@/lib/vibe/server/api/backend/mai-fleet/analytics-tools";
import {
  executeSocialTool,
  UNHANDLED_TOOL,
} from "@/lib/vibe/server/api/backend/mai-fleet/social-tools";
import { MAIAgentFleet } from "@/lib/vibe/server/api/backend/vibe-mai-fleet";

/**
 * Adaptateur unifié des outils Vibe (lecture + écriture soumise à approbation)
 * pour Chat, Agent/Plan et May. Réutilise directement les moteurs métier
 * `analytics-tools` et `social-tools` sans dupliquer de SQL.
 */

export type VibeActorIdentity = {
  email?: string | null;
  userId?: string | null;
  username?: string | null;
};

async function requireVibeSession(actor: VibeActorIdentity) {
  const resolved = await resolveVibeNumericUid(actor);
  if (!resolved) {
    throw new Error(
      "Compte Vibe introuvable ou indisponible pour cet utilisateur."
    );
  }
  return resolved;
}

export async function runVibeAnalyticsTool(params: {
  action:
    | "analyze_audience"
    | "best_time_to_post"
    | "compare_periods"
    | "analyze_content_performance"
    | "analyze_dm_activity"
    | "analyze_book_stats"
    | "analyze_hashtags"
    | "get_post_stats";
  actor: VibeActorIdentity;
  period?: "7d" | "30d" | "90d" | "12m";
  postId?: string;
}) {
  const { sql, uid } = await requireVibeSession(params.actor);
  const res = await executeAnalyticsTool({
    args: {
      period: params.period ?? "30d",
      ...(params.postId ? { post_id: params.postId } : {}),
    },
    sql,
    toolName: params.action,
    uid,
  });
  if (res === UNHANDLED_TOOL) {
    throw new Error(`Analyse Vibe non reconnue : ${params.action}`);
  }
  return res;
}

export async function runVibeReadSocialTool(params: {
  action:
    | "get_account_stats"
    | "analyze_trends"
    | "search_posts"
    | "get_notifications";
  actor: VibeActorIdentity;
  limit?: number;
  query?: string;
}) {
  const { sql, uid } = await requireVibeSession(params.actor);
  const res = await executeSocialTool({
    args: {
      limit: Math.min(Math.max(params.limit ?? 10, 1), 25),
      query: params.query ?? "",
    },
    assessContentSafety: MAIAgentFleet.assessContentSafety,
    callOpenRouter: async () => null,
    invalidateUserModelCache: () => undefined,
    modulateText: async ({ text }) => text,
    sql,
    toolName: params.action,
    uid,
  });
  if (res === UNHANDLED_TOOL) {
    throw new Error(`Action Vibe en lecture non reconnue : ${params.action}`);
  }
  return res;
}

export async function runVibeWriteSocialTool(params: {
  action:
    | "create_post"
    | "delete_post"
    | "send_message"
    | "like_post"
    | "bookmark_post"
    | "follow_user";
  actor: VibeActorIdentity;
  args: Record<string, unknown>;
}) {
  const { sql, uid } = await requireVibeSession(params.actor);
  const res = await executeSocialTool({
    args: params.args,
    assessContentSafety: MAIAgentFleet.assessContentSafety,
    callOpenRouter: async () => null,
    invalidateUserModelCache: () => undefined,
    modulateText: async ({ text }) => text,
    sql,
    toolName: params.action,
    uid,
  });
  if (res === UNHANDLED_TOOL) {
    throw new Error(`Action Vibe d'écriture non reconnue : ${params.action}`);
  }
  return res;
}
