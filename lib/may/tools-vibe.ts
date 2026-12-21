import "server-only";

import { tool } from "ai";
import { z } from "zod";
import type { MayGateWriteFn } from "@/lib/may/runtime-tools-core";
import {
  runVibeAnalyticsTool,
  runVibeReadSocialTool,
  runVibeWriteSocialTool,
} from "@/lib/tools/vibe-tools";

/**
 * Outils Vibe du runtime May :
 * - Lecture libre (statistiques, analytics, tendances, recherche)
 * - Écriture strictement verrouillée (`effect: "external_send"` / `"delete"` :
 *   jamais auto-approuvée, même si toutes les catégories sont activées).
 */
export function buildMayVibeTools(params: {
  email: string;
  gateWrite: MayGateWriteFn;
  userId: string;
}) {
  const { email, gateWrite, userId } = params;
  const actor = { email, userId };

  return {
    vibe_analytics: tool({
      description:
        "Analyse les statistiques créateur Vibe (audience, meilleurs horaires, comparaison de périodes, hashtags, formats, activité DM, post précis).",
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

    vibe_create_post: tool({
      description:
        "Publie un post sur Vibe. Requiert systématiquement l'approbation explicite de l'utilisateur.",
      execute: async (input) => {
        const gate = await gateWrite({
          category: "documents",
          dataSummary: input.content.slice(0, 140),
          effect: "external_send",
          effectDescription: "Publication publique d'un post sur Vibe",
          paramsPayload: {
            content: input.content,
            format: input.format ?? "micro_text",
          },
          title: "Publier sur Vibe",
          toolId: "may.vibe.create_post",
        });
        if (!gate.allowed) {
          return { approvalRequired: true, message: gate.message };
        }
        return runVibeWriteSocialTool({
          action: "create_post",
          actor,
          args: {
            content: input.content,
            format: input.format ?? "micro_text",
            ...(input.mediaUrl ? { media_url: input.mediaUrl } : {}),
          },
        });
      },
      inputSchema: z.object({
        content: z.string().min(1).max(2000),
        format: z.string().max(40).optional(),
        mediaUrl: z.string().url().optional(),
      }),
    }),

    vibe_interact: tool({
      description:
        "Interagit sur Vibe (like, favori, suivre/ne plus suivre ou supprimer sa propre publication). Requiert toujours l'approbation explicite.",
      execute: async (input) => {
        const gate = await gateWrite({
          category: "documents",
          dataSummary: `Action Vibe « ${input.action} »`,
          effect: input.action === "delete_post" ? "delete" : "external_send",
          effectDescription: `Action sociale sur Vibe (${input.action})`,
          paramsPayload: {
            action: input.action,
            active: input.active,
            postId: input.postId,
            username: input.username,
          },
          title: `Action Vibe : ${input.action}`,
          toolId: `may.vibe.${input.action}`,
        });
        if (!gate.allowed) {
          return { approvalRequired: true, message: gate.message };
        }
        return runVibeWriteSocialTool({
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
        });
      },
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
    }),

    vibe_search: tool({
      description:
        "Recherche des publications sur Vibe ou consulte les tendances récentes.",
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

    vibe_send_message: tool({
      description:
        "Envoie un message privé sur Vibe. Requiert systématiquement l'approbation explicite.",
      execute: async (input) => {
        const gate = await gateWrite({
          category: "documents",
          dataSummary: `DM à @${input.username} : ${input.content.slice(0, 100)}`,
          effect: "external_send",
          effectDescription: `Envoi d'un message privé à @${input.username} sur Vibe`,
          paramsPayload: {
            content: input.content,
            username: input.username,
          },
          title: `Envoyer un DM Vibe à @${input.username}`,
          toolId: "may.vibe.send_message",
        });
        if (!gate.allowed) {
          return { approvalRequired: true, message: gate.message };
        }
        return runVibeWriteSocialTool({
          action: "send_message",
          actor,
          args: { content: input.content, username: input.username },
        });
      },
      inputSchema: z.object({
        content: z.string().min(1).max(2000),
        username: z.string().min(1).max(64),
      }),
    }),

    vibe_stats: tool({
      description:
        "Consulte les statistiques de compte Vibe et les dernières notifications Vibe.",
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
