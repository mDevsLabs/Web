"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { useCallback, useEffect, useState } from "react";
import type { ChatMessage } from "@/lib/types";

export function ToolApprovalActions({
  addToolApprovalResponse,
  approvalId,
  chatId,
  toolCallId,
  isAgent,
}: {
  addToolApprovalResponse: UseChatHelpers<ChatMessage>["addToolApprovalResponse"];
  approvalId: string;
  chatId?: string;
  toolCallId?: string;
  isAgent?: boolean;
}) {
  const [preview, setPreview] = useState<{
    enabled: boolean;
    preview?: {
      tool: string;
      target: string;
      effect: string;
      details?: string[];
    };
  } | null>(null);
  useEffect(() => {
    if (!isAgent || !chatId || !toolCallId) return;
    let cancelled = false;
    fetch(
      `/api/agent/runs?view=approvalPreview&chatId=${encodeURIComponent(chatId)}&toolCallId=${encodeURIComponent(toolCallId)}`
    )
      .then((response) =>
        response.ok ? response.json() : Promise.reject(new Error("preview"))
      )
      .then((value) => {
        if (!cancelled) setPreview(value);
      })
      .catch(() => {
        if (!cancelled) setPreview({ enabled: true });
      });
    return () => {
      cancelled = true;
    };
  }, [isAgent, chatId, toolCallId]);
  const handleDeny = useCallback(() => {
    addToolApprovalResponse({
      approved: false,
      id: approvalId,
      reason: "L'action a été refusée par l'utilisateur.",
    });
  }, [addToolApprovalResponse, approvalId]);

  const handleAllow = useCallback(() => {
    addToolApprovalResponse({
      approved: true,
      id: approvalId,
    });
  }, [addToolApprovalResponse, approvalId]);

  return (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
      {preview?.enabled && preview.preview ? (
        <div className="w-full rounded-md bg-muted p-2 text-xs">
          <p className="font-medium">{preview.preview.tool}</p>
          <p>Cible: {preview.preview.target}</p>
          <p>Effet prévu: {preview.preview.effect}</p>
          {preview.preview.details?.length ? (
            <p className="mt-1 break-words text-muted-foreground">
              Paramètres: {preview.preview.details.join(" · ")}
            </p>
          ) : null}
        </div>
      ) : null}
      {preview?.enabled && !preview.preview ? (
        <p className="w-full text-xs text-destructive">
          Aperçu indisponible: l'accord est suspendu.
        </p>
      ) : null}
      <button
        className="rounded-md px-3 py-1.5 text-muted-foreground text-sm transition-colors hover:bg-muted hover:text-foreground"
        onClick={handleDeny}
        type="button"
      >
        Refuser
      </button>
      <button
        className="rounded-md bg-primary px-3 py-1.5 text-primary-foreground text-sm transition-colors hover:bg-primary/90"
        disabled={
          isAgent && (!preview || (preview.enabled && !preview.preview))
        }
        onClick={handleAllow}
        type="button"
      >
        Autoriser
      </button>
    </div>
  );
}
