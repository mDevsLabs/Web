"use client";

import {
  AlertTriangleIcon,
  BrainIcon,
  CheckIcon,
  ChevronDownIcon,
  CloudIcon,
  FolderIcon,
  Loader2Icon,
  RefreshCwIcon,
  RotateCcwIcon,
  ShieldAlertIcon,
  SquareStopIcon,
  TerminalIcon,
  XIcon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { RemoteFileExplorer } from "@/components/agent/remote-file-explorer";
import type { SharedModel } from "@/components/chat/model-selector-compact";
import { Button } from "@/components/ui/button";
import type {
  RemoteFormField,
  RemoteLiveApprovalItem,
  RemoteLiveFormItem,
  RemoteLiveShellItem,
  RemoteLiveStatus,
  RemoteLiveToolItem,
  RemoteSyncedArtifact,
} from "@/hooks/use-remote-run-stream";
import { cn, fetcher } from "@/lib/utils";

export type RemotePendingApproval = RemoteLiveApprovalItem;
export type RemoteSyncedArtifactItem = RemoteSyncedArtifact;

const EFFORT_OPTIONS = [
  { id: "low", label: "Léger" },
  { id: "medium", label: "Équilibré" },
  { id: "high", label: "Approfondi" },
  { id: "xhigh", label: "Maximal" },
] as const;

type CliCommandOption = {
  description: string;
  name: string;
};

function RemoteInteractiveFormCard({
  busy,
  form,
  onCancel,
  onSubmit,
}: {
  busy: boolean;
  form: RemoteLiveFormItem;
  onCancel: (formId: string) => void;
  onSubmit: (
    formId: string,
    answer: Record<string, string | number | boolean | string[]>
  ) => void;
}) {
  const [values, setValues] = useState<
    Record<string, string | number | boolean | string[]>
  >(() => {
    const initial: Record<string, string | number | boolean | string[]> = {};
    for (const field of form.fields) {
      if (field.default !== undefined) {
        initial[field.key] = field.default;
      } else if (field.type === "boolean") {
        initial[field.key] = false;
      } else if (field.type === "multiselect") {
        initial[field.key] = [];
      } else {
        initial[field.key] = "";
      }
    }
    return initial;
  });

  const handleFieldChange = (
    field: RemoteFormField,
    nextValue: string | number | boolean | string[]
  ) => {
    setValues((prev) => ({ ...prev, [field.key]: nextValue }));
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned: Record<string, string | number | boolean | string[]> = {};
    for (const field of form.fields) {
      if (field.type === "external") continue;
      const raw = values[field.key];
      if (field.type === "number" || field.type === "integer") {
        const num = Number(raw);
        if (Number.isFinite(num)) {
          cleaned[field.key] = field.type === "integer" ? Math.trunc(num) : num;
        }
      } else if (raw !== undefined && raw !== "") {
        cleaned[field.key] = raw;
      }
    }
    onSubmit(form.id, cleaned);
  };

  return (
    <form
      className="surface-card space-y-3 border-info/40"
      onSubmit={handleSubmit}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">
          Question de l&apos;agent · {form.title}
        </span>
      </div>

      <div className="space-y-3">
        {form.fields.map((field) => {
          const val = values[field.key];
          return (
            <div className="space-y-1" key={field.key}>
              <label
                className="block text-xs font-medium text-foreground"
                htmlFor={`remote-form-${form.id}-${field.key}`}
              >
                {field.title ?? field.key}
                {field.required ? (
                  <span className="ml-1 text-destructive">*</span>
                ) : null}
              </label>
              {field.description ? (
                <p className="text-[11px] text-muted-foreground">
                  {field.description}
                </p>
              ) : null}

              {field.type === "boolean" ? (
                <label className="inline-flex items-center gap-2 text-xs text-foreground">
                  <input
                    checked={Boolean(val)}
                    id={`remote-form-${form.id}-${field.key}`}
                    onChange={(e) => handleFieldChange(field, e.target.checked)}
                    type="checkbox"
                  />
                  <span>Oui</span>
                </label>
              ) : field.type === "multiselect" && field.options?.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {field.options.map((opt) => {
                    const selected = Array.isArray(val)
                      ? val.includes(opt.value)
                      : false;
                    return (
                      <button
                        className="chip text-xs"
                        data-active={selected}
                        key={opt.value}
                        onClick={() => {
                          const current = Array.isArray(val) ? val : [];
                          const next = selected
                            ? current.filter((v) => v !== opt.value)
                            : [...current, opt.value];
                          handleFieldChange(field, next);
                        }}
                        type="button"
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              ) : field.type === "string" && field.options?.length ? (
                <select
                  className="field-input w-full text-xs"
                  id={`remote-form-${form.id}-${field.key}`}
                  onChange={(e) => handleFieldChange(field, e.target.value)}
                  required={field.required}
                  value={typeof val === "string" ? val : ""}
                >
                  <option value="">Sélectionner une option…</option>
                  {field.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : field.type === "number" || field.type === "integer" ? (
                <input
                  className="field-input w-full text-xs"
                  id={`remote-form-${form.id}-${field.key}`}
                  onChange={(e) => handleFieldChange(field, e.target.value)}
                  placeholder={field.placeholder}
                  required={field.required}
                  step={field.type === "integer" ? 1 : "any"}
                  type="number"
                  value={
                    typeof val === "number" || typeof val === "string"
                      ? val
                      : ""
                  }
                />
              ) : (
                <input
                  className="field-input w-full text-xs"
                  id={`remote-form-${form.id}-${field.key}`}
                  onChange={(e) => handleFieldChange(field, e.target.value)}
                  placeholder={field.placeholder ?? "Votre réponse…"}
                  required={field.required}
                  type="text"
                  value={typeof val === "string" ? val : ""}
                />
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} size="sm" type="submit">
          <CheckIcon className="mr-1 size-3.5" />
          Envoyer la réponse
        </Button>
        <Button
          disabled={busy}
          onClick={() => onCancel(form.id)}
          size="sm"
          type="button"
          variant="outline"
        >
          <XIcon className="mr-1 size-3.5" />
          Annuler
        </Button>
      </div>
    </form>
  );
}

/**
 * Panneau complet de contrôle et de suivi en direct d'un run sur appareil CLI :
 * - raisonnement en continu (dépliable) ;
 * - appels d'outils, commandes shell, arguments et sorties ;
 * - demandes d'approbation (accord unique, session ou refus avec motif) ;
 * - formulaires/questions interactifs de l'agent ;
 * - sélection à chaud du modèle réel, du niveau de réflexion et des commandes CLI ;
 * - reconnexion SSE fiable, arrêt, annulation checkpoint et explorateur lecture seule.
 */
export function RemoteRunPanel({
  chatId,
  runId,
  deviceId,
  deviceName,
  directory,
  deviceOnline,
  autoApproveMode = "off",
  parallelSameFolderWarning = false,
  canControlRemote,
  liveError = null,
  liveStatus = "idle",
  liveReasoning = "",
  liveText = "",
  liveTools = [],
  liveShells = [],
  pendingApprovals = [],
  pendingForms = [],
  artifacts = [],
  activeModelId,
  activeReasoningLevel,
  models = [],
  reconnectAttempt = 0,
  onModelChange,
  onReasoningLevelChange,
  onReconnect,
  onRunCommand,
  onForkedToCloud,
}: {
  chatId: string;
  runId?: string | null;
  deviceId: string;
  deviceName: string;
  directory: string;
  deviceOnline: boolean;
  autoApproveMode?: "off" | "auto" | "yolo";
  parallelSameFolderWarning?: boolean;
  canControlRemote: boolean;
  liveError?: string | null;
  liveStatus?: RemoteLiveStatus;
  liveReasoning?: string;
  liveText?: string;
  liveTools?: RemoteLiveToolItem[];
  liveShells?: RemoteLiveShellItem[];
  pendingApprovals?: RemotePendingApproval[];
  pendingForms?: RemoteLiveFormItem[];
  artifacts?: RemoteSyncedArtifactItem[];
  activeModelId?: string | null;
  activeReasoningLevel?: string | null;
  models?: SharedModel[];
  reconnectAttempt?: number;
  onModelChange?: (modelId: string) => void;
  onReasoningLevelChange?: (level: "low" | "medium" | "high" | "xhigh") => void;
  onReconnect?: () => void;
  onRunCommand?: (name: string, args: string) => Promise<void> | void;
  onForkedToCloud?: (newChatId: string) => void;
}) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [revertConflicts, setRevertConflicts] = useState<string[] | null>(null);
  const [showExplorer, setShowExplorer] = useState(false);
  const [showReasoning, setShowReasoning] = useState(true);
  const [showCommands, setShowCommands] = useState(false);
  const [selectedCommand, setSelectedCommand] = useState<string>("");
  const [commandArgs, setCommandArgs] = useState<string>("");
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>(
    {}
  );
  const [denyReasons, setDenyReasons] = useState<Record<string, string>>({});

  const { data: commandsData } = useSWR<{
    commands: CliCommandOption[];
    ok: boolean;
  }>(
    canControlRemote && deviceOnline && showCommands
      ? `/api/code/remote/commands?deviceId=${encodeURIComponent(deviceId)}&directory=${encodeURIComponent(directory)}`
      : null,
    fetcher,
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const cliCommands = commandsData?.commands ?? [];

  async function sendRemoteAction(
    action: Record<string, unknown>,
    label: string
  ) {
    if (!runId) return;
    setBusyAction(label);
    try {
      const res = await fetch(
        `/api/code/remote/runs/${encodeURIComponent(runId)}/action`,
        {
          body: JSON.stringify({ action, chatId }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        conflictFiles?: string[];
      };
      if (!res.ok) {
        if (data.conflictFiles?.length) {
          setRevertConflicts(data.conflictFiles);
        }
        toast.error(data.message ?? "Action distante impossible.");
        return;
      }
      setRevertConflicts(null);
      toast.success(data.message ?? "Action transmise à l'appareil.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleModelSelect(nextModelId: string) {
    onModelChange?.(nextModelId);
    if (!runId || !canControlRemote || !deviceOnline) return;
    await sendRemoteAction(
      {
        modelId: nextModelId,
        ...(activeReasoningLevel
          ? { reasoningLevel: activeReasoningLevel }
          : {}),
        type: "switch_model",
      },
      "switch_model"
    );
  }

  async function handleEffortSelect(
    nextLevel: "low" | "medium" | "high" | "xhigh"
  ) {
    onReasoningLevelChange?.(nextLevel);
    if (!runId || !canControlRemote || !deviceOnline || !activeModelId) return;
    await sendRemoteAction(
      {
        modelId: activeModelId,
        reasoningLevel: nextLevel,
        type: "switch_model",
      },
      "switch_effort"
    );
  }

  async function handleRunCliCommand(event: React.FormEvent) {
    event.preventDefault();
    const cmdName = selectedCommand.trim().replace(/^\/+/, "");
    if (!cmdName) return;
    setBusyAction("command");
    try {
      if (onRunCommand) {
        await onRunCommand(cmdName, commandArgs.trim());
      } else if (runId) {
        await sendRemoteAction(
          {
            ...(activeModelId ? { modelId: activeModelId } : {}),
            name: cmdName,
            ...(activeReasoningLevel
              ? { reasoningLevel: activeReasoningLevel }
              : {}),
            text: commandArgs.trim(),
            type: "command",
          },
          "command"
        );
      }
      setCommandArgs("");
      setShowCommands(false);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleForkToCloud() {
    setBusyAction("fork");
    try {
      const res = await fetch(
        `/api/code/conversations/${encodeURIComponent(chatId)}/fork-to-cloud`,
        { method: "POST" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        conversation?: { id: string };
        warning?: string;
        message?: string;
      };
      if (!res.ok || !data.conversation) {
        toast.error(data.message ?? "Impossible de basculer dans le Cloud.");
        return;
      }
      toast.info(
        data.warning ??
          "Nouvelle conversation Cloud liée créée (les fichiers locaux ne suivent pas)."
      );
      onForkedToCloud?.(data.conversation.id);
    } finally {
      setBusyAction(null);
    }
  }

  const statusLabel =
    liveStatus === "connecting"
      ? "Connexion au tunnel…"
      : liveStatus === "reconnecting"
        ? `Reconnexion (${reconnectAttempt})…`
        : liveStatus === "running"
          ? "En cours"
          : liveStatus === "completed"
            ? "Terminé"
            : liveStatus === "stopped"
              ? "Arrêté"
              : liveStatus === "disconnected"
                ? "Déconnecté"
                : liveStatus === "failed"
                  ? "Erreur"
                  : "Prêt";

  const statusPillClass =
    liveStatus === "running"
      ? "bg-info/15 text-info"
      : liveStatus === "completed"
        ? "bg-success/15 text-success"
        : liveStatus === "failed"
          ? "bg-destructive/15 text-destructive"
          : liveStatus === "reconnecting" || liveStatus === "disconnected"
            ? "bg-warning/15 text-warning"
            : "bg-muted text-muted-foreground";

  return (
    <div className="space-y-3" data-testid="remote-run-panel">
      {/* Bandeau permanent --auto/--yolo */}
      {autoApproveMode !== "off" && (
        <div className="surface-muted flex items-start gap-2 text-xs text-warning">
          <ShieldAlertIcon className="mt-0.5 size-4 shrink-0" />
          <span>
            Mode <code>--{autoApproveMode}</code> activé localement sur{" "}
            <strong>{deviceName}</strong> (non modifiable depuis le Web). Les
            actions destructives, paiements, envois externes et changements de
            permissions restent toujours soumis à approbation.
          </span>
        </div>
      )}

      {/* Avertissement runs parallèles sur même dossier */}
      {parallelSameFolderWarning && (
        <div className="surface-muted flex items-start gap-2 text-xs text-warning">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
          <span>
            Une autre conversation tourne actuellement sur le même dossier (
            <code>{directory}</code>). Surveillez les conflits de fichiers.
          </span>
        </div>
      )}

      {/* Appareil hors ligne : proposition explicite de bascule Cloud liée */}
      {!deviceOnline && (
        <div className="surface-card space-y-2 border-warning/40">
          <p className="text-sm font-medium">
            Appareil « {deviceName} » hors ligne
          </p>
          <p className="text-xs text-muted-foreground">
            Vous pouvez laisser cette conversation en attente sans perte, ou
            créer une nouvelle conversation Cloud liée reprenant
            l&apos;historique des messages (attention : vos fichiers locaux ne
            suivent pas).
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busyAction === "fork"}
              onClick={() => void handleForkToCloud()}
              size="sm"
              variant="outline"
            >
              <CloudIcon className="mr-1.5 size-3.5" />
              Continuer dans une nouvelle conversation Cloud
            </Button>
          </div>
        </div>
      )}

      {/* Mode lecture seule pour forfait Free */}
      {!canControlRemote && (
        <div className="surface-muted text-xs text-muted-foreground">
          Forfait Free : vous visualisez cette conversation locale synchronisée
          en lecture seule. Approuvez les actions directement dans votre
          terminal CLI, ou passez à mAI Plus, Pro ou Max pour le contrôle à
          distance depuis le Web.
        </div>
      )}

      {/* Carte principale d'exécution en direct sur l'appareil */}
      <div className="surface-card space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <TerminalIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="font-semibold text-foreground">{deviceName}</span>
            <span className="truncate font-mono text-[11px] text-muted-foreground">
              {directory}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                statusPillClass
              )}
            >
              {liveStatus === "connecting" ||
              liveStatus === "reconnecting" ||
              liveStatus === "running" ? (
                <Loader2Icon className="size-3 animate-spin" />
              ) : null}
              {statusLabel}
            </span>
            {runId &&
            (liveStatus === "disconnected" || liveStatus === "failed") &&
            onReconnect ? (
              <Button
                onClick={onReconnect}
                size="sm"
                type="button"
                variant="outline"
              >
                <RefreshCwIcon className="mr-1 size-3" />
                Reconnecter
              </Button>
            ) : null}
          </div>
        </div>

        {/* Sélecteur de modèle réel et d'effort de réflexion synchronisé avec l'appareil */}
        {canControlRemote && models.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span>Modèle :</span>
              <select
                aria-label="Modèle exécuté sur l'appareil"
                className="field-input py-1 text-xs"
                disabled={busyAction !== null}
                onChange={(e) => void handleModelSelect(e.target.value)}
                value={activeModelId ?? models[0]?.id ?? ""}
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span>Réflexion :</span>
              <select
                aria-label="Niveau de réflexion sur l'appareil"
                className="field-input py-1 text-xs"
                disabled={busyAction !== null}
                onChange={(e) =>
                  void handleEffortSelect(
                    e.target.value as "low" | "medium" | "high" | "xhigh"
                  )
                }
                value={activeReasoningLevel ?? "medium"}
              >
                {EFFORT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        {/* Raisonnement en direct (dépliable) */}
        {liveReasoning ? (
          <div className="rounded-xl border border-border/50 bg-muted/25">
            <button
              className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-[11px] font-medium text-muted-foreground hover:text-foreground"
              onClick={() => setShowReasoning((v) => !v)}
              type="button"
            >
              <span className="inline-flex items-center gap-1.5">
                <BrainIcon className="size-3.5" />
                Raisonnement en direct
              </span>
              <ChevronDownIcon
                className={cn(
                  "size-3.5 transition-transform",
                  showReasoning ? "rotate-180" : ""
                )}
              />
            </button>
            {showReasoning ? (
              <div className="max-h-56 overflow-auto border-t border-border/40 px-3 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
                {liveReasoning}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Appels d'outils et détails d'exécution */}
        {liveTools.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">
              Outils exécutés ({liveTools.length})
            </p>
            <div className="space-y-1.5">
              {liveTools.map((tool) => {
                const isExpanded = Boolean(expandedTools[tool.toolCallId]);
                const hasDetails = Boolean(
                  tool.inputPreview || tool.output || tool.error
                );
                const toolStatusClass =
                  tool.status === "completed"
                    ? "text-success"
                    : tool.status === "failed"
                      ? "text-destructive"
                      : "text-info";
                return (
                  <div
                    className="rounded-xl border border-border/60 bg-muted/20"
                    key={tool.toolCallId}
                  >
                    <button
                      className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left"
                      disabled={!hasDetails}
                      onClick={() =>
                        setExpandedTools((prev) => ({
                          ...prev,
                          [tool.toolCallId]: !prev[tool.toolCallId],
                        }))
                      }
                      type="button"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-foreground">
                          {tool.toolName}
                        </span>
                        {tool.inputPreview ? (
                          <span className="truncate font-mono text-[11px] text-muted-foreground">
                            {tool.inputPreview}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={cn(
                            "text-[11px] font-medium",
                            toolStatusClass
                          )}
                        >
                          {tool.status === "completed"
                            ? "Terminé"
                            : tool.status === "failed"
                              ? "Échec"
                              : "En cours"}
                        </span>
                        {hasDetails ? (
                          <ChevronDownIcon
                            className={cn(
                              "size-3.5 text-muted-foreground transition-transform",
                              isExpanded ? "rotate-180" : ""
                            )}
                          />
                        ) : null}
                      </div>
                    </button>
                    {isExpanded && hasDetails ? (
                      <div className="space-y-1.5 border-t border-border/40 px-3 py-2">
                        {tool.inputPreview ? (
                          <pre className="max-h-32 overflow-auto rounded bg-background/60 p-2 font-mono text-[11px] text-muted-foreground">
                            {tool.inputPreview}
                          </pre>
                        ) : null}
                        {tool.output ? (
                          <pre className="max-h-48 overflow-auto rounded bg-background/60 p-2 font-mono text-[11px] text-foreground">
                            {tool.output}
                          </pre>
                        ) : null}
                        {tool.error ? (
                          <p className="text-[11px] text-destructive">
                            {tool.error}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Commandes shell directes */}
        {liveShells.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">
              Commandes exécutées ({liveShells.length})
            </p>
            {liveShells.map((shell) => (
              <div
                className="rounded-xl border border-border/60 bg-muted/20 p-2.5 space-y-1.5"
                key={shell.id}
              >
                <div className="flex items-center justify-between gap-2">
                  <code className="truncate font-mono text-[11px] text-foreground">
                    $ {shell.command}
                  </code>
                  <span
                    className={cn(
                      "shrink-0 text-[11px] font-medium",
                      shell.status === "completed"
                        ? "text-success"
                        : shell.status === "failed"
                          ? "text-destructive"
                          : "text-info"
                    )}
                  >
                    {shell.status === "running"
                      ? "En cours"
                      : shell.exitCode !== null && shell.exitCode !== undefined
                        ? `Code ${shell.exitCode}`
                        : "Terminé"}
                  </span>
                </div>
                {shell.output ? (
                  <pre className="max-h-44 overflow-auto rounded bg-background/60 p-2 font-mono text-[11px] text-foreground">
                    {shell.output}
                  </pre>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {/* Texte de réponse en direct */}
        {liveText ? (
          <div className="whitespace-pre-wrap rounded-xl bg-muted/30 p-3 text-xs leading-relaxed text-foreground">
            {liveText}
          </div>
        ) : null}

        {liveError ? (
          <p className="text-destructive" role="alert">
            {liveError}
          </p>
        ) : null}
      </div>

      {/* Demandes d'approbation interactives (accord unique, session ou refus motivé) */}
      {canControlRemote &&
        pendingApprovals.map((req) => (
          <div
            className="surface-card space-y-2.5 border-warning/40"
            key={req.id}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                Approbation demandée · {req.toolName}
              </span>
              {req.nonNegotiable ? (
                <span className="text-[11px] font-medium text-destructive">
                  Action sensible obligatoire
                </span>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              Cible : <code className="font-mono">{req.target}</code> — Effet :{" "}
              {req.effect}
            </p>
            <input
              aria-label="Motif ou consigne en cas de refus"
              className="field-input w-full text-xs"
              onChange={(e) =>
                setDenyReasons((prev) => ({
                  ...prev,
                  [req.id]: e.target.value,
                }))
              }
              placeholder="Consigne facultative si vous refusez (transmise à l'agent)…"
              type="text"
              value={denyReasons[req.id] ?? ""}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busyAction !== null}
                onClick={() =>
                  void sendRemoteAction(
                    { approvalId: req.id, scope: "once", type: "approve" },
                    `approve:${req.id}`
                  )
                }
                size="sm"
                type="button"
              >
                <CheckIcon className="mr-1 size-3.5" />
                Approuver
              </Button>
              {req.nonNegotiable ? null : (
                <Button
                  disabled={busyAction !== null}
                  onClick={() =>
                    void sendRemoteAction(
                      {
                        approvalId: req.id,
                        scope: "session_tool_type",
                        type: "approve",
                      },
                      `approve-session:${req.id}`
                    )
                  }
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Approuver pour cette session
                </Button>
              )}
              <Button
                disabled={busyAction !== null}
                onClick={() =>
                  void sendRemoteAction(
                    {
                      approvalId: req.id,
                      ...(denyReasons[req.id]?.trim()
                        ? { reason: denyReasons[req.id].trim() }
                        : {}),
                      type: "deny",
                    },
                    `deny:${req.id}`
                  )
                }
                size="sm"
                type="button"
                variant="outline"
              >
                <XIcon className="mr-1 size-3.5 text-destructive" />
                Refuser
              </Button>
            </div>
          </div>
        ))}

      {/* Formulaires / questions interactives envoyés par l'agent */}
      {canControlRemote &&
        pendingForms.map((form) => (
          <RemoteInteractiveFormCard
            busy={busyAction !== null}
            form={form}
            key={form.id}
            onCancel={(formId) =>
              void sendRemoteAction(
                { formId, type: "form_cancel" },
                `form-cancel:${formId}`
              )
            }
            onSubmit={(formId, answer) =>
              void sendRemoteAction(
                { answer, formId, type: "form_reply" },
                `form-reply:${formId}`
              )
            }
          />
        ))}

      {/* Barre d'actions distantes (Commandes CLI, Arrêter, Annuler, Explorateur) */}
      {canControlRemote && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={!deviceOnline}
            onClick={() => setShowCommands((v) => !v)}
            size="sm"
            type="button"
            variant="outline"
          >
            <TerminalIcon className="mr-1.5 size-3.5" />
            {showCommands ? "Masquer les commandes" : "Commandes CLI"}
          </Button>
          {runId ? (
            <>
              {liveStatus === "running" || liveStatus === "connecting" ? (
                <Button
                  disabled={busyAction !== null || !deviceOnline}
                  onClick={() =>
                    void sendRemoteAction({ type: "stop" }, "stop")
                  }
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <SquareStopIcon className="mr-1.5 size-3 text-destructive" />
                  Arrêter le run
                </Button>
              ) : null}
              <Button
                disabled={busyAction !== null || !deviceOnline}
                onClick={() =>
                  void sendRemoteAction({ type: "revert_last_run" }, "revert")
                }
                size="sm"
                type="button"
                variant="outline"
              >
                <RotateCcwIcon className="mr-1.5 size-3.5" />
                Annuler le dernier run
              </Button>
            </>
          ) : null}
          <Button
            onClick={() => setShowExplorer((v) => !v)}
            size="sm"
            type="button"
            variant="outline"
          >
            <FolderIcon className="mr-1.5 size-3.5" />
            {showExplorer
              ? "Masquer l'explorateur"
              : "Explorateur de fichiers (lecture seule)"}
          </Button>
        </div>
      )}

      {/* Lanceur de commandes slash CLI */}
      {showCommands && canControlRemote && deviceOnline ? (
        <form
          className="surface-card space-y-2.5 text-xs"
          onSubmit={(e) => void handleRunCliCommand(e)}
        >
          <p className="font-medium text-foreground">
            Exécuter une commande sur {deviceName}
          </p>
          {cliCommands.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {cliCommands.map((cmd) => (
                <button
                  className="chip font-mono text-[11px]"
                  data-active={selectedCommand === cmd.name}
                  key={cmd.name}
                  onClick={() => setSelectedCommand(cmd.name)}
                  title={cmd.description || `/${cmd.name}`}
                  type="button"
                >
                  /{cmd.name}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Saisissez le nom d&apos;une commande configurée sur cet appareil.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Nom de la commande CLI"
              className="field-input min-w-[140px] flex-1 font-mono text-xs"
              onChange={(e) => setSelectedCommand(e.target.value)}
              placeholder="Nom de commande (ex. review)"
              type="text"
              value={selectedCommand}
            />
            <input
              aria-label="Arguments de la commande CLI"
              className="field-input min-w-[180px] flex-[2] text-xs"
              onChange={(e) => setCommandArgs(e.target.value)}
              placeholder="Arguments facultatifs…"
              type="text"
              value={commandArgs}
            />
            <Button
              disabled={busyAction !== null || !selectedCommand.trim()}
              size="sm"
              type="submit"
            >
              Exécuter
            </Button>
          </div>
        </form>
      ) : null}

      {/* Alerte de conflit avant annulation du dernier run */}
      {revertConflicts && revertConflicts.length > 0 && (
        <div className="surface-card space-y-2 border-destructive/40 text-xs">
          <p className="font-medium text-destructive">
            Conflit détecté lors de l&apos;annulation du dernier run
          </p>
          <p className="text-muted-foreground">
            Ces fichiers ont été modifiés depuis la fin du run :{" "}
            <code>{revertConflicts.join(", ")}</code>. Aucun écrasement
            silencieux n&apos;a été effectué.
          </p>
          <div className="flex gap-2">
            <Button
              onClick={() =>
                void sendRemoteAction(
                  { forceOnConflict: true, type: "revert_last_run" },
                  "revert-force"
                )
              }
              size="sm"
              type="button"
              variant="destructive"
            >
              Forcer la restauration du checkpoint
            </Button>
            <Button
              onClick={() => setRevertConflicts(null)}
              size="sm"
              type="button"
              variant="outline"
            >
              Annuler
            </Button>
          </div>
        </div>
      )}

      {/* Explorateur Web en lecture seule */}
      {showExplorer && canControlRemote && (
        <RemoteFileExplorer deviceId={deviceId} directory={directory} />
      )}

      {/* Diffs et sorties synchronisés avec mention honnête d'expiration 90 j */}
      {artifacts.length > 0 && (
        <div className="space-y-2">
          {artifacts.map((art) => (
            <div className="surface-card space-y-1.5 text-xs" key={art.id}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{art.title}</span>
                {art.truncated ? (
                  <span className="text-[11px] text-warning">Tronqué</span>
                ) : null}
              </div>
              {art.diffExpired ? (
                <p className="italic text-muted-foreground">
                  {art.expiredNotice ?? "Diff expiré"}
                </p>
              ) : (
                <>
                  {art.diffText ? (
                    <pre className="max-h-56 overflow-auto rounded bg-muted/40 p-2 font-mono text-[11px]">
                      {art.diffText}
                    </pre>
                  ) : null}
                  {art.commandOutput ? (
                    <pre className="max-h-48 overflow-auto rounded bg-muted/40 p-2 font-mono text-[11px]">
                      {art.commandOutput}
                    </pre>
                  ) : null}
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
