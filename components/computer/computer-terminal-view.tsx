"use client";

import { Loader2Icon, SendIcon, TerminalIcon } from "@mdevs/icons";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { MayComputerUserInputPayload } from "@/lib/may/computer/constants";

/**
 * Vue terminal live éphémère (64 Ko max en `/tmp/may-live/terminal.log`).
 * La saisie manuelle n'est activée que lorsque l'utilisateur détient la main
 * et hors mode Plan.
 */
export function ComputerTerminalView({
  canInteract,
  onInput,
  readOnly,
  terminalTail,
}: {
  canInteract: boolean;
  onInput: (input: MayComputerUserInputPayload) => Promise<{ ok: boolean }>;
  readOnly: boolean;
  terminalTail: string | null;
}) {
  const [command, setCommand] = useState("");
  const [running, setRunning] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (autoScroll && terminalTail) {
      endRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
    }
  }, [autoScroll, terminalTail]);

  const handleRun = async () => {
    const trimmed = command.trim();
    if (!trimmed || !canInteract || running) return;
    setRunning(true);
    try {
      const res = await onInput({ action: "terminal", command: trimmed });
      if (res.ok) {
        setCommand("");
      }
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <TerminalIcon className="size-3.5" />
          Sortie éphémère de session (non archivée)
        </span>
        <button
          className="cursor-pointer underline-offset-2 hover:text-foreground hover:underline"
          onClick={() => setAutoScroll((prev) => !prev)}
          type="button"
        >
          {autoScroll ? "Défilement auto : oui" : "Défilement auto : non"}
        </button>
      </div>

      <div className="h-64 overflow-y-auto overscroll-contain rounded-xl border border-border/60 bg-muted/40 p-3 font-mono text-[11.5px] leading-relaxed text-foreground">
        {terminalTail && terminalTail.trim().length > 0 ? (
          <pre className="whitespace-pre-wrap break-words">{terminalTail}</pre>
        ) : (
          <p className="font-sans text-xs text-muted-foreground">
            Aucune sortie terminal pour la session en cours.
          </p>
        )}
        <div ref={endRef} />
      </div>

      {canInteract ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void handleRun();
          }}
        >
          <Input
            aria-label="Commande terminal"
            className="field-input h-9 flex-1 font-mono text-xs"
            disabled={running}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="ls -la /workspace"
            value={command}
          />
          <Button disabled={running || !command.trim()} size="sm" type="submit">
            {running ? (
              <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
            ) : (
              <SendIcon className="mr-1.5 size-3.5" />
            )}
            Exécuter
          </Button>
        </form>
      ) : (
        <p className="surface-muted px-2.5 py-2 text-[11px] text-muted-foreground">
          {readOnly
            ? "Mode Plan en lecture seule : l'exécution manuelle de commandes est désactivée."
            : "Cliquez sur « Prendre le contrôle » pour exécuter des commandes manuelles dans l'espace isolé (5 min max, réseau isolé)."}
        </p>
      )}
    </div>
  );
}
