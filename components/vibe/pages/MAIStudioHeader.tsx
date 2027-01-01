/**
 * En-tête du studio mAI dans Vibe (menu mobile, titre, sélecteur de modèle et
 * bascule d'approbation des outils).
 */

import {
  MenuIcon as Menu,
  ShieldAlertIcon as ShieldAlert,
  ShieldCheckIcon as ShieldCheck,
  SparklesIcon as Sparkles,
  SquarePenIcon as SquarePen,
} from "@mdevs/icons";
import type React from "react";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import { chatModels } from "@/lib/ai/models";

export const MAIStudioHeader: React.FC<{
  activeTitle?: string;
  autoApprove: boolean;
  onNewConversation: () => void;
  onOpenSidebar: () => void;
  onSelectModel: (modelId: string) => void;
  onToggleAutoApprove: () => void;
  resolvedTheme?: string;
  selectedModel: string;
}> = ({
  activeTitle,
  autoApprove,
  onNewConversation,
  onOpenSidebar,
  onSelectModel,
  onToggleAutoApprove,
  resolvedTheme,
  selectedModel,
}) => (
  <header className="sticky top-0 z-20 flex items-center justify-between border-b border-zinc-800 bg-black/80 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4 backdrop-blur-md">
    <div className="flex items-center gap-3">
      <button
        className="-ml-1 rounded-full p-2 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-white md:hidden"
        onClick={onOpenSidebar}
        title="Discussions mAI"
        type="button"
      >
        <Menu className="h-4 w-4" />
      </button>
      <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white font-black text-black">
        <Sparkles className="h-5 w-5 text-black" />
      </div>
      <div>
        <h1 className="text-base font-bold tracking-tight text-white">
          <span>mAI</span>
        </h1>
        <p className="max-w-[40vw] truncate text-xs text-zinc-400">
          {activeTitle || "Assistant IA unifié & modèles intelligents"}
        </p>
      </div>
    </div>

    <div className="flex items-center gap-2">
      <ModelSelectorCompact
        fallbackModels={chatModels}
        onModelChange={onSelectModel}
        popoverClassName={resolvedTheme}
        selectedModelId={selectedModel}
        side="bottom"
        source="chat"
        triggerClassName="h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 text-[var(--text-primary)] hover:bg-[var(--chat-hover)] vibe-dark:border-zinc-800 vibe-dark:bg-zinc-900/90 vibe-dark:text-zinc-200 vibe-dark:hover:bg-zinc-800 vibe-dark:hover:text-white"
        variant="compact"
      />

      <button
        className="rounded-full p-2 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-white"
        onClick={onNewConversation}
        title="Nouvelle discussion mAI"
        type="button"
      >
        <SquarePen className="h-4 w-4" />
      </button>

      <button
        className={`rounded-full p-2 transition-colors ${
          autoApprove
            ? "bg-amber-400/10 text-amber-400"
            : "text-zinc-400 hover:bg-zinc-900 hover:text-white"
        }`}
        onClick={onToggleAutoApprove}
        title={
          autoApprove
            ? "Auto-approbation des outils mAI activée"
            : "Approbation manuelle des outils mAI"
        }
        type="button"
      >
        {autoApprove ? (
          <ShieldAlert className="h-4 w-4" />
        ) : (
          <ShieldCheck className="h-4 w-4" />
        )}
      </button>
    </div>
  </header>
);
