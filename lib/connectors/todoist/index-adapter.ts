import "server-only";

import { safeFetchText } from "@/lib/web/safe-fetch";
import type {
  ConnectorIndexAdapter,
  IndexableConnectorItem,
} from "../index/types";

/**
 * Adaptateur d'indexation Todoist : indexe les métadonnées des tâches actives
 * (titre, description courte, échéance, priorité, lien) dans la limite du quota.
 */

async function syncTodoistTasks(params: {
  accessToken: string;
  maxItems: number;
}): Promise<{
  cursor: Record<string, unknown>;
  hasMore: boolean;
  items: IndexableConnectorItem[];
}> {
  const res = await safeFetchText("https://api.todoist.com/rest/v2/tasks", {
    allowedProtocols: ["https:"],
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${params.accessToken}`,
    },
    maxBytes: 512_000,
    maxRedirects: 0,
    method: "GET",
    timeoutMs: 12_000,
    tokenOriginAllowlist: ["https://api.todoist.com"],
  });
  if (!res.ok) {
    return {
      cursor: { syncedAt: new Date().toISOString() },
      hasMore: false,
      items: [],
    };
  }
  let rows: Record<string, unknown>[] = [];
  try {
    const parsed = JSON.parse(res.text) as unknown;
    rows = Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : [];
  } catch {
    rows = [];
  }
  const items: IndexableConnectorItem[] = rows
    .slice(0, params.maxItems)
    .flatMap((task) => {
      const id = String(task.id ?? "");
      if (!id) return [];
      const content = String(task.content ?? "Tâche sans titre").slice(0, 180);
      const description = String(task.description ?? "").slice(0, 600);
      const due = task.due as { string?: string; date?: string } | undefined;
      const dueLabel = due?.string ?? due?.date ?? "";
      const priority = typeof task.priority === "number" ? task.priority : null;
      return [
        {
          excerpt: [
            dueLabel ? `Échéance : ${dueLabel}` : "",
            priority
              ? `Priorité P${5 - Math.min(Math.max(priority, 1), 4)}`
              : "",
            description,
          ]
            .filter(Boolean)
            .join(" · ")
            .slice(0, 800),
          externalId: `task:${id}`,
          itemType: "todoist_task",
          metadata: {
            dueDate: due?.date ?? null,
            priority,
            projectId: task.project_id ?? null,
          },
          provider: "todoist",
          service: "todoist",
          sourceUpdatedAt:
            typeof task.created_at === "string"
              ? new Date(task.created_at)
              : null,
          title: content,
          url:
            typeof task.url === "string"
              ? task.url
              : `https://app.todoist.com/app/task/${encodeURIComponent(id)}`,
        },
      ];
    });
  return {
    cursor: { syncedAt: new Date().toISOString() },
    hasMore: false,
    items,
  };
}

export const todoistIndexAdapter: ConnectorIndexAdapter = {
  fetchDelta: ({ accessToken, maxItems }) =>
    syncTodoistTasks({ accessToken, maxItems }),
  fetchInitial: ({ accessToken, maxItems }) =>
    syncTodoistTasks({ accessToken, maxItems }),
  provider: "todoist",
  services: ["todoist"],
};
