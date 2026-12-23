"use client";

import {
  AlertTriangleIcon,
  CheckIcon,
  CloudIcon,
  RotateCcwIcon,
  ShieldAlertIcon,
  SquareStopIcon,
  XIcon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import { RemoteFileExplorer } from "@/components/agent/remote-file-explorer";
import { Button } from "@/components/ui/button";

export type RemotePendingApproval = {
  id: string;
  toolName: string;
  target: string;
  effect: string;
  nonNegotiable?: boolean;
};

export type RemoteSyncedArtifactItem = {
  id: string;
  kind: string;
  title: string;
  diffText?: string | null;
  commandOutput?: string | null;
  diffExpired?: boolean;
  expiredNotice?: string | null;
  truncated?: boolean;
};

/**
 * Vue intégrée quasi directe et panneau de contrôle d'un run sur appareil
 * (WEB-1, WEB-2, WEB-4, CLI-D10 à D13, D32, D34, D36, D37, D38).
 *
 * - Aucun iframe, aucun terminal libre exposé, aucune URL de tunnel exposée.
 * - Compte Free : vue synchronisée en lecture seule avec invitation à approuver
 *   dans le CLI local.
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
  liveText = "",
  liveTools = [],
  pendingApprovals = [],
  artifacts = [],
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
  liveStatus?:
    | "idle"
    | "connecting"
    | "running"
    | "completed"
    | "stopped"
    | "failed"
    | "disconnected";
  liveText?: string;
  liveTools?: Array<{
    error?: string;
    status: string;
    toolCallId: string;
    toolName: string;
  }>;
  pendingApprovals?: RemotePendingApproval[];
  artifacts?: RemoteSyncedArtifactItem[];
  onForkedToCloud?: (newChatId: string) => void;
}) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [revertConflicts, setRevertConflicts] = useState<string[] | null>(null);
  const [showExplorer, setShowExplorer] = useState(false);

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

  return (
    <div className="space-y-3">
      {/* Bandeau permanent --auto/--yolo (CLI-D34) */}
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

      {/* Avertissement runs parallèles sur même dossier (CLI-D32) */}
      {parallelSameFolderWarning && (
        <div className="surface-muted flex items-start gap-2 text-xs text-warning">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
          <span>
            Une autre conversation tourne actuellement sur le même dossier (
            <code>{directory}</code>). Surveillez les conflits de fichiers.
          </span>
        </div>
      )}

      {/* Appareil hors ligne : proposition explicite de bascule Cloud liée (CLI-D12) */}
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

      {/* Mode lecture seule pour forfait Free (CLI-D13 / CLI-D41) */}
      {!canControlRemote && (
        <div className="surface-muted text-xs text-muted-foreground">
          Forfait Free : vous visualisez cette conversation locale synchronisée
          en lecture seule. Approuvez les actions directement dans votre
          terminal CLI, ou passez à mAI Plus, Pro ou Max pour le contrôle à
          distance depuis le Web.
        </div>
      )}

      {/* Flux temps réel du run distant */}
      {liveStatus !== "idle" && (
        <div className="surface-card space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground">
              Exécution sur {deviceName}
            </span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              {liveStatus === "connecting"
                ? "Connexion au tunnel…"
                : liveStatus === "running"
                  ? "En cours"
                  : liveStatus === "completed"
                    ? "Terminé"
                    : liveStatus === "stopped"
                      ? "Arrêté"
                      : liveStatus === "disconnected"
                        ? "Déconnecté"
                        : "Erreur"}
            </span>
          </div>
          {liveTools.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {liveTools.map((tool) => (
                <span
                  className="rounded-lg border border-border/60 bg-muted/30 px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
                  key={tool.toolCallId}
                >
                  {tool.toolName} ·{" "}
                  {tool.status === "completed"
                    ? "ok"
                    : tool.status === "failed"
                      ? "échec"
                      : "en cours"}
                </span>
              ))}
            </div>
          )}
          {liveText && (
            <div className="whitespace-pre-wrap rounded-xl bg-muted/30 p-3 text-xs leading-relaxed text-foreground">
              {liveText}
            </div>
          )}
          {liveError && (
            <p className="text-destructive" role="alert">
              {liveError}
            </p>
          )}
        </div>
      )}

      {/* Demandes d'approbation interactives (CLI-D11 / CLI-D33) */}
      {canControlRemote &&
        pendingApprovals.map((req) => (
          <div
            className="surface-card space-y-2 border-warning/40"
            key={req.id}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">
                Approbation demandée · {req.toolName}
              </span>
              {req.nonNegotiable && (
                <span className="text-[11px] text-destructive">
                  Action sensible obligatoire
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Cible : <code>{req.target}</code> — Effet : {req.effect}
            </p>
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
              >
                <CheckIcon className="mr-1 size-3.5" />
                Approuver
              </Button>
              {!req.nonNegotiable && (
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
                  variant="outline"
                >
                  Approuver pour cette session (ce type d&apos;outil)
                </Button>
              )}
              <Button
                disabled={busyAction !== null}
                onClick={() =>
                  void sendRemoteAction(
                    { approvalId: req.id, type: "deny" },
                    `deny:${req.id}`
                  )
                }
                size="sm"
                variant="outline"
              >
                <XIcon className="mr-1 size-3.5 text-destructive" />
                Refuser
              </Button>
            </div>
          </div>
        ))}

      {/* Barre d'actions distantes (Arrêter, Annuler dernier run, Explorateur) */}
      {canControlRemote && (
        <div className="flex flex-wrap items-center gap-2">
          {runId && (
            <>
              <Button
                disabled={busyAction !== null || !deviceOnline}
                onClick={() => void sendRemoteAction({ type: "stop" }, "stop")}
                size="sm"
                variant="outline"
              >
                <SquareStopIcon className="mr-1.5 size-3 text-destructive" />
                Arrêter le run
              </Button>
              <Button
                disabled={busyAction !== null || !deviceOnline}
                onClick={() =>
                  void sendRemoteAction({ type: "revert_last_run" }, "revert")
                }
                size="sm"
                variant="outline"
              >
                <RotateCcwIcon className="mr-1.5 size-3.5" />
                Annuler le dernier run
              </Button>
            </>
          )}
          <Button
            onClick={() => setShowExplorer((v) => !v)}
            size="sm"
            variant="outline"
          >
            {showExplorer
              ? "Masquer l'explorateur"
              : "Explorateur de fichiers (lecture seule)"}
          </Button>
        </div>
      )}

      {/* Alerte de conflit avant annulation du dernier run (CLI-D37) */}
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
              variant="destructive"
            >
              Forcer la restauration du checkpoint
            </Button>
            <Button
              onClick={() => setRevertConflicts(null)}
              size="sm"
              variant="outline"
            >
              Annuler
            </Button>
          </div>
        </div>
      )}

      {/* Explorateur Web en lecture seule (CLI-D36) */}
      {showExplorer && canControlRemote && (
        <RemoteFileExplorer deviceId={deviceId} directory={directory} />
      )}

      {/* Diffs et sorties synchronisés avec mention honnête d'expiration 90 j (CLI-D38) */}
      {artifacts.length > 0 && (
        <div className="space-y-2">
          {artifacts.map((art) => (
            <div className="surface-card space-y-1.5 text-xs" key={art.id}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{art.title}</span>
                {art.truncated && (
                  <span className="text-[11px] text-warning">Tronqué</span>
                )}
              </div>
              {art.diffExpired ? (
                <p className="italic text-muted-foreground">
                  {art.expiredNotice ?? "Diff expiré"}
                </p>
              ) : (
                <>
                  {art.diffText && (
                    <pre className="max-h-56 overflow-auto rounded bg-muted/40 p-2 font-mono text-[11px]">
                      {art.diffText}
                    </pre>
                  )}
                  {art.commandOutput && (
                    <pre className="max-h-48 overflow-auto rounded bg-muted/40 p-2 font-mono text-[11px]">
                      {art.commandOutput}
                    </pre>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
