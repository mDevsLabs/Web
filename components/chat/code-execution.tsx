"use client";

import { CopyIcon, Loader2Icon, PlayIcon } from "@mdevs/icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useActiveChat } from "@/hooks/use-active-chat";
import {
  buildJsWorkerSource,
  clampCodeExecutionTimeoutMs,
  JS_SANDBOX_MAX_CODE,
  JS_SANDBOX_MAX_OUTPUT,
} from "@/lib/security/js-sandbox";

type CodeExecutionRawOutput = {
  code?: string;
  durationMs?: number;
  error?: string;
  executedAt?: string;
  executionStatus?: "success" | "error";
  language?: string;
  length?: number;
  message?: string;
  needsClientExecution?: boolean;
  output?: string;
  timeoutMs?: number;
};

type Props = {
  code: string;
  isAgent?: boolean;
  isReadonly?: boolean;
  language?: string;
  rawOutput?: CodeExecutionRawOutput;
  timeoutMs?: number;
  toolCallId?: string;
};

const PYTHON_LOAD_TIMEOUT_MS = 120_000;
const MAX_CODE_LENGTH = JS_SANDBOX_MAX_CODE;
const MAX_OUTPUT_LENGTH = JS_SANDBOX_MAX_OUTPUT;
const MAX_REPORTED_OUTPUT = 20_000;
const MAX_REPORTED_ERROR = 2000;

function formatReportedOutput(value: string): string {
  if (value.length <= MAX_REPORTED_OUTPUT) {
    return value;
  }
  return `${value.slice(0, MAX_REPORTED_OUTPUT)}\n\n[... sortie tronquée à ${MAX_REPORTED_OUTPUT} caractères sur ${value.length}]`;
}

function formatReportedError(value: string): string {
  if (value.length <= MAX_REPORTED_ERROR) {
    return value;
  }
  return `${value.slice(0, MAX_REPORTED_ERROR)}…`;
}

/**
 * Exécute le JavaScript dans un Worker dont le script EST le code utilisateur.
 * Aucun `eval`/`new Function` : la realm est créée par le navigateur, et
 * `buildJsWorkerSource` en retire les capacités dangereuses avant exécution.
 */
function runJsInSandbox(code: string, timeoutMs: number): Promise<string> {
  if (code.length > MAX_CODE_LENGTH) {
    return Promise.reject(new Error("Code trop long."));
  }
  const safeTimeoutMs = clampCodeExecutionTimeoutMs(timeoutMs);
  const workerSrc = buildJsWorkerSource(code);
  return new Promise((resolve, reject) => {
    let settled = false;
    const blob = new Blob([workerSrc], { type: "text/javascript" });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    let timer = 0;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      fn();
    };
    timer = window.setTimeout(() => {
      finish(() =>
        reject(
          new Error(
            `L'exécution JS a dépassé le délai autorisé (${Math.round(safeTimeoutMs / 1000)} s).`
          )
        )
      );
    }, safeTimeoutMs);
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as { ok?: boolean; out?: unknown; err?: unknown };
      if (!data || typeof data.ok !== "boolean") {
        return;
      }
      if (data.ok) {
        finish(() =>
          resolve(String(data.out ?? "").slice(0, MAX_OUTPUT_LENGTH))
        );
      } else {
        finish(() => reject(new Error(String(data.err || "Erreur JS"))));
      }
    };
    worker.onerror = (event) => {
      finish(() => reject(new Error(event.message || "Erreur du Worker JS")));
    };
    // Le script du worker s'exécute au chargement ; aucun message n'est requis.
  });
}

type PythonEntry = {
  worker: Worker;
  ready: Promise<void>;
  pending: {
    reject: (error: Error) => void;
    resolve: (output: string) => void;
  } | null;
};

function createPythonEntry(): PythonEntry {
  const worker = new Worker("/workers/python-sandbox.js");
  let resolveReady: () => void = () => {};
  let rejectReady: (error: Error) => void = () => {};
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  const entry: PythonEntry = { pending: null, ready, worker };

  worker.onmessage = (event: MessageEvent) => {
    const data = event.data as {
      type?: string;
      message?: unknown;
      output?: unknown;
    };
    if (!data || typeof data.type !== "string") return;
    if (data.type === "ready") {
      resolveReady();
      return;
    }
    if (data.type === "error" && !entry.pending) {
      rejectReady(
        new Error(
          String(data.message || "Moteur Python indisponible.").slice(0, 500)
        )
      );
      return;
    }
    if (!entry.pending) return;
    const pending = entry.pending;
    entry.pending = null;
    if (data.type === "result") {
      pending.resolve(String(data.output ?? "").slice(0, MAX_OUTPUT_LENGTH));
    } else if (data.type === "error") {
      pending.reject(
        new Error(String(data.message || "Erreur Python").slice(0, 500))
      );
    }
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || "Erreur du Worker Python");
    rejectReady(error);
    if (entry.pending) {
      const pending = entry.pending;
      entry.pending = null;
      pending.reject(error);
    }
  };
  worker.postMessage({ type: "init" });
  return entry;
}

export function CodeExecution({
  code,
  isAgent = false,
  isReadonly = false,
  language = "python",
  rawOutput,
  timeoutMs,
  toolCallId,
}: Props) {
  const { addToolOutput, messages } = useActiveChat();
  const normalizedLang = language.toLowerCase();
  const isPython = normalizedLang === "python";
  const effectiveTimeoutMs = clampCodeExecutionTimeoutMs(
    timeoutMs ?? rawOutput?.timeoutMs
  );
  const alreadyReportedOnLoad =
    rawOutput?.executionStatus === "success" ||
    rawOutput?.executionStatus === "error";

  const [output, setOutput] = useState<string>(
    rawOutput?.executionStatus === "success" ? (rawOutput.output ?? "") : ""
  );
  const [error, setError] = useState<string>(
    rawOutput?.executionStatus === "error" ? (rawOutput.error ?? "") : ""
  );
  const [durationMs, setDurationMs] = useState<number | null>(
    typeof rawOutput?.durationMs === "number" ? rawOutput.durationMs : null
  );
  const [isRunning, setIsRunning] = useState(false);
  const [reported, setReported] = useState(alreadyReportedOnLoad);
  const [hasUnreportedLocalResult, setHasUnreportedLocalResult] =
    useState(false);
  const [pythonState, setPythonState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const pythonRef = useRef<PythonEntry | null>(null);
  const hasAutoReportedRef = useRef(alreadyReportedOnLoad);

  const isInLastMessage = useMemo(() => {
    if (!toolCallId) {
      return false;
    }
    const last = messages.at(-1);
    return Boolean(
      last?.parts?.some(
        (part: unknown) =>
          (part as { toolCallId?: string }).toolCallId === toolCallId
      )
    );
  }, [messages, toolCallId]);

  const canReportToAssistant = Boolean(
    toolCallId && isInLastMessage && !isReadonly && !isAgent
  );

  const sendResultToAssistant = useCallback(
    async (payload: {
      durationMs: number;
      error?: string;
      executionStatus: "success" | "error";
      output?: string;
    }) => {
      if (!toolCallId || !canReportToAssistant) {
        return;
      }
      const resultPayload = {
        ...rawOutput,
        code,
        durationMs: payload.durationMs,
        error:
          payload.executionStatus === "error" && payload.error
            ? formatReportedError(payload.error)
            : undefined,
        executedAt: new Date().toISOString(),
        executionStatus: payload.executionStatus,
        language: normalizedLang,
        length: rawOutput?.length ?? code.length,
        message:
          payload.executionStatus === "success"
            ? "Exécution terminée côté navigateur."
            : "L'exécution côté navigateur a échoué.",
        needsClientExecution: false,
        output:
          payload.executionStatus === "success" && payload.output !== undefined
            ? formatReportedOutput(payload.output)
            : undefined,
        timeoutMs: effectiveTimeoutMs,
      };
      try {
        await addToolOutput({
          output: resultPayload,
          state: "output-available",
          tool: "codeExecution",
          toolCallId,
        });
        setReported(true);
        setHasUnreportedLocalResult(false);
      } catch {
        hasAutoReportedRef.current = false;
        setHasUnreportedLocalResult(true);
        toast.error("Impossible de transmettre le résultat à l'assistant.");
      }
    },
    [
      addToolOutput,
      canReportToAssistant,
      code,
      effectiveTimeoutMs,
      normalizedLang,
      rawOutput,
      toolCallId,
    ]
  );

  const disposePython = useCallback(() => {
    const entry = pythonRef.current;
    pythonRef.current = null;
    if (entry) {
      entry.pending?.reject(new Error("Exécution interrompue."));
      entry.pending = null;
      entry.worker.terminate();
    }
    setPythonState("idle");
  }, []);

  useEffect(() => disposePython, [disposePython]);

  const runPythonSandbox = useCallback(
    async (source: string): Promise<string> => {
      if (source.length > MAX_CODE_LENGTH) {
        throw new Error("Code trop long.");
      }
      if (!pythonRef.current) {
        setPythonState("loading");
        pythonRef.current = createPythonEntry();
      }
      const entry = pythonRef.current;

      let loadTimer: number | undefined;
      try {
        await Promise.race([
          entry.ready,
          new Promise<never>((_, reject) => {
            loadTimer = window.setTimeout(
              () =>
                reject(
                  new Error(
                    "Le chargement du moteur Python a dépassé le délai autorisé."
                  )
                ),
              PYTHON_LOAD_TIMEOUT_MS
            );
          }),
        ]);
      } catch (loadError) {
        disposePython();
        setPythonState("error");
        throw loadError;
      } finally {
        if (loadTimer !== undefined) window.clearTimeout(loadTimer);
      }
      setPythonState("ready");

      return new Promise<string>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          if (entry.pending) {
            entry.pending = null;
            disposePython();
            reject(
              new Error(
                `L'exécution Python a dépassé le délai autorisé (${Math.round(effectiveTimeoutMs / 1000)} s).`
              )
            );
          }
        }, effectiveTimeoutMs);
        entry.pending = {
          reject: (runError) => {
            window.clearTimeout(timer);
            reject(runError);
          },
          resolve: (runOutput) => {
            window.clearTimeout(timer);
            resolve(runOutput);
          },
        };
        entry.worker.postMessage({ code: source, type: "run" });
      });
    },
    [disposePython, effectiveTimeoutMs]
  );

  const run = async () => {
    setIsRunning(true);
    setOutput("");
    setError("");
    setDurationMs(null);
    setHasUnreportedLocalResult(false);
    const startedAt = performance.now();
    try {
      const result = isPython
        ? await runPythonSandbox(code)
        : await runJsInSandbox(code, effectiveTimeoutMs);
      const elapsedMs = Math.max(0, Math.round(performance.now() - startedAt));
      const formatted =
        result.trim() ||
        (isPython
          ? "(exécution réussie — pas de sortie)"
          : "(exécution JS réussie — pas de sortie)");
      setOutput(formatted);
      setDurationMs(elapsedMs);

      if (canReportToAssistant && !hasAutoReportedRef.current) {
        hasAutoReportedRef.current = true;
        await sendResultToAssistant({
          durationMs: elapsedMs,
          executionStatus: "success",
          output: formatted,
        });
      } else if (canReportToAssistant) {
        setHasUnreportedLocalResult(true);
      }
    } catch (runError) {
      const elapsedMs = Math.max(0, Math.round(performance.now() - startedAt));
      const message =
        runError instanceof Error ? runError.message : String(runError);
      setError(message);
      setDurationMs(elapsedMs);

      if (canReportToAssistant && !hasAutoReportedRef.current) {
        hasAutoReportedRef.current = true;
        await sendResultToAssistant({
          durationMs: elapsedMs,
          error: message,
          executionStatus: "error",
        });
      } else if (canReportToAssistant) {
        setHasUnreportedLocalResult(true);
      }
    } finally {
      setIsRunning(false);
    }
  };

  const handleManualSend = async () => {
    if (!canReportToAssistant || durationMs === null) {
      return;
    }
    hasAutoReportedRef.current = true;
    await sendResultToAssistant(
      error
        ? {
            durationMs,
            error,
            executionStatus: "error",
          }
        : {
            durationMs,
            executionStatus: "success",
            output,
          }
    );
  };

  const copyCode = async () => {
    await navigator.clipboard.writeText(code);
    toast.success("Code copié");
  };

  const pythonLabel =
    pythonState === "ready"
      ? "• prêt"
      : pythonState === "loading"
        ? "• chargement..."
        : pythonState === "error"
          ? "• erreur de chargement"
          : "• chargement à la demande";

  const timeoutLabel = `délai max ${Math.round(effectiveTimeoutMs / 1000)} s`;

  return (
    <div className="w-[min(100%,600px)] rounded-xl border border-border/60 bg-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-muted/30 border-b border-border/40">
        <span className="text-[12px] font-semibold flex flex-wrap items-center gap-1.5">
          <PlayIcon className="size-3.5 shrink-0" />
          <span>
            {isPython
              ? "Python (Pyodide, worker isolé)"
              : "JavaScript (worker isolé)"}
          </span>
          <span className="font-normal text-muted-foreground">
            {isPython ? pythonLabel : "• prêt"} · {timeoutLabel}
          </span>
        </span>
        <div className="flex items-center gap-1">
          <Button
            onClick={copyCode}
            size="icon-sm"
            title="Copier"
            variant="ghost"
          >
            <CopyIcon className="size-3.5" />
          </Button>
          <Button
            className="h-7 text-xs gap-1"
            disabled={isRunning}
            onClick={run}
            size="sm"
          >
            {isRunning ? (
              <Loader2Icon className="size-3.5 animate-spin" />
            ) : (
              <PlayIcon className="size-3.5" />
            )}
            {isRunning ? "Exécution..." : "Exécuter"}
          </Button>
        </div>
      </div>
      <pre className="p-3 text-[12px] font-mono overflow-auto max-h-64 bg-background">
        {code}
      </pre>
      {(output || error) && (
        <div
          className={`px-3 py-2 border-t ${error ? "bg-destructive/10 border-destructive/30" : "bg-muted/20 border-border/40"}`}
        >
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold">
              {error ? "Erreur :" : "Sortie :"}
              {durationMs === null ? null : (
                <span className="ml-1.5 font-normal text-muted-foreground">
                  ({durationMs} ms)
                </span>
              )}
            </span>
            {reported && !hasUnreportedLocalResult ? (
              <span className="text-success font-medium">
                Transmis à l&apos;assistant
              </span>
            ) : hasUnreportedLocalResult && canReportToAssistant ? (
              <button
                className="font-medium text-info underline underline-offset-2 hover:opacity-80"
                onClick={handleManualSend}
                type="button"
              >
                Transmettre ce nouveau résultat
              </button>
            ) : null}
          </div>
          <pre
            className={`text-[12px] font-mono whitespace-pre-wrap break-words ${error ? "text-destructive" : "text-foreground"}`}
          >
            {error || output}
          </pre>
        </div>
      )}
    </div>
  );
}
