"use client";

import {
  ArrowDownIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  ForwardIcon,
  XIcon,
} from "@mdevs/icons";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import { MayAvatar } from "@/components/may/may-avatar";
import type { MayComputerStatusState } from "@/components/may/may-shell-types";
import { Button } from "@/components/ui/button";
import type { MayThreadMessage } from "@/lib/may/contracts";
import { downloadMayMarkdown } from "@/lib/may/export-markdown";
import { cn } from "@/lib/utils";

/**
 * Bandeaux flottants et état vide du fil May : retour en bas, statut de
 * l'ordinateur, barre d'actions sur sélection multiple et message d'accueil.
 */

const EMPTY_PROMPTS = [
  "Résume mes priorités du jour",
  "Fais le point sur mes plugins",
  "Aide-moi à organiser ma semaine",
];

export function MayShellEmptyThread({
  assistantName,
  composerDisabled,
  onQuickPrompt,
}: {
  assistantName: string;
  composerDisabled: boolean;
  onQuickPrompt: (prompt: string) => void;
}) {
  return (
    <motion.div
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center justify-center py-16 text-center"
      initial={{ opacity: 0, y: 10 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      <MayAvatar
        alt={assistantName}
        interactive
        mood="coucou"
        priority
        state="breathing"
        variant="onboarding"
      />
      <p className="mt-4 text-base font-semibold text-foreground">
        Bonjour, je suis {assistantName}.
      </p>
      <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
        Je prépare votre premier briefing personnalisé… Vous pouvez déjà
        m&apos;écrire ici à tout moment.
      </p>
      {composerDisabled ? null : (
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {EMPTY_PROMPTS.map((prompt) => (
            <button
              className="chip text-xs transition-transform active:scale-95"
              key={prompt}
              onClick={() => onQuickPrompt(prompt)}
              type="button"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}
    </motion.div>
  );
}

export function MayShellScrollBottomButton({
  onClick,
  visible,
}: {
  onClick: () => void;
  visible: boolean;
}) {
  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          animate={{ opacity: 1, scale: 1, y: 0 }}
          className="absolute bottom-24 right-5 z-20"
          exit={{ opacity: 0, scale: 0.9, y: 10 }}
          initial={{ opacity: 0, scale: 0.9, y: 10 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          <Button
            aria-label="Revenir en bas du fil"
            className="rounded-full border-border/60 bg-card/90 shadow-[var(--shadow-float)] backdrop-blur-md transition-transform active:scale-90"
            onClick={onClick}
            size="icon-sm"
            type="button"
            variant="outline"
          >
            <ArrowDownIcon className="size-4" />
          </Button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export function MayShellComputerStatusBanner({
  computerStatus,
  onOpenComputer,
  onStop,
}: {
  computerStatus: MayComputerStatusState;
  onOpenComputer: () => void;
  onStop: () => void;
}) {
  const show = Boolean(
    computerStatus.incidentMessage ||
      computerStatus.stepSummary ||
      computerStatus.queuePosition
  );

  return (
    <AnimatePresence>
      {show ? (
        <motion.div
          animate={{ opacity: 1, y: 0 }}
          className="mx-auto mb-1.5 flex w-full max-w-3xl items-center justify-between gap-3 px-3 md:px-4"
          exit={{ opacity: 0, y: 6 }}
          initial={{ opacity: 0, y: 6 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          <div
            className={cn(
              "flex flex-1 items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs backdrop-blur-sm",
              computerStatus.incidentMessage
                ? "border-warning/40 bg-warning/10 text-warning"
                : "border-border/60 bg-muted/40 text-muted-foreground"
            )}
          >
            <div className="flex min-w-0 items-center gap-2">
              {computerStatus.incidentMessage ? null : (
                <span className="inline-block size-2 shrink-0 animate-pulse rounded-full bg-info" />
              )}
              <span className="truncate">
                {computerStatus.incidentMessage
                  ? computerStatus.incidentMessage
                  : computerStatus.queuePosition
                    ? `File d'attente : position ${computerStatus.queuePosition} · attente estimée ~${Math.max(1, Math.ceil((computerStatus.estimatedWaitSeconds ?? 60) / 60))} min`
                    : computerStatus.stepSummary}
              </span>
              {computerStatus.site && !computerStatus.incidentMessage ? (
                <span className="shrink-0 rounded-full border border-border/60 bg-background/80 px-2 py-0.5 text-[10px] font-medium text-foreground">
                  {computerStatus.site}
                </span>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                className="h-6 shrink-0 px-2 text-[11px]"
                onClick={onOpenComputer}
                size="sm"
                type="button"
                variant="ghost"
              >
                Voir la VM
              </Button>
              {computerStatus.active || computerStatus.queuePosition ? (
                <Button
                  className="h-6 shrink-0 px-2 text-[11px]"
                  onClick={onStop}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Arrêter
                </Button>
              ) : null}
            </div>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export function MayShellSelectionBar({
  filteredCount,
  onClear,
  onCopy,
  onForward,
  onToggleSelectAll,
  selectedCount,
  selectedMessages,
  selectionMode,
}: {
  filteredCount: number;
  onClear: () => void;
  onCopy: () => void;
  onForward: () => void;
  onToggleSelectAll: () => void;
  selectedCount: number;
  selectedMessages: MayThreadMessage[];
  selectionMode: boolean;
}) {
  return (
    <AnimatePresence>
      {selectionMode ? (
        <motion.div
          animate={{ opacity: 1, y: 0 }}
          className="mx-auto mb-1.5 flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 px-3 md:px-4"
          exit={{ opacity: 0, y: 8 }}
          initial={{ opacity: 0, y: 8 }}
          transition={{ duration: 0.16 }}
        >
          <div className="flex flex-1 flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/70 bg-card/95 px-3 py-2 text-xs shadow-[var(--shadow-float)] backdrop-blur-md">
            <div className="flex items-center gap-2 font-medium text-foreground">
              <CheckIcon className="size-3.5 text-info" />
              <span>{selectedCount} sélectionné(s)</span>
              <button
                className="cursor-pointer text-[11px] font-normal text-muted-foreground underline underline-offset-2 hover:text-foreground"
                onClick={onToggleSelectAll}
                type="button"
              >
                {selectedCount === filteredCount
                  ? "Tout désélectionner"
                  : "Tout sélectionner"}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <Button
                disabled={selectedCount === 0}
                onClick={onCopy}
                size="sm"
                type="button"
                variant="ghost"
              >
                <CopyIcon className="mr-1 size-3.5" />
                Copier
              </Button>
              <Button
                disabled={selectedCount === 0}
                onClick={() => {
                  downloadMayMarkdown(selectedMessages);
                  toast.success("Sélection exportée en Markdown.");
                }}
                size="sm"
                type="button"
                variant="ghost"
              >
                <DownloadIcon className="mr-1 size-3.5" />
                Export .md
              </Button>
              <Button
                disabled={selectedCount === 0}
                onClick={onForward}
                size="sm"
                type="button"
                variant="outline"
              >
                <ForwardIcon className="mr-1 size-3.5" />
                Vers Chat
              </Button>
              <Button
                aria-label="Quitter la sélection"
                onClick={onClear}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <XIcon className="size-3.5" />
              </Button>
            </div>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
