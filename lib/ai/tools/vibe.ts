import { tool } from "ai";
import { z } from "zod";
import {
  runVibeAnalyticsTool,
  runVibeReadSocialTool,
  runVibeWriteSocialTool,
  type VibeActorIdentity,
} from "@/lib/tools/vibe-tools";

/**
 * Outils Vibe natifs pour le mode Chat :
 * - Lecture : `vibeStats`, `vibeAnalytics`, `vibeSearch`
 * - Écriture (approbation explicite obligatoire via `needsApproval`) :
 *   `vibeCreatePost`, `vibeSendMessage`, `vibeInteract`.
 */

export function createVibeChatTools(actor: VibeActorIdentity) {
  return {
    vibeAnalytics: tool({
      description:
        "Analyse les performances créateur sur Vibe (audience, meilleurs créneaux de publication, comparaison de périodes, formats, hashtags, activité DM ou statistiques d'un post).",
      execute: async (input) =>
        runVibeAnalyticsTool({
          action: input.action,
          actor,
          period: input.period,
          postId: input.postId,
        }),
      inputSchema: z.object({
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
    }),

    vibeCreatePost: tool({
      description:
        "Publie un nouveau post sur le réseau social Vibe. Exige toujours l'approbation explicite de l'utilisateur avant publication.",
      execute: async (input) =>
        runVibeWriteSocialTool({
          action: "create_post",
          actor,
          args: {
            content: input.content,
            format: input.format ?? "micro_text",
            ...(input.mediaUrl ? { media_url: input.mediaUrl } : {}),
          },
        }),
      inputSchema: z.object({
        content: z.string().min(1).max(2000),
        format: z.string().max(40).optional(),
        mediaUrl: z.string().url().optional(),
      }),
      needsApproval: true,
    }),

    vibeInteract: tool({
      description:
        "Effectue une interaction sociale sur Vibe (liker, enregistrer en favori, suivre/ne plus suivre un compte ou supprimer sa propre publication). Exige toujours l'approbation explicite.",
      execute: async (input) =>
        runVibeWriteSocialTool({
          action: input.action,
          actor,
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
        }),
      inputSchema: z.object({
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
      needsApproval: true,
    }),

    vibeSearch: tool({
      description:
        "Recherche des publications sur Vibe ou consulte les tendances de la plateforme (hashtags actifs).",
      execute: async (input) =>
        runVibeReadSocialTool({
          action: input.action,
          actor,
          limit: input.limit,
          query: input.query,
        }),
      inputSchema: z.object({
        action: z.enum(["search_posts", "analyze_trends"]),
        limit: z.number().int().min(1).max(20).optional(),
        query: z.string().max(160).optional(),
      }),
    }),

    vibeSendMessage: tool({
      description:
        "Envoie un message privé sur Vibe à un autre compte (@username). Exige toujours l'approbation explicite avant envoi.",
      execute: async (input) =>
        runVibeWriteSocialTool({
          action: "send_message",
          actor,
          args: {
            content: input.content,
            username: input.username,
          },
        }),
      inputSchema: z.object({
        content: z.string().min(1).max(2000),
        username: z.string().min(1).max(64),
      }),
      needsApproval: true,
    }),

    vibeStats: tool({
      description:
        "Consulte le profil Vibe de l'utilisateur connecté (abonnés, abonnements, total de publications) et ses dernières notifications Vibe.",
      execute: async (input) =>
        runVibeReadSocialTool({
          action: input.includeNotifications
            ? "get_notifications"
            : "get_account_stats",
          actor,
        }),
      inputSchema: z.object({
        includeNotifications: z.boolean().optional(),
      }),
    }),
  };
}
