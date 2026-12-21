import { z } from "zod";
import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import { toolFailure, toolSuccess } from "@/lib/agent/types";
import {
  runVibeAnalyticsTool,
  runVibeReadSocialTool,
  runVibeWriteSocialTool,
} from "@/lib/tools/vibe-tools";

/** Outils Vibe pour Agent et Plan (toute écriture exige une approbation explicite). */

export const vibeStatsAgentTool = defineTool({
  ...requireAgentToolMetadata("vibe_stats"),
  execute: async (input, context) => {
    try {
      return toolSuccess(
        await runVibeReadSocialTool({
          action: input.includeNotifications
            ? "get_notifications"
            : "get_account_stats",
          actor: { email: context.userEmail, userId: context.userId },
        })
      );
    } catch (err) {
      return toolFailure(
        "vibe_error",
        err instanceof Error ? err.message : "Statistiques Vibe indisponibles."
      );
    }
  },
  schema: z.object({
    includeNotifications: z.boolean().optional(),
  }),
  summarize: () => "Compte Vibe consulté",
});

export const vibeAnalyticsAgentTool = defineTool({
  ...requireAgentToolMetadata("vibe_analytics"),
  execute: async (input, context) => {
    try {
      return toolSuccess(
        await runVibeAnalyticsTool({
          action: input.action,
          actor: { email: context.userEmail, userId: context.userId },
          period: input.period,
          postId: input.postId,
        })
      );
    } catch (err) {
      return toolFailure(
        "vibe_analytics_error",
        err instanceof Error ? err.message : "Analyses Vibe indisponibles."
      );
    }
  },
  schema: z.object({
    action: z.enum([
      "analyze_audience",
      "best_time_to_post",
      "compare_periods",
      "analyze_content_performance",
      "analyze_dm_activity",
      "analyze_book_stats",
      "analyze_hashtags",
      "get_post_stats",
    ]),
    period: z.enum(["7d", "30d", "90d", "12m"]).optional(),
    postId: z.string().uuid().optional(),
  }),
  summarize: () => "Analyses Vibe récupérées",
});

export const vibeSearchAgentTool = defineTool({
  ...requireAgentToolMetadata("vibe_search"),
  execute: async (input, context) => {
    try {
      return toolSuccess(
        await runVibeReadSocialTool({
          action: input.action,
          actor: { email: context.userEmail, userId: context.userId },
          limit: input.limit,
          query: input.query,
        })
      );
    } catch (err) {
      return toolFailure(
        "vibe_search_error",
        err instanceof Error ? err.message : "Recherche Vibe indisponible."
      );
    }
  },
  schema: z.object({
    action: z.enum(["search_posts", "analyze_trends"]),
    limit: z.number().int().min(1).max(20).optional(),
    query: z.string().max(160).optional(),
  }),
  summarize: () => "Recherche Vibe effectuée",
});

export const vibeCreatePostAgentTool = defineTool({
  ...requireAgentToolMetadata("vibe_create_post"),
  execute: async (input, context) => {
    try {
      return toolSuccess(
        await runVibeWriteSocialTool({
          action: "create_post",
          actor: { email: context.userEmail, userId: context.userId },
          args: {
            content: input.content,
            format: input.format ?? "micro_text",
            ...(input.mediaUrl ? { media_url: input.mediaUrl } : {}),
          },
        })
      );
    } catch (err) {
      return toolFailure(
        "vibe_post_error",
        err instanceof Error ? err.message : "Publication Vibe impossible."
      );
    }
  },
  schema: z.object({
    content: z.string().min(1).max(2000),
    format: z.string().max(40).optional(),
    mediaUrl: z.string().url().optional(),
  }),
  summarize: () => "Post publié sur Vibe",
});

export const vibeSendMessageAgentTool = defineTool({
  ...requireAgentToolMetadata("vibe_send_message"),
  execute: async (input, context) => {
    try {
      return toolSuccess(
        await runVibeWriteSocialTool({
          action: "send_message",
          actor: { email: context.userEmail, userId: context.userId },
          args: { content: input.content, username: input.username },
        })
      );
    } catch (err) {
      return toolFailure(
        "vibe_dm_error",
        err instanceof Error ? err.message : "Envoi du message Vibe impossible."
      );
    }
  },
  schema: z.object({
    content: z.string().min(1).max(2000),
    username: z.string().min(1).max(64),
  }),
  summarize: () => "Message privé envoyé sur Vibe",
});

export const vibeInteractAgentTool = defineTool({
  ...requireAgentToolMetadata("vibe_interact"),
  execute: async (input, context) => {
    try {
      return toolSuccess(
        await runVibeWriteSocialTool({
          action: input.action,
          actor: { email: context.userEmail, userId: context.userId },
          args: {
            ...(input.postId ? { post_id: input.postId } : {}),
            ...(input.username ? { username: input.username } : {}),
            ...(input.active === undefined
              ? {}
              : input.action === "like_post"
                ? { like: input.active }
                : input.action === "bookmark_post"
                  ? { bookmark: input.active }
                  : { follow: input.active }),
          },
        })
      );
    } catch (err) {
      return toolFailure(
        "vibe_interact_error",
        err instanceof Error ? err.message : "Action Vibe impossible."
      );
    }
  },
  schema: z.object({
    action: z.enum([
      "like_post",
      "bookmark_post",
      "follow_user",
      "delete_post",
    ]),
    active: z.boolean().optional(),
    postId: z.string().uuid().optional(),
    username: z.string().max(64).optional(),
  }),
  summarize: () => "Interaction Vibe effectuée",
});
