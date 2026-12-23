import { tool } from "ai";
import { z } from "zod";
import { getIntegrationProvider } from "@/lib/integrations/providers";
import type {
  PluginDefinition,
  PluginManifest,
  PluginToolDeps,
} from "../../../core/types";
import {
  bearerFor,
  callAuthorized,
  clampLimit,
  encodeSegment,
} from "../../../shared/authorized-api";
import {
  asRecord,
  jsonRecords,
  readBearer,
  textField,
} from "../../../shared/bearer-read";
import { sourceRef, truncateText } from "../../../shared/public-api";
import manifest from "./index.json";

const descriptor = getIntegrationProvider("todoist")!;
const BASE = "https://api.todoist.com/rest/v2";

function formatTask(row: Record<string, unknown>) {
  const due = asRecord(row.due);
  const priority = typeof row.priority === "number" ? row.priority : undefined;
  return {
    content: textField(row.content, 200),
    description: truncateText(row.description, 600),
    dueDate: textField(due?.date, 40),
    dueString: textField(due?.string, 80),
    id: textField(row.id, 80),
    isCompleted: Boolean(row.is_completed),
    labels: Array.isArray(row.labels)
      ? row.labels
          .filter((item): item is string => typeof item === "string")
          .slice(0, 10)
      : [],
    priority: priority ?? null,
    projectId: textField(row.project_id, 80),
    url: textField(row.url, 300),
  };
}

function todoistListProjects(deps: PluginToolDeps) {
  return tool({
    description: "Liste les projets Todoist du compte connecté.",
    execute: async ({ maxResults }) => {
      const cap = clampLimit(maxResults, 25, 50);
      const result = await readBearer({
        base: BASE,
        deps,
        descriptor,
        path: "/projects",
        providerId: "todoist",
      });
      if (!result.ok) return { error: result.error };
      const projects = jsonRecords(result.data)
        .slice(0, cap)
        .map((row) => ({
          id: textField(row.id, 80),
          isFavorite: Boolean(row.is_favorite),
          isInbox: Boolean(row.is_inbox_project),
          name: textField(row.name, 140),
          url: textField(row.url, 300),
        }));
      return {
        projects,
        source: sourceRef(`${BASE}/projects`, "Projets Todoist"),
        total: projects.length,
      };
    },
    inputSchema: z.object({
      maxResults: z.number().int().min(1).max(50).default(25),
    }),
  });
}

function todoistListTasks(deps: PluginToolDeps) {
  return tool({
    description:
      "Liste les tâches actives Todoist, filtrables par identifiant de projet ou filtre Todoist (ex. today, overdue, p1).",
    execute: async ({ filter, maxResults, projectId }) => {
      const cap = clampLimit(maxResults, 25, 50);
      const result = await readBearer({
        base: BASE,
        deps,
        descriptor,
        path: "/tasks",
        providerId: "todoist",
        query: {
          filter: filter?.trim() || undefined,
          project_id: projectId?.trim() || undefined,
        },
      });
      if (!result.ok) return { error: result.error };
      const tasks = jsonRecords(result.data).slice(0, cap).map(formatTask);
      return {
        source: sourceRef(`${BASE}/tasks`, "Tâches Todoist"),
        tasks,
        total: tasks.length,
      };
    },
    inputSchema: z.object({
      filter: z.string().trim().max(120).optional(),
      maxResults: z.number().int().min(1).max(50).default(25),
      projectId: z.string().trim().max(80).optional(),
    }),
  });
}

function todoistGetTask(deps: PluginToolDeps) {
  return tool({
    description: "Lit le détail complet d'une tâche Todoist par identifiant.",
    execute: async ({ taskId }) => {
      const cleanId = encodeSegment(taskId);
      const result = await readBearer({
        base: BASE,
        deps,
        descriptor,
        path: `/tasks/${cleanId}`,
        providerId: "todoist",
      });
      if (!result.ok) return { error: result.error };
      const record = asRecord(result.data);
      if (!record) {
        return { error: `Tâche Todoist introuvable : « ${taskId} ».` };
      }
      const task = formatTask(record);
      return {
        source: sourceRef(
          task.url ?? `${BASE}/tasks/${cleanId}`,
          task.content ?? "Tâche Todoist"
        ),
        task,
      };
    },
    inputSchema: z.object({
      taskId: z.string().trim().min(1).max(80),
    }),
  });
}

function todoistCreateTask(deps: PluginToolDeps) {
  return tool({
    description:
      "Crée une nouvelle tâche Todoist. Écriture soumise à approbation dans l'Agent.",
    execute: async ({
      content,
      description,
      dueString,
      priority,
      projectId,
    }) => {
      const token = await bearerFor(deps, "todoist");
      if (!token.ok) return { error: token.error };
      const payload: Record<string, unknown> = {
        content: content.trim(),
      };
      if (description?.trim()) payload.description = description.trim();
      if (dueString?.trim()) payload.due_string = dueString.trim();
      if (projectId?.trim()) payload.project_id = projectId.trim();
      if (typeof priority === "number") payload.priority = priority;

      const result = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: BASE,
        body: JSON.stringify(payload),
        descriptor,
        headers: { "Content-Type": "application/json" },
        method: "POST",
        path: "/tasks",
        signal: deps.signal,
      });
      if (!result.ok) return { error: result.error };
      const task = formatTask(result.data);
      return {
        created: true,
        source: sourceRef(
          task.url ?? `${BASE}/tasks`,
          task.content ?? "Tâche Todoist créée"
        ),
        task,
      };
    },
    inputSchema: z.object({
      content: z.string().trim().min(1).max(200),
      description: z.string().max(2000).optional(),
      dueString: z.string().trim().max(80).optional(),
      priority: z.number().int().min(1).max(4).optional(),
      projectId: z.string().trim().max(80).optional(),
    }),
  });
}

function todoistCompleteTask(deps: PluginToolDeps) {
  return tool({
    description:
      "Marque une tâche Todoist comme terminée. Écriture soumise à approbation dans l'Agent.",
    execute: async ({ taskId }) => {
      const token = await bearerFor(deps, "todoist");
      if (!token.ok) return { error: token.error };
      const cleanId = encodeSegment(taskId);
      const result = await callAuthorized<unknown>({
        accessToken: token.data,
        base: BASE,
        body: "",
        descriptor,
        method: "POST",
        path: `/tasks/${cleanId}/close`,
        signal: deps.signal,
      });
      if (!result.ok) return { error: result.error };
      return {
        completed: true,
        source: sourceRef(
          `https://app.todoist.com/app/task/${cleanId}`,
          "Tâche Todoist terminée"
        ),
        taskId: taskId.trim(),
      };
    },
    inputSchema: z.object({
      taskId: z.string().trim().min(1).max(80),
    }),
  });
}

export const todoistPlugin: PluginDefinition = {
  createTools: (deps) => ({
    todoistCompleteTask: todoistCompleteTask(deps),
    todoistCreateTask: todoistCreateTask(deps),
    todoistGetTask: todoistGetTask(deps),
    todoistListProjects: todoistListProjects(deps),
    todoistListTasks: todoistListTasks(deps),
  }),
  manifest: manifest as PluginManifest,
};
