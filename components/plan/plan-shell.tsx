"use client";

import {
  ArrowRightIcon,
  EyeIcon,
  Loader2Icon,
  SendIcon,
  ShieldCheckIcon,
} from "@mdevs/icons";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { HomeModeSwitcher } from "@/components/chat/home-mode-switcher";
import { Button } from "@/components/ui/button";
import { useAgentMode } from "@/hooks/use-agent-mode";
import { useIsDesktopApp } from "@/hooks/use-is-desktop-app";
import {
  type AgentMode,
  PLAN_COMPOSER_ARIA_LABEL,
  PLAN_HOME_PLACEHOLDER,
  PLAN_HOME_TITLE,
} from "@/lib/agent/channel";

/**
 * Interface principale du mode Plan (Cloud & liaison vers Agent enfant).
 *
 * Plan est strictement en lecture seule côté serveur : aucune mutation externe,
 * aucun exécutable, aucune écriture projet. Le plan produit en Markdown
 * structuré peut être transmis à Agent via la création d'une conversation
 * enfant (`POST /api/chats/[id]/execute-plan`).
 */
export function PlanShell({
  onBlockedAgentSelect,
  onModeChange,
}: {
  onBlockedAgentSelect?: () => void;
  onModeChange: (next: AgentMode) => void;
}) {
  const router = useRouter();
  const { mode, setMode } = useAgentMode();
  const { isDesktop } = useIsDesktopApp();
  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState(false);
  const [executingInAgent, setExecutingInAgent] = useState(false);
  const [planChatId, setPlanChatId] = useState<string | null>(null);
  const [planMarkdown, setPlanMarkdown] = useState("");

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || running) {
      return;
    }

    setRunning(true);
    setPlanMarkdown("");
    try {
      const response = await fetch("/api/plan", {
        body: JSON.stringify({
          ...(planChatId ? { chatId: planChatId } : {}),
          prompt: trimmed,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });

      if (!response.ok) {
        const err = await response.json().catch(() => null);
        throw new Error(
          err?.message ?? "Impossible d'exécuter l'analyse en mode Plan."
        );
      }

      const returnedChatId = response.headers.get("X-Mai-Plan-Chat-Id");
      if (returnedChatId) {
        setPlanChatId(returnedChatId);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        const full = await response.text();
        setPlanMarkdown(full);
        return;
      }

      const decoder = new TextDecoder();
      let accumulated = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        accumulated += decoder.decode(value, { stream: true });
        setPlanMarkdown(accumulated);
      }
      setPrompt("");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Erreur lors de la génération du plan."
      );
    } finally {
      setRunning(false);
    }
  }

  async function handleExecuteInAgent() {
    if (!planChatId || !planMarkdown.trim() || executingInAgent) {
      return;
    }
    setExecutingInAgent(true);
    try {
      const res = await fetch(`/api/chats/${planChatId}/execute-plan`, {
        body: JSON.stringify({
          planMarkdown,
          runtime: isDesktop ? "local" : "cloud",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        if (payload?.code === "plan_required" && onBlockedAgentSelect) {
          onBlockedAgentSelect();
          return;
        }
        throw new Error(
          payload?.message ?? "Impossible de lancer l'exécution dans Agent."
        );
      }
      const data = (await res.json()) as { agentChatId: string };
      setMode("agent");
      toast.success("Conversation Agent créée avec le plan injecté.");
      router.push(`/chat/${data.agentChatId}`);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Impossible de basculer ce plan vers Agent."
      );
    } finally {
      setExecutingInAgent(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-3 py-8">
      <HomeModeSwitcher
        mode={mode}
        onBlockedAgentSelect={onBlockedAgentSelect}
        onModeChange={onModeChange}
      />

      <div className="flex flex-col items-center gap-2 text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-info/30 bg-info/10 px-3 py-1 text-xs font-medium text-info">
          <EyeIcon className="size-3.5" />
          Mode Plan · Lecture seule garantie côté serveur
        </span>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {PLAN_HOME_TITLE}
        </h1>
        <p className="max-w-xl text-xs leading-relaxed text-muted-foreground">
          Explorez vos ressources et construisez un plan structuré sans risque
          de modification. Vous pourrez ensuite le déléguer à Agent dans une
          conversation dédiée.
        </p>
      </div>

      <form
        className="surface-card flex flex-col gap-3"
        onSubmit={handleSubmit}
      >
        <textarea
          aria-label={PLAN_COMPOSER_ARIA_LABEL}
          className="field-input min-h-24 w-full resize-y py-2.5 text-sm"
          disabled={running}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={PLAN_HOME_PLACEHOLDER}
          value={prompt}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheckIcon className="size-3.5 text-success" />
            {isDesktop
              ? "Runtime Local Desktop (lecture seule)"
              : "Runtime Cloud (lecture seule, zéro VM)"}
          </span>
          <Button disabled={running || !prompt.trim()} size="sm" type="submit">
            {running ? (
              <>
                <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                Analyse en cours…
              </>
            ) : (
              <>
                <SendIcon className="mr-1.5 size-3.5" />
                Générer le plan
              </>
            )}
          </Button>
        </div>
      </form>

      {planMarkdown ? (
        <div className="surface-card flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
            <span className="text-sm font-semibold text-foreground">
              Plan d&apos;action généré
            </span>
            {planChatId ? (
              <Button
                disabled={executingInAgent || running}
                onClick={handleExecuteInAgent}
                size="sm"
                type="button"
              >
                {executingInAgent ? (
                  <>
                    <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                    Création du fil Agent…
                  </>
                ) : (
                  <>
                    Exécuter ce plan dans Agent
                    <ArrowRightIcon className="ml-1.5 size-3.5" />
                  </>
                )}
              </Button>
            ) : null}
          </div>
          <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-foreground">
            {planMarkdown}
          </pre>
        </div>
      ) : null}
    </div>
  );
}
