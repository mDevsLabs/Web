"use client";

import {
  ArrowDownIcon,
  CheckIcon,
  CopyIcon,
  Loader2Icon,
  Maximize2Icon,
  TerminalIcon,
  TrashIcon,
} from "@mdevs/icons";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { renderAnsiText, stripAnsi } from "@/components/computer/terminal-ansi";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { MayComputerUserInputPayload } from "@/lib/may/computer/constants";
import { cn } from "@/lib/utils";

type LocalTerminalEntry = {
  command: string;
  cwd: string;
  exitCode?: number;
  id: number;
  message?: string;
  pending?: boolean;
  stderr?: string;
  stdout?: string;
};

function formatPromptPath(cwd: string): string {
  if (cwd === "/workspace") return "~/workspace";
  if (cwd.startsWith("/workspace/")) {
    return `~/workspace/${cwd.slice("/workspace/".length)}`;
  }
  return cwd;
}

/**
 * Interface de terminal interactif pour la VM cloud :
 * - Invite inline (`mai@vm:~/workspace $`) avec suivi du répertoire courant (`cd`).
 * - Historique de commandes (`↑` / `↓`), `Ctrl+L` (effacer), `Ctrl+C` (annuler la saisie),
 *   `Ctrl+U` (vider la ligne) et commande locale `clear`.
 * - Rendu des couleurs ANSI, copie de la sortie, mode plein écran et suivi intelligent du bas.
 */
export function ComputerTerminalView({
  canInteract,
  onInput,
  readOnly,
  terminalTail,
  variant = "sidebar",
}: {
  canInteract: boolean;
  onInput: (input: MayComputerUserInputPayload) => Promise<{
    data?: Record<string, unknown>;
    message?: string;
    ok: boolean;
  }>;
  readOnly: boolean;
  terminalTail: string | null;
  variant?: "dialog" | "sidebar";
}) {
  const [command, setCommand] = useState("");
  const [cwd, setCwd] = useState("/workspace");
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [clearedRemoteLen, setClearedRemoteLen] = useState(0);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [localEntries, setLocalEntries] = useState<LocalTerminalEntry[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [historyCursor, setHistoryCursor] = useState<number | null>(null);
  const draftBeforeHistoryRef = useRef("");
  const nextEntryIdRef = useRef(1);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const modalScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const modalInputRef = useRef<HTMLInputElement | null>(null);

  const rawRemoteTail = terminalTail ?? "";
  useEffect(() => {
    if (rawRemoteTail.length < clearedRemoteLen) {
      setClearedRemoteLen(0);
    }
  }, [clearedRemoteLen, rawRemoteTail.length]);

  const visibleRemoteTail = useMemo(() => {
    if (!rawRemoteTail) return "";
    const sliced =
      clearedRemoteLen > 0
        ? rawRemoteTail.slice(clearedRemoteLen)
        : rawRemoteTail;
    return sliced.trim().length > 0 ? sliced : "";
  }, [clearedRemoteLen, rawRemoteTail]);

  const scrollToBottom = useCallback(() => {
    const target = fullscreen
      ? modalScrollContainerRef.current
      : scrollContainerRef.current;
    if (target) {
      target.scrollTop = target.scrollHeight;
      setIsAtBottom(true);
    }
  }, [fullscreen]);

  useEffect(() => {
    if (
      isAtBottom &&
      (localEntries.length >= 0 || visibleRemoteTail.length >= 0)
    ) {
      scrollToBottom();
    }
  }, [isAtBottom, localEntries, scrollToBottom, visibleRemoteTail]);

  const handleScroll = (el: HTMLDivElement) => {
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsAtBottom(distanceFromBottom <= 28);
  };

  const handleClear = useCallback(() => {
    setLocalEntries([]);
    setClearedRemoteLen(rawRemoteTail.length);
  }, [rawRemoteTail.length]);

  const handleCopyAll = async () => {
    const blocks: string[] = [];
    if (visibleRemoteTail) {
      blocks.push(stripAnsi(visibleRemoteTail));
    }
    for (const entry of localEntries) {
      blocks.push(`$ ${entry.command}`);
      if (entry.stdout) blocks.push(stripAnsi(entry.stdout));
      if (entry.stderr) blocks.push(stripAnsi(entry.stderr));
      if (entry.message) blocks.push(entry.message);
    }
    const text = blocks.join("\n").trim();
    if (!text) {
      toast.info("Aucune sortie à copier.");
      return;
    }
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
    toast.success("Sortie du terminal copiée.");
  };

  const handleRun = async () => {
    const trimmed = command.trim();
    if (!trimmed || !canInteract || running) return;

    setHistory((prev) =>
      prev.at(-1) === trimmed ? prev : [...prev.slice(-99), trimmed]
    );
    setHistoryCursor(null);
    draftBeforeHistoryRef.current = "";
    setCommand("");

    if (trimmed === "clear" || trimmed === "cls") {
      handleClear();
      return;
    }

    const entryId = nextEntryIdRef.current++;
    const currentCwd = cwd;
    setLocalEntries((prev) => [
      ...prev.slice(-79),
      { command: trimmed, cwd: currentCwd, id: entryId, pending: true },
    ]);
    setRunning(true);
    setIsAtBottom(true);

    try {
      const res = await onInput({
        action: "terminal",
        command: trimmed,
        cwd: currentCwd,
      });
      const data = res.data ?? {};
      const stdout = typeof data.stdout === "string" ? data.stdout : "";
      const stderr = typeof data.stderr === "string" ? data.stderr : "";
      const exitCode =
        typeof data.exitCode === "number" ? data.exitCode : undefined;
      if (typeof data.cwd === "string" && data.cwd.startsWith("/workspace")) {
        setCwd(data.cwd);
      }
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
      requestAnimationFrame(() => {
        (fullscreen ? modalInputRef.current : inputRef.current)?.focus();
      });
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      handleClear();
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === "c") {
      if (command.length > 0) {
        e.preventDefault();
        setCommand("");
        setHistoryCursor(null);
      }
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === "u") {
      e.preventDefault();
      setCommand("");
      setHistoryCursor(null);
      return;
    }
    if (e.key === "ArrowUp") {
      if (history.length === 0) return;
      e.preventDefault();
      if (historyCursor === null) {
        draftBeforeHistoryRef.current = command;
        const nextIdx = history.length - 1;
        setHistoryCursor(nextIdx);
        setCommand(history[nextIdx] ?? "");
      } else if (historyCursor > 0) {
        const nextIdx = historyCursor - 1;
        setHistoryCursor(nextIdx);
        setCommand(history[nextIdx] ?? "");
      }
      return;
    }
    if (e.key === "ArrowDown") {
      if (historyCursor === null) return;
      e.preventDefault();
      if (historyCursor < history.length - 1) {
        const nextIdx = historyCursor + 1;
        setHistoryCursor(nextIdx);
        setCommand(history[nextIdx] ?? "");
      } else {
        setHistoryCursor(null);
        setCommand(draftBeforeHistoryRef.current);
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      void handleRun();
    }
  };

  const promptPath = formatPromptPath(cwd);
  const hasOutput = Boolean(visibleRemoteTail) || localEntries.length > 0;

  const renderTerminalBody = (inModal: boolean) => (
    <div
      className={cn(
        "relative flex flex-col overflow-hidden rounded-xl border border-border/70 bg-zinc-950 text-zinc-100 shadow-xs",
        inModal
          ? "h-[72dvh]"
          : variant === "dialog"
            ? "h-[360px]"
            : "h-full min-h-[320px]"
      )}
    >
      {/* Barre supérieure du terminal */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/90 px-3 py-1.5 text-[11px] text-zinc-400">
        <div className="flex min-w-0 items-center gap-2">
          <TerminalIcon className="size-3.5 shrink-0 text-zinc-400" />
          <span className="truncate font-mono text-zinc-200">
            mai@vm:{promptPath}
          </span>
          {running ? (
            <Loader2Icon className="size-3 shrink-0 animate-spin text-info" />
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            aria-label="Copier la sortie du terminal"
            className="h-6 w-6 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            onClick={() => void handleCopyAll()}
            size="icon-sm"
            title="Copier la sortie"
            type="button"
            variant="ghost"
          >
            {copied ? (
              <CheckIcon className="size-3 text-success" />
            ) : (
              <CopyIcon className="size-3" />
            )}
          </Button>
          <Button
            aria-label="Effacer le terminal (Ctrl+L)"
            className="h-6 w-6 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            onClick={handleClear}
            size="icon-sm"
            title="Effacer (Ctrl+L)"
            type="button"
            variant="ghost"
          >
            <TrashIcon className="size-3" />
          </Button>
          {inModal ? null : (
            <Button
              aria-label="Agrandir le terminal"
              className="h-6 w-6 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              onClick={() => setFullscreen(true)}
              size="icon-sm"
              title="Plein écran"
              type="button"
              variant="ghost"
            >
              <Maximize2Icon className="size-3" />
            </Button>
          )}
        </div>
      </div>

      {/* Corps scrollable du terminal */}
      <div
        className="min-h-0 flex-1 cursor-text overflow-y-auto overscroll-contain p-3 font-mono text-[12px] leading-relaxed"
        onClick={() => {
          if (canInteract && !window.getSelection()?.toString()) {
            (inModal ? modalInputRef.current : inputRef.current)?.focus();
          }
        }}
        onScroll={(e) => handleScroll(e.currentTarget)}
        ref={inModal ? modalScrollContainerRef : scrollContainerRef}
      >
        {visibleRemoteTail ? (
          <pre className="whitespace-pre-wrap break-words text-zinc-300">
            {renderAnsiText(visibleRemoteTail)}
          </pre>
        ) : null}

        {localEntries.length > 0 ? (
          <div className={cn("space-y-2", visibleRemoteTail && "mt-2.5")}>
            {localEntries.map((entry) => (
              <div className="space-y-0.5" key={entry.id}>
                <div className="flex flex-wrap items-baseline gap-1.5">
                  <span className="select-none text-success">
                    mai@vm:{formatPromptPath(entry.cwd)}$
                  </span>
                  <span className="break-all text-zinc-100">
                    {entry.command}
                  </span>
                </div>
                {entry.pending ? <p className="text-zinc-500">…</p> : null}
                {entry.stdout ? (
                  <pre className="whitespace-pre-wrap break-words text-zinc-200">
                    {renderAnsiText(entry.stdout)}
                  </pre>
                ) : null}
                {entry.stderr ? (
                  <pre className="whitespace-pre-wrap break-words text-destructive">
                    {renderAnsiText(entry.stderr)}
                  </pre>
                ) : null}
                {entry.message ? (
                  <p className="text-destructive">{entry.message}</p>
                ) : null}
                {typeof entry.exitCode === "number" && entry.exitCode !== 0 ? (
                  <p className="text-[11px] text-warning">
                    exit {entry.exitCode}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {!hasOutput && !canInteract ? (
          <p className="text-xs text-zinc-500">
            {readOnly
              ? "Terminal en lecture seule — la sortie des commandes de l'IA apparaîtra ici."
              : "Aucune activité terminal pour le moment."}
          </p>
        ) : null}

        {/* Invite interactive inline */}
        {canInteract ? (
          <div className={cn("flex items-center gap-1.5", hasOutput && "mt-2")}>
            <span className="shrink-0 select-none text-success">
              mai@vm:{promptPath}$
            </span>
            <input
              aria-label="Commande terminal"
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-1 focus-visible:ring-ring/50 disabled:opacity-50"
              disabled={running}
              onChange={(e) => {
                setCommand(e.target.value);
                if (historyCursor !== null) {
                  setHistoryCursor(null);
                }
              }}
              onKeyDown={handleKeyDown}
              placeholder={
                running ? "Exécution en cours…" : "Saisissez une commande…"
              }
              ref={inModal ? modalInputRef : inputRef}
              spellCheck={false}
              type="text"
              value={command}
            />
          </div>
        ) : null}
      </div>

      {isAtBottom ? null : (
        <button
          aria-label="Revenir en bas du terminal"
          className="absolute right-3 bottom-3 inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-zinc-700 bg-zinc-900/95 text-zinc-200 shadow-md transition-colors hover:bg-zinc-800"
          onClick={scrollToBottom}
          title="Revenir en bas"
          type="button"
        >
          <ArrowDownIcon className="size-3.5" />
        </button>
      )}
    </div>
  );

  return (
    <>
      {renderTerminalBody(false)}

      <Dialog onOpenChange={setFullscreen} open={fullscreen}>
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm">
              <TerminalIcon className="size-4" />
              Terminal — {promptPath}
            </DialogTitle>
            <DialogDescription className="sr-only">
              Terminal en plein écran de la machine virtuelle
            </DialogDescription>
          </DialogHeader>
          {renderTerminalBody(true)}
        </DialogContent>
      </Dialog>
    </>
  );
}
