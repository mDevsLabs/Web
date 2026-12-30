"use client";

import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useCallback } from "react";
import { toast } from "sonner";
import type { MentionSelectPayload } from "@/components/chat/mention-menu";
import type { SlashCommand } from "@/components/chat/slash-commands";
import type { AgentRequestOptions } from "@/hooks/use-agent-chat";
import type { ProjectLite } from "@/hooks/use-projects";
import { resolveSlashCommandOutcome } from "@/lib/chat/slash-command-outcomes";
import { pagePath } from "@/lib/client/api-endpoints";
import { saveThemePreference } from "@/lib/theme/preference";

export type AgentComposerSlashSideEffect = {
  /** Export de la conversation courante en Markdown. Délégué à l'écran. */
  exportMarkdown: () => void;
  /** Retour à l'accueil avec une conversation vierge. */
  resetConversation: () => void;
};

/**
 * Traduit les sélections `@` et `/` du compositeur Agent en options de tâche
 * ou en effets d'interface partagés avec le Chat.
 */
export function useAgentComposerTriggersHandlers({
  chatId,
  mcpServerIds,
  mode,
  modelId,
  onOptionsChange,
  onProjectChange,
  onSlashSideEffect,
}: {
  chatId?: string | null;
  mcpServerIds: string[];
  mode: "agent" | "plan";
  modelId: string;
  onOptionsChange: (patch: Partial<AgentRequestOptions>) => void;
  onProjectChange: (project: ProjectLite | null) => void;
  onSlashSideEffect: AgentComposerSlashSideEffect;
}) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();

  const handleMentionSelection = useCallback(
    (payload: MentionSelectPayload) => {
      switch (payload.type) {
        case "agent":
          toast.success(
            `Assistant « ${payload.agent.name} » ciblé pour la tâche.`
          );
          break;
        case "memory":
          onOptionsChange({ memoryEnabled: true });
          toast.success("Mémoire activée pour la prochaine tâche.");
          break;
        case "project":
          onProjectChange(payload.project);
          toast.success(`Tâche reliée au projet : ${payload.project.name}`);
          break;
        case "skill":
          onOptionsChange({
            skillId: payload.skill.id,
            skillParams: null,
          });
          toast.success(`Compétence « ${payload.skill.name} » activée.`);
          break;
        case "mcp": {
          const serverId = payload.server.id;
          const nextServerIds = mcpServerIds.includes(serverId)
            ? mcpServerIds.filter((id) => id !== serverId)
            : [...mcpServerIds, serverId];
          onOptionsChange({ mcpServerIds: nextServerIds });
          toast.success(
            nextServerIds.includes(serverId)
              ? `Serveur MCP « ${payload.server.name} » activé.`
              : `Serveur MCP « ${payload.server.name} » désactivé.`
          );
          break;
        }
        case "plugin":
          toast.success(
            `Plugin « ${payload.plugin.name} » disponible pour cette tâche.`
          );
          break;
        case "system":
          if (payload.action === "web") {
            onOptionsChange({ forceWeb: true });
            toast.success("Recherche Web activée pour la prochaine tâche.");
          } else {
            toast.success(
              "Référence ajoutée — Agent s'appuiera sur ce contenu."
            );
          }
          break;
        default:
          toast.info(
            "Cet élément n'est pas encore pris en charge dans le mode Agent."
          );
          break;
      }
    },
    [mcpServerIds, onOptionsChange, onProjectChange]
  );

  const handleSlashSelection = useCallback(
    (command: SlashCommand) => {
      switch (command.action) {
        case "tool-audio":
          onOptionsChange({ audioEnabled: true });
          toast.success("Création audio activée pour la prochaine tâche.");
          return;
        case "tool-image":
          onOptionsChange({ imageEnabled: true });
          toast.success("Création d'image activée pour la prochaine tâche.");
          return;
        case "tool-memory":
          onOptionsChange({ memoryEnabled: true });
          toast.success("Mémoire activée pour la prochaine tâche.");
          return;
        case "tool-web":
          onOptionsChange({ forceWeb: true });
          toast.success("Recherche Web activée pour la prochaine tâche.");
          return;
        case "tasks":
          toast.info(
            mode === "plan"
              ? "Tâches est activé en permanence en mode Plan."
              : "Le mode Tâches est désormais dédié au mode Plan."
          );
          return;
        default:
          break;
      }

      const outcome = resolveSlashCommandOutcome({ action: command.action });
      switch (outcome.kind) {
        case "navigate":
          router.push(pagePath(outcome.href));
          return;
        case "reset":
          onSlashSideEffect.resetConversation();
          return;
        case "toggle_theme": {
          const next = resolvedTheme === "dark" ? "light" : "dark";
          setTheme(next);
          saveThemePreference(next);
          return;
        }
        case "open_search":
          window.dispatchEvent(new CustomEvent("open-search-dialog"));
          return;
        case "open_model_selector":
          document
            .querySelector<HTMLButtonElement>("[data-testid='model-selector']")
            ?.click();
          return;
        case "open_bot_selector": {
          const botSelector = document.querySelector<HTMLButtonElement>(
            "[data-testid='agent-composer-assistant-selector']"
          );
          if (botSelector) {
            botSelector.click();
          } else {
            router.push(pagePath("/agents"));
          }
          return;
        }
        case "export_markdown":
          onSlashSideEffect.exportMarkdown();
          return;
        case "compact_context": {
          if (!chatId) {
            toast.info(
              "Ouvrez une conversation active pour compacter son contexte."
            );
            return;
          }
          const loadingId = toast.loading("Compaction du contexte en cours…");
          void fetch(`/api/chat/${chatId}/compact`, {
            body: JSON.stringify({ modelId }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          })
            .then(async (res) => {
              const data = (await res.json().catch(() => null)) as {
                compactedCount?: number;
                message?: string;
                savedTokens?: number;
              } | null;
              if (!res.ok) {
                toast.error(data?.message ?? "La compaction a échoué.", {
                  id: loadingId,
                });
                return;
              }
              toast.success(
                (data?.compactedCount ?? 0) > 0
                  ? `Contexte compacté (${data?.compactedCount} message(s), ~${data?.savedTokens ?? 0} jetons économisés).`
                  : "Le contexte est déjà suffisamment compact.",
                { id: loadingId }
              );
            })
            .catch(() => {
              toast.error("Impossible de compacter le contexte.", {
                id: loadingId,
              });
            });
          return;
        }
        case "notice":
          toast.info(outcome.message);
          return;
        default:
          toast.info(
            `« /${command.name} » n'est pas pris en charge dans le mode Agent.`
          );
      }
    },
    [
      chatId,
      mode,
      modelId,
      onOptionsChange,
      onSlashSideEffect,
      resolvedTheme,
      router,
      setTheme,
    ]
  );

  return { handleMentionSelection, handleSlashSelection };
}
