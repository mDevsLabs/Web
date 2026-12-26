import { z } from "zod";
import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import { toolFailure, toolSuccess } from "@/lib/agent/types";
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
} from "@/lib/tools/workspace-extra-tools";

/** Outils complémentaires d'espace mAI (notifications, agents, skills, planning, veilles). */

export const listNotificationsAgentTool = defineTool({
  ...requireAgentToolMetadata("list_notifications"),
  execute: async (input, context) => {
    try {
      return toolSuccess(
        await listUserNotificationsData({
          limit: input.limit,
          unreadOnly: input.unreadOnly,
          userId: context.userId,
        })
      );
    } catch (err) {
      return toolFailure(
        "notifications_error",
        err instanceof Error ? err.message : "Notifications indisponibles."
      );
    }
  },
  schema: z.object({
    limit: z.number().int().min(1).max(30).optional(),
    unreadOnly: z.boolean().optional(),
  }),
  summarize: () => "Notifications consultées",
});

export const listAgentsAgentTool = defineTool({
  ...requireAgentToolMetadata("list_agents"),
  execute: async (_input, context) => {
    try {
      return toolSuccess(await listUserAgentsData(context.userId));
    } catch (err) {
      return toolFailure(
        "agents_error",
        err instanceof Error ? err.message : "Liste des agents indisponible."
      );
    }
  },
  schema: z.object({}),
  summarize: () => "Agents listés",
});

export const listSkillsAgentTool = defineTool({
  ...requireAgentToolMetadata("list_skills"),
  execute: async (_input, context) => {
    try {
      return toolSuccess(await listUserSkillsData(context.userId));
    } catch (err) {
      return toolFailure(
        "skills_error",
        err instanceof Error ? err.message : "Liste des skills indisponible."
      );
    }
  },
  schema: z.object({}),
  summarize: () => "Skills listés",
});

export const listPlanningAgentTool = defineTool({
  ...requireAgentToolMetadata("list_planning"),
  execute: async (_input, context) => {
    try {
      return toolSuccess(await listPlanningData(context.userId));
    } catch (err) {
      return toolFailure(
        "planning_error",
        err instanceof Error ? err.message : "Planifications indisponibles."
      );
    }
  },
  schema: z.object({}),
  summarize: () => "Planifications consultées",
});

export const managePlanningAgentTool = defineTool({
  ...requireAgentToolMetadata("manage_planning"),
  execute: async (input, context) => {
    try {
      if (input.action === "delete" && input.id) {
        return toolSuccess(
          await deletePlanningData({ id: input.id, userId: context.userId })
        );
      }
      return toolSuccess(
        await createPlanningData({
          dayOfMonth: input.dayOfMonth,
          hour: input.hour,
          minute: input.minute,
          prompt: input.prompt,
          recurrence: input.recurrence,
          title: input.title,
          userId: context.userId,
        })
      );
    } catch (err) {
      return toolFailure(
        "planning_write_error",
        err instanceof Error
          ? err.message
          : "Modification planification échouée."
      );
    }
  },
  schema: z.object({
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
  summarize: () => "Planification mise à jour",
});

export const listSearchAlertsAgentTool = defineTool({
  ...requireAgentToolMetadata("list_search_alerts"),
  execute: async (_input, context) => {
    try {
      return toolSuccess(await listSearchAlertsData(context.userId));
    } catch (err) {
      return toolFailure(
        "alerts_error",
        err instanceof Error ? err.message : "Alertes de veille indisponibles."
      );
    }
  },
  schema: z.object({}),
  summarize: () => "Alertes de veille consultées",
});

export const manageSearchAlertsAgentTool = defineTool({
  ...requireAgentToolMetadata("manage_search_alerts"),
  execute: async (input, context) => {
    try {
      if (input.action === "delete" && input.id) {
        return toolSuccess(
          await deleteSearchAlertData({ id: input.id, userId: context.userId })
        );
      }
      if (input.action === "pause" && input.id) {
        return toolSuccess(
          await pauseSearchAlertData({ id: input.id, userId: context.userId })
        );
      }
      return toolSuccess(
        await createSearchAlertData({
          frequency: input.frequency,
          query: input.query ?? "",
          userId: context.userId,
        })
      );
    } catch (err) {
      return toolFailure(
        "alerts_write_error",
        err instanceof Error ? err.message : "Action sur alerte échouée."
      );
    }
  },
  schema: z.object({
    action: z.enum(["create", "pause", "delete"]),
    frequency: z.enum(["daily", "weekly"]).optional(),
    id: z.string().uuid().optional(),
    query: z.string().max(240).optional(),
  }),
  summarize: () => "Alerte de veille mise à jour",
});
