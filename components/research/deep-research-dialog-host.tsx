"use client";

import { XIcon } from "@mdevs/icons";
import { useRouter } from "next/navigation";
import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { revalidateChatHistories } from "@/hooks/revalidate-chat-histories";
import type { AgentMode } from "@/lib/agent/channel";
import type { IntegrationStatus } from "@/lib/integrations/status";
import { fetcher } from "@/lib/utils";
import { DeepResearchChatCard } from "./deep-research-chat-card";
import {
  type ConnectedConnectorChoice,
  DeepResearchLaunchDialog,
} from "./deep-research-launch-dialog";

/**
 * Hôte léger pour le lancement Deep Research :
 * - En modes Chat / Agent / Plan : ferme la fenêtre, rafraîchit l'historique
 *   et ouvre la conversation `/chat/[id]` dédiée (aucune modale bloquante).
 * - En mode May (sans redirection hors du fil unique) : affiche un panneau
 *   flottant non bloquant dans le coin inférieur droit.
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
  const router = useRouter();
  const [floatingJobId, setFloatingJobId] = useState<string | null>(null);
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
                : item.provider === "canva"
                  ? "Canva"
                  : item.provider === "cloudflare"
                    ? "Cloudflare"
                    : item.provider === "discord"
                      ? "Discord"
                      : item.provider,
    }));

  return (
    <>
      <DeepResearchLaunchDialog
        chatId={chatId}
        connectedConnectors={connectedConnectors}
        initialQuery={initialQuery}
        mode={mode}
        onLaunched={(jobId, targetChatId) => {
          if (targetChatId) {
            void revalidateChatHistories();
            router.push(`/chat/${targetChatId}`);
            return;
          }
          setFloatingJobId(jobId);
        }}
        onOpenChange={onOpenChange}
        open={open}
      />

      {floatingJobId ? (
        <div className="fixed right-4 bottom-4 z-40 max-h-[75vh] w-[min(calc(100vw-2rem),460px)] overflow-y-auto rounded-2xl shadow-[var(--shadow-float)]">
          <div className="relative">
            <Button
              aria-label="Fermer le suivi de recherche"
              className="absolute top-3 right-3 z-10 size-7"
              onClick={() => setFloatingJobId(null)}
              size="icon"
              type="button"
              variant="ghost"
            >
              <XIcon className="size-4" />
            </Button>
            <DeepResearchChatCard jobId={floatingJobId} />
          </div>
        </div>
      ) : null}
    </>
  );
}
