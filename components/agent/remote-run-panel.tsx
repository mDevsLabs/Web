"use client";

import {
  AlertTriangleIcon,
  CheckIcon,
  CloudIcon,
  FolderIcon,
  Loader2Icon,
  RefreshCwIcon,
  RotateCcwIcon,
  ShieldAlertIcon,
  TerminalIcon,
  XIcon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import { AiStopIcon } from "@/components/common/ai-action-icons";
import { Button } from "@/components/ui/button";
import type {
  RemoteFormField,
  RemoteLiveApprovalItem,
  RemoteLiveFormItem,
  RemoteLiveStatus,
  RemoteSyncedArtifact,
} from "@/hooks/use-remote-run-stream";
import { cn } from "@/lib/utils";

export type RemotePendingApproval = RemoteLiveApprovalItem;
export type RemoteSyncedArtifactItem = RemoteSyncedArtifact;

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
 * Bandeau compagnon léger pour les conversations exécutées sur appareil local.
 *
 * La timeline, les messages Markdown et le raisonnement dépliable utilisent
 * désormais exactement les composants natifs Cloud (`AgentRunTimeline`,
 * `PreviewMessage`, `AgentComposer`) ; ce panneau ne porte que les contrôles
 * propres au matériel local (approbations, formulaires CLI, checkpoint, bascule
 * hors ligne et ouverture du tiroir latéral appareil).
 */
export function RemoteRunPanel({
  chatId,
  runId,
  deviceName,
  directory,
  deviceOnline,
  autoApproveMode = "off",
  parallelSameFolderWarning = false,
  canControlRemote,
  hasCheckpoint = false,
  liveError = null,
  liveStatus = "idle",
  pendingApprovals = [],
  pendingForms = [],
  reconnectAttempt = 0,
  section = "all",
  showErrorBanner = true,
  onOpenWorkspaceDrawer,
  onReconnect,
  onRetryLastTurn,
  onForkedToCloud,
}: {
  chatId: string;
  runId?: string | null;
  deviceName: string;
  directory: string;
  deviceOnline: boolean;
  autoApproveMode?: "off" | "auto" | "yolo";
  parallelSameFolderWarning?: boolean;
  canControlRemote: boolean;
  hasCheckpoint?: boolean;
  liveError?: string | null;
  liveStatus?: RemoteLiveStatus;
  pendingApprovals?: RemotePendingApproval[];
  pendingForms?: RemoteLiveFormItem[];
  reconnectAttempt?: number;
  /**
   * Permet de placer le bandeau compact d'appareil en haut du fil (`header`)
   * et les cartes d'interactions (approbations, questions, erreur + réessai)
   * juste au-dessus de la zone de saisie (`interactions`).
   */
  section?: "all" | "header" | "interactions";
  showErrorBanner?: boolean;
  onOpenWorkspaceDrawer?: () => void;
  onReconnect?: () => void;
  onRetryLastTurn?: () => void;
  onForkedToCloud?: (newChatId: string) => void;
}) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [revertConflicts, setRevertConflicts] = useState<string[] | null>(null);
  const [denyReasons, setDenyReasons] = useState<Record<string, string>>({});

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
            ? "Connecté"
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

  const showHeader = section === "all" || section === "header";
  const showInteractions = section === "all" || section === "interactions";
  const hasVisibleInteractions =
    (showErrorBanner && Boolean(liveError)) ||
    (canControlRemote &&
      (pendingApprovals.length > 0 || pendingForms.length > 0));

  if (!showHeader && !hasVisibleInteractions) {
    return null;
  }

  return (
    <div
      className="space-y-3"
      data-testid={
        section === "interactions"
          ? "remote-run-interactions"
          : "remote-run-panel"
      }
    >
      {showHeader ? (
        <>
          {/* Barre compacte d'état de l'appareil et raccourcis */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/50 bg-card/50 px-3 py-2 text-xs">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <TerminalIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="font-semibold text-foreground">
                {deviceName}
              </span>
              <span className="max-w-52 truncate font-mono text-[11px] text-muted-foreground sm:max-w-80">
                {directory}
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium",
                  statusPillClass
                )}
              >
                {liveStatus === "connecting" ||
                liveStatus === "reconnecting" ||
                liveStatus === "running" ? (
                  <Loader2Icon className="size-2.5 animate-spin" />
                ) : null}
                {statusLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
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
              {canControlRemote &&
              runId &&
              (liveStatus === "running" || liveStatus === "connecting") ? (
                <Button
                  disabled={busyAction !== null || !deviceOnline}
                  onClick={() =>
                    void sendRemoteAction({ type: "stop" }, "stop")
                  }
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <AiStopIcon className="mr-1 size-3 text-destructive" />
                  Arrêter
                </Button>
              ) : null}
              {canControlRemote &&
              runId &&
              hasCheckpoint &&
              liveStatus !== "running" &&
              liveStatus !== "connecting" ? (
                <Button
                  disabled={busyAction !== null || !deviceOnline}
                  onClick={() =>
                    void sendRemoteAction({ type: "revert_last_run" }, "revert")
                  }
                  size="sm"
                  title="Restaurer les fichiers locaux tels qu'ils étaient avant le dernier run"
                  type="button"
                  variant="outline"
                >
                  <RotateCcwIcon className="mr-1 size-3" />
                  Restaurer le checkpoint
                </Button>
              ) : null}
              {onOpenWorkspaceDrawer ? (
                <Button
                  onClick={onOpenWorkspaceDrawer}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <FolderIcon className="mr-1 size-3" />
                  Espace appareil
                </Button>
              ) : null}
            </div>
          </div>

          {/* Bandeau permanent --auto/--yolo */}
          {autoApproveMode !== "off" && (
            <div className="surface-muted flex items-start gap-2 text-xs text-warning">
              <ShieldAlertIcon className="mt-0.5 size-4 shrink-0" />
              <span>
                Mode <code>--{autoApproveMode}</code> activé localement sur{" "}
                <strong>{deviceName}</strong> (non modifiable depuis le Web).
                Les actions destructives, paiements, envois externes et
                changements de permissions restent toujours soumis à
                approbation.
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
                l&apos;historique des messages (attention : vos fichiers locaux
                ne suivent pas).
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
              Forfait Free : vous visualisez cette conversation locale
              synchronisée en lecture seule. Approuvez les actions directement
              dans votre terminal CLI, ou passez à mAI Plus, Pro ou Max pour le
              contrôle à distance depuis le Web.
            </div>
          )}

          {/* Alerte de conflit avant restauration du dernier checkpoint */}
          {revertConflicts && revertConflicts.length > 0 && (
            <div className="surface-card space-y-2 border-destructive/40 text-xs">
              <p className="font-medium text-destructive">
                Conflit détecté lors de la restauration du checkpoint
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
        </>
      ) : null}

      {showInteractions ? (
        <>
          {showErrorBanner && liveError ? (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              role="alert"
            >
              <span className="min-w-0 break-words">{liveError}</span>
              {onRetryLastTurn && canControlRemote && deviceOnline ? (
                <Button
                  className="h-7 shrink-0 border-destructive/30 bg-background/60 px-2.5 text-xs text-destructive hover:bg-destructive/15"
                  onClick={onRetryLastTurn}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <RefreshCwIcon className="mr-1 size-3" />
                  Réessayer
                </Button>
              ) : null}
            </div>
          ) : null}

          {/* Demandes d'approbation interactives */}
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
                  Cible : <code className="font-mono">{req.target}</code> —
                  Effet : {req.effect}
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
        </>
      ) : null}
    </div>
  );
}
