"use client";

import { Loader2Icon, SendIcon, TerminalIcon } from "@mdevs/icons";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { MayComputerUserInputPayload } from "@/lib/may/computer/constants";

type LocalTerminalEntry = {
  command: string;
  exitCode?: number;
  id: number;
  message?: string;
  pending?: boolean;
  stderr?: string;
  stdout?: string;
};

/**
 * Vue terminal live éphémère (64 Ko max en `/tmp/may-live/<canal>/terminal.log`).
 * La saisie manuelle affiche un écho local immédiat et la sortie retournée,
 * sans jamais persister la commande brute en base ni dans l'audit.
 */
export function ComputerTerminalView({
  canInteract,
  onInput,
  readOnly,
  terminalTail,
}: {
  canInteract: boolean;
  onInput: (input: MayComputerUserInputPayload) => Promise<{
    data?: Record<string, unknown>;
    message?: string;
    ok: boolean;
  }>;
  readOnly: boolean;
  terminalTail: string | null;
}) {
  const [command, setCommand] = useState("");
  const [running, setRunning] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [localEntries, setLocalEntries] = useState<LocalTerminalEntry[]>([]);
  const nextEntryIdRef = useRef(1);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (autoScroll && (terminalTail || localEntries.length > 0)) {
      endRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
    }
  }, [autoScroll, localEntries, terminalTail]);

  const handleRun = async () => {
    const trimmed = command.trim();
    if (!trimmed || !canInteract || running) return;
    const entryId = nextEntryIdRef.current++;
    setLocalEntries((prev) => [
      ...prev.slice(-39),
      { command: trimmed, id: entryId, pending: true },
    ]);
    setCommand("");
    setRunning(true);
    try {
      const res = await onInput({ action: "terminal", command: trimmed });
      const data = res.data ?? {};
      const stdout = typeof data.stdout === "string" ? data.stdout : "";
      const stderr = typeof data.stderr === "string" ? data.stderr : "";
      const exitCode =
        typeof data.exitCode === "number" ? data.exitCode : undefined;
      setLocalEntries((prev) =>
        prev.map((entry) =>
          entry.id === entryId
            ? {
                ...entry,
                exitCode,
                message: res.ok
                  ? undefined
                  : (res.message ?? "Erreur d'exécution."),
                pending: false,
                stderr,
                stdout,
              }
            : entry
        )
      );
    } finally {
      setRunning(false);
    }
  };

  const hasRemoteTail = Boolean(terminalTail && terminalTail.trim().length > 0);
  const hasLocal = localEntries.length > 0;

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

      <div className="h-64 space-y-2 overflow-y-auto overscroll-contain rounded-xl border border-border/60 bg-muted/40 p-3 font-mono text-[11.5px] leading-relaxed text-foreground">
        {hasRemoteTail ? (
          <pre className="whitespace-pre-wrap break-words">{terminalTail}</pre>
        ) : null}
        {hasLocal ? (
          <div className="space-y-1.5 border-t border-border/40 pt-2">
            {localEntries.map((entry) => (
              <div className="space-y-0.5" key={entry.id}>
                <p className="font-semibold text-foreground">
                  $ {entry.command}
                </p>
                {entry.pending ? (
                  <p className="text-muted-foreground">Exécution…</p>
                ) : null}
                {entry.stdout ? (
                  <pre className="whitespace-pre-wrap break-words text-foreground">
                    {entry.stdout}
                  </pre>
                ) : null}
                {entry.stderr ? (
                  <pre className="whitespace-pre-wrap break-words text-destructive">
                    {entry.stderr}
                  </pre>
                ) : null}
                {entry.message ? (
                  <p className="text-destructive">{entry.message}</p>
                ) : null}
                {typeof entry.exitCode === "number" ? (
                  <p className="text-[10.5px] text-muted-foreground">
                    [exit {entry.exitCode}]
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
        {!hasRemoteTail && !hasLocal ? (
          <p className="font-sans text-xs text-muted-foreground">
            Aucune sortie terminal pour la session en cours.
          </p>
        ) : null}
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
