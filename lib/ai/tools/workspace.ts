import { tool } from "ai";
import { z } from "zod";
import { wrapUntrustedContent } from "@/lib/security/untrusted-content";
import { computeTextStats, parseRssItems } from "@/lib/tools/shared-utils";
import {
  createPlanningData,
  createSearchAlertData,
  deletePlanningData,
  deleteSearchAlertData,
  listPlanningData,
  listSearchAlertsData,
  listUserAgentsData,
  listUserNotificationsData,
  listUserSkillsData,
  pauseSearchAlertData,
  searchWorkspaceData,
} from "@/lib/tools/workspace-extra-tools";
import { safeFetchText } from "@/lib/web/safe-fetch";

/**
 * Outils complémentaires d'espace de travail pour le mode Chat (parité avec
 * Agent/Plan et May) : notifications, agents, skills, recherche workspace,
 * flux RSS, stats de texte, planification et veilles Search.
 */

export function createWorkspaceChatTools(params: { userId: string }) {
  const { userId } = params;

  return {
    fetchRss: tool({
      description:
        "Lit les derniers articles d'un flux RSS ou Atom public (protégé contre SSRF).",
      execute: async (input) => {
        const fetched = await safeFetchText(input.url, {
          allowedProtocols: ["http:", "https:"],
          headers: {
            Accept: "application/rss+xml, application/atom+xml, text/xml;q=0.9",
            "User-Agent": "mAI/1.0",
          },
          maxBytes: 400_000,
          maxRedirects: 3,
          timeoutMs: 8000,
        });
        if (!fetched.ok) {
          return { error: `Flux inaccessible (${fetched.error}).`, ok: false };
        }
        const items = parseRssItems(
          fetched.text,
          Math.min(input.limit ?? 8, 15)
        );
        return {
          items: items.map((item) => ({
            ...item,
            summary: wrapUntrustedContent(item.summary, 320),
          })),
          ok: true,
        };
      },
      inputSchema: z.object({
        limit: z.number().int().min(1).max(15).optional(),
        url: z.string().url(),
      }),
    }),

    listAgents: tool({
      description:
        "Liste les modèles d'agents / bots personnalisés créés par l'utilisateur.",
      execute: async () => listUserAgentsData(userId),
      inputSchema: z.object({}),
    }),

    listNotifications: tool({
      description:
        "Consulte les dernières notifications mAI et Vibe de l'utilisateur (non lues ou récentes).",
      execute: async (input) =>
        listUserNotificationsData({
          limit: input.limit,
          unreadOnly: input.unreadOnly,
          userId,
        }),
      inputSchema: z.object({
        limit: z.number().int().min(1).max(30).optional(),
        unreadOnly: z.boolean().optional(),
      }),
    }),

    listPlanning: tool({
      description:
        "Liste les envois et tâches récurrentes configurés dans mAI Planification.",
      execute: async () => listPlanningData(userId),
      inputSchema: z.object({}),
    }),

    listSearchAlerts: tool({
      description:
        "Liste les alertes de veille automatiques mAI Search de l'utilisateur.",
      execute: async () => listSearchAlertsData(userId),
      inputSchema: z.object({}),
    }),

    listSkills: tool({
      description:
        "Liste les Skills (compétences) configurés par l'utilisateur dans mAI.",
      execute: async () => listUserSkillsData(userId),
      inputSchema: z.object({}),
    }),

    managePlanning: tool({
      description:
        "Crée ou supprime un envoi planifié dans mAI Planification. Exige toujours l'approbation explicite.",
      execute: async (input) => {
        if (input.action === "delete" && input.id) {
          return deletePlanningData({ id: input.id, userId });
        }
        return createPlanningData({
          dayOfMonth: input.dayOfMonth,
          hour: input.hour,
          minute: input.minute,
          prompt: input.prompt,
          recurrence: input.recurrence,
          title: input.title,
          userId,
        });
      },
      inputSchema: z.object({
        action: z.enum(["create", "delete"]),
        dayOfMonth: z.number().int().min(1).max(31).optional(),
        hour: z.number().int().min(0).max(23).optional(),
        id: z.string().uuid().optional(),
        minute: z.number().int().min(0).max(59).optional(),
        prompt: z.string().max(4000).optional(),
        recurrence: z
          .enum(["none", "hourly", "daily", "weekly", "monthly"])
          .optional(),
        title: z.string().max(100).optional(),
      }),
      needsApproval: true,
    }),

    manageSearchAlerts: tool({
      description:
        "Crée, met en pause ou supprime une veille automatique mAI Search. Exige toujours l'approbation explicite.",
      execute: async (input) => {
        if (input.action === "delete" && input.id) {
          return deleteSearchAlertData({ id: input.id, userId });
        }
        if (input.action === "pause" && input.id) {
          return pauseSearchAlertData({ id: input.id, userId });
        }
        return createSearchAlertData({
          frequency: input.frequency,
          query: input.query ?? "",
          userId,
        });
      },
      inputSchema: z.object({
        action: z.enum(["create", "pause", "delete"]),
        frequency: z.enum(["daily", "weekly"]).optional(),
        id: z.string().uuid().optional(),
        query: z.string().max(240).optional(),
      }),
      needsApproval: true,
    }),

    searchWorkspace: tool({
      description:
        "Recherche en lecture seule dans les conversations, documents/Pages et projets mAI de l'utilisateur.",
      execute: async (input) =>
        searchWorkspaceData({ query: input.query, userId }),
      inputSchema: z.object({
        query: z.string().min(1).max(160),
      }),
    }),

    textStats: tool({
      description:
        "Calcule des statistiques précises sur un texte (mots, caractères, lignes, phrases, temps de lecture estimé).",
      execute: async (input) => computeTextStats(input.text),
      inputSchema: z.object({
        text: z.string().min(1).max(200_000),
      }),
    }),
  };
}
