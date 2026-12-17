"use client";

import useSWR from "swr";
import type { UnifiedAuditEntry } from "@/lib/tools-platform/audit";
import { fetcher } from "@/lib/utils";

type AuditResponse = { entries: UnifiedAuditEntry[] };

/**
 * Journal d'audit unifié mAI Tools (ToolExecution + McpLog, Q27).
 */
export default function AuditPanel() {
  const { data, isLoading } = useSWR<AuditResponse>(
    "/api/tools/audit?limit=80",
    fetcher
  );
  const entries = data?.entries ?? [];

  if (isLoading) {
    return (
      <div className="text-sm text-muted-foreground">
        Chargement du journal d&apos;audit…
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className="surface-card text-sm text-muted-foreground">
        Aucune exécution d&apos;outil enregistrée pour le moment.
      </div>
    );
  }

  return (
    <div className="surface-card overflow-x-auto p-0">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-border/60 text-muted-foreground">
          <tr>
            <th className="px-4 py-2.5 font-medium">Date</th>
            <th className="px-4 py-2.5 font-medium">Outil</th>
            <th className="px-4 py-2.5 font-medium">Canal</th>
            <th className="px-4 py-2.5 font-medium">Statut</th>
            <th className="px-4 py-2.5 font-medium">Approbation</th>
            <th className="px-4 py-2.5 font-medium">Durée</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/40">
          {entries.map((entry) => (
            <tr key={`${entry.source}-${entry.id}`}>
              <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">
                {new Date(entry.createdAt).toLocaleString("fr-FR")}
              </td>
              <td className="px-4 py-2 font-mono text-foreground">
                {entry.toolName}
              </td>
              <td className="px-4 py-2 text-muted-foreground">
                {entry.channel ?? entry.source}
              </td>
              <td className="px-4 py-2">
                <span
                  className={
                    entry.status === "completed"
                      ? "text-success"
                      : entry.status === "failed" || entry.status === "denied"
                        ? "text-destructive"
                        : "text-warning"
                  }
                >
                  {entry.status}
                </span>
              </td>
              <td className="px-4 py-2 text-muted-foreground">
                {entry.approvalStatus}
              </td>
              <td className="px-4 py-2 text-muted-foreground">
                {entry.durationMs === null ? "—" : `${entry.durationMs} ms`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
