"use client";

import { useState } from "react";
import useSWR from "swr";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AgentMode } from "@/lib/agent/channel";
import type { IntegrationStatus } from "@/lib/integrations/status";
import { fetcher } from "@/lib/utils";
import {
  type ConnectedConnectorChoice,
  DeepResearchLaunchDialog,
} from "./deep-research-launch-dialog";
import { DeepResearchProgressCard } from "./deep-research-progress-card";

/**
 * Hôte léger combinant la fenêtre de lancement Deep Research et la vue
 * de suivi/plan modifiable, utilisable depuis Chat, Agent, Plan et May.
 */
export function DeepResearchDialogHost({
  chatId,
  initialQuery = "",
  mode = "chat",
  onOpenChange,
  open,
}: {
  chatId?: string | null;
  initialQuery?: string;
  mode?: AgentMode;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const { data } = useSWR<{ integrations: IntegrationStatus[] }>(
    open ? "/api/integration" : null,
    fetcher
  );
  const connectedConnectors: ConnectedConnectorChoice[] = (
    data?.integrations ?? []
  )
    .filter((item) => item.connected && !item.needsReconnect)
    .map((item) => ({
      id: item.provider,
      label:
        item.provider === "github"
          ? "GitHub"
          : item.provider === "google"
            ? "Google"
            : item.provider === "notion"
              ? "Notion"
              : item.provider === "vercel"
                ? "Vercel"
                : item.provider,
    }));

  return (
    <>
      <DeepResearchLaunchDialog
        chatId={chatId}
        connectedConnectors={connectedConnectors}
        initialQuery={initialQuery}
        mode={mode}
        onLaunched={(jobId) => setActiveJobId(jobId)}
        onOpenChange={onOpenChange}
        open={open}
      />

      <Dialog
        onOpenChange={(next) => {
          if (!next) setActiveJobId(null);
        }}
        open={Boolean(activeJobId)}
      >
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Suivi de la recherche approfondie</DialogTitle>
          </DialogHeader>
          {activeJobId ? (
            <DeepResearchProgressCard jobId={activeJobId} />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
