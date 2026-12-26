"use client";

import {
  ChevronDownIcon,
  FolderIcon,
  GitBranchIcon,
  Loader2Icon,
  RefreshCwIcon,
  TerminalIcon,
  WrenchIcon,
} from "@mdevs/icons";
import { useState } from "react";
import useSWR from "swr";
import { RemoteFileExplorer } from "@/components/agent/remote-file-explorer";
import { Button } from "@/components/ui/button";
import type {
  RemoteLiveShellItem,
  RemoteLiveToolItem,
  RemoteSyncedArtifact,
} from "@/hooks/use-remote-run-stream";
import { cn, fetcher } from "@/lib/utils";

type DrawerTab = "files" | "diffs" | "commands" | "outputs";

type CliCommandOption = {
  description: string;
  name: string;
};

type RemoteGitDiffResponse = {
  branch?: string | null;
  changedFiles?: Array<{ path: string; status: string }>;
  diffText?: string;
  isGitRepo?: boolean;
  message?: string;
  ok?: boolean;
  truncated?: boolean;
};

function UnifiedDiffViewer({ diffText }: { diffText: string }) {
  const lines = diffText.split(/\r?\n/);
  return (
    <pre className="max-h-[420px] overflow-auto rounded-lg border border-border/50 bg-background/80 p-2 font-mono text-[11px] leading-5">
      {lines.map((line, index) => {
        const lineClass =
          line.startsWith("+") && !line.startsWith("+++")
            ? "bg-success/10 text-success"
            : line.startsWith("-") && !line.startsWith("---")
              ? "bg-destructive/10 text-destructive"
              : line.startsWith("@@")
                ? "bg-info/10 text-info"
                : "text-foreground/90";
        return (
          <div className={cn("px-1.5 whitespace-pre", lineClass)} key={index}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

/**
 * Tiroir latéral unifié pour l'exécution sur appareil local (équivalent du
 * panneau « Terminal VM » en mode Cloud) :
 * - Explorateur de fichiers confiné en lecture seule ;
 * - Diffs Git en direct et artefacts synchronisés ;
 * - Lanceur de commandes slash CLI ;
 * - Journal des outils et commandes shell exécutés.
 */
export function RemoteWorkspaceDrawer({
  artifacts,
  canControlRemote,
  deviceId,
  deviceName,
  deviceOnline,
  directory,
  liveShells,
  liveTools,
  onRunCommand,
}: {
  artifacts: RemoteSyncedArtifact[];
  canControlRemote: boolean;
  deviceId: string;
  deviceName: string;
  deviceOnline: boolean;
  directory: string;
  liveShells: RemoteLiveShellItem[];
  liveTools: RemoteLiveToolItem[];
  onRunCommand: (name: string, args: string) => Promise<void> | void;
}) {
  const [tab, setTab] = useState<DrawerTab>("files");
  const [selectedCommand, setSelectedCommand] = useState("");
  const [commandArgs, setCommandArgs] = useState("");
  const [runningCmd, setRunningCmd] = useState(false);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>(
    {}
  );

  const {
    data: diffData,
    error: diffError,
    isLoading: diffLoading,
    mutate: refreshDiff,
  } = useSWR<RemoteGitDiffResponse>(
    tab === "diffs" && deviceOnline
      ? `/api/code/devices/${encodeURIComponent(deviceId)}/diff?directory=${encodeURIComponent(directory)}`
      : null,
    fetcher,
    { revalidateOnFocus: false }
  );

  const { data: commandsData, isLoading: commandsLoading } = useSWR<{
    commands: CliCommandOption[];
    ok: boolean;
  }>(
    tab === "commands" && canControlRemote && deviceOnline
      ? `/api/code/remote/commands?deviceId=${encodeURIComponent(deviceId)}&directory=${encodeURIComponent(directory)}`
      : null,
    fetcher,
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );

  const cliCommands = commandsData?.commands ?? [];
  const outputsCount = liveTools.length + liveShells.length;

  async function handleRunCommand(event: React.FormEvent) {
    event.preventDefault();
    const cleaned = selectedCommand.trim().replace(/^\/+/, "");
    if (!cleaned) return;
    setRunningCmd(true);
    try {
      await onRunCommand(cleaned, commandArgs.trim());
      setCommandArgs("");
    } finally {
      setRunningCmd(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          className="chip text-xs"
          data-active={tab === "files"}
          onClick={() => setTab("files")}
          type="button"
        >
          <FolderIcon className="mr-1 size-3.5" />
          Fichiers
        </button>
        <button
          className="chip text-xs"
          data-active={tab === "diffs"}
          onClick={() => setTab("diffs")}
          type="button"
        >
          <GitBranchIcon className="mr-1 size-3.5" />
          Diffs Git
        </button>
        {canControlRemote ? (
          <button
            className="chip text-xs"
            data-active={tab === "commands"}
            onClick={() => setTab("commands")}
            type="button"
          >
            <TerminalIcon className="mr-1 size-3.5" />
            Commandes
          </button>
        ) : null}
        <button
          className="chip text-xs"
          data-active={tab === "outputs"}
          onClick={() => setTab("outputs")}
          type="button"
        >
          <WrenchIcon className="mr-1 size-3.5" />
          Sorties{outputsCount > 0 ? ` (${outputsCount})` : ""}
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        {tab === "files" ? (
          deviceOnline ? (
            <RemoteFileExplorer deviceId={deviceId} directory={directory} />
          ) : (
            <div className="surface-muted text-xs text-muted-foreground">
              L&apos;appareil « {deviceName} » est hors ligne.
              L&apos;explorateur de fichiers sera disponible dès sa reconnexion.
            </div>
          )
        ) : null}

        {tab === "diffs" ? (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate font-medium text-foreground">
                  {diffData?.branch
                    ? `Branche : ${diffData.branch}`
                    : "Diffs du dossier local"}
                </span>
              </div>
              {deviceOnline ? (
                <Button
                  disabled={diffLoading}
                  onClick={() => void refreshDiff()}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <RefreshCwIcon
                    className={cn("size-3.5", diffLoading && "animate-spin")}
                  />
                </Button>
              ) : null}
            </div>

            {deviceOnline ? (
              diffLoading ? (
                <div className="flex items-center gap-2 py-4 text-muted-foreground">
                  <Loader2Icon className="size-3.5 animate-spin" />
                  Lecture du diff Git sur {deviceName}…
                </div>
              ) : diffError ? (
                <p className="text-destructive">
                  Impossible de récupérer le diff Git pour ce dossier.
                </p>
              ) : diffData?.isGitRepo === false ? (
                <p className="surface-muted text-muted-foreground">
                  Ce dossier n&apos;est pas un dépôt Git.
                </p>
              ) : (
                <>
                  {diffData?.changedFiles?.length ? (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        Fichiers modifiés ({diffData.changedFiles.length})
                      </p>
                      <ul className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-border/50 bg-muted/20 p-2 font-mono text-[11px]">
                        {diffData.changedFiles.map((file) => (
                          <li
                            className="flex items-center justify-between gap-2"
                            key={`${file.status}:${file.path}`}
                          >
                            <span className="truncate">{file.path}</span>
                            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold">
                              {file.status}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <p className="surface-muted text-muted-foreground">
                      Aucune modification non validée dans ce dépôt.
                    </p>
                  )}

                  {diffData?.diffText ? (
                    <UnifiedDiffViewer diffText={diffData.diffText} />
                  ) : null}
                </>
              )
            ) : (
              <p className="surface-muted text-muted-foreground">
                Appareil hors ligne : seuls les artefacts déjà synchronisés
                ci-dessous sont consultables.
              </p>
            )}

            {artifacts.length > 0 ? (
              <div className="space-y-2 border-t border-border/40 pt-3">
                <p className="text-[11px] font-medium text-muted-foreground">
                  Artefacts synchronisés ({artifacts.length})
                </p>
                {artifacts.map((art) => (
                  <div
                    className="surface-card space-y-1.5 p-3 text-xs"
                    key={art.id}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{art.title}</span>
                      {art.truncated ? (
                        <span className="text-[11px] text-warning">
                          Tronqué
                        </span>
                      ) : null}
                    </div>
                    {art.diffExpired ? (
                      <p className="italic text-muted-foreground">
                        {art.expiredNotice ?? "Diff expiré"}
                      </p>
                    ) : (
                      <>
                        {art.diffText ? (
                          <UnifiedDiffViewer diffText={art.diffText} />
                        ) : null}
                        {art.commandOutput ? (
                          <pre className="max-h-40 overflow-auto rounded bg-muted/40 p-2 font-mono text-[11px]">
                            {art.commandOutput}
                          </pre>
                        ) : null}
                      </>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {tab === "commands" && canControlRemote ? (
          <form
            className="space-y-3 text-xs"
            onSubmit={(e) => void handleRunCommand(e)}
          >
            <p className="text-muted-foreground">
              Exécutez une commande slash configurée sur{" "}
              <strong className="text-foreground">{deviceName}</strong> dans ce
              dossier.
            </p>
            {commandsLoading ? (
              <div className="flex items-center gap-2 text-muted-foreground">
                <Loader2Icon className="size-3.5 animate-spin" />
                Chargement des commandes CLI…
              </div>
            ) : cliCommands.length > 0 ? (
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
              <p className="surface-muted text-muted-foreground">
                Saisissez le nom d&apos;une commande (ex. <code>review</code>,{" "}
                <code>compact</code>).
              </p>
            )}

            <div className="space-y-2">
              <input
                aria-label="Nom de la commande CLI"
                className="field-input w-full font-mono text-xs"
                onChange={(e) => setSelectedCommand(e.target.value)}
                placeholder="Nom de commande (sans /)"
                type="text"
                value={selectedCommand}
              />
              <input
                aria-label="Arguments de la commande CLI"
                className="field-input w-full text-xs"
                onChange={(e) => setCommandArgs(e.target.value)}
                placeholder="Arguments facultatifs…"
                type="text"
                value={commandArgs}
              />
              <Button
                className="w-full"
                disabled={
                  runningCmd || !deviceOnline || !selectedCommand.trim()
                }
                size="sm"
                type="submit"
              >
                {runningCmd ? (
                  <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <TerminalIcon className="mr-1.5 size-3.5" />
                )}
                Lancer la commande
              </Button>
            </div>
          </form>
        ) : null}

        {tab === "outputs" ? (
          <div className="space-y-2.5 text-xs">
            {outputsCount === 0 ? (
              <p className="surface-muted text-muted-foreground">
                Aucune exécution d&apos;outil ou de commande shell sur le tour
                courant.
              </p>
            ) : null}

            {liveTools.map((tool) => {
              const isExpanded = Boolean(expandedTools[tool.toolCallId]);
              const hasDetails = Boolean(
                tool.inputPreview || tool.output || tool.error
              );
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
                    <div className="min-w-0 flex-1">
                      <span className="font-mono text-[11px] font-semibold text-foreground">
                        {tool.toolName}
                      </span>
                      {tool.inputPreview ? (
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {tool.inputPreview}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={cn(
                          "text-[11px] font-medium",
                          tool.status === "completed"
                            ? "text-success"
                            : tool.status === "failed"
                              ? "text-destructive"
                              : "text-info"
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
                            isExpanded && "rotate-180"
                          )}
                        />
                      ) : null}
                    </div>
                  </button>
                  {isExpanded && hasDetails ? (
                    <div className="space-y-1.5 border-t border-border/40 px-3 py-2">
                      {tool.inputPreview ? (
                        <pre className="max-h-28 overflow-auto rounded bg-background/70 p-2 font-mono text-[11px] text-muted-foreground">
                          {tool.inputPreview}
                        </pre>
                      ) : null}
                      {tool.output ? (
                        <pre className="max-h-48 overflow-auto rounded bg-background/70 p-2 font-mono text-[11px] text-foreground">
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

            {liveShells.map((shell) => (
              <div
                className="space-y-1.5 rounded-xl border border-border/60 bg-muted/20 p-2.5"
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
                  <pre className="max-h-44 overflow-auto rounded bg-background/70 p-2 font-mono text-[11px] text-foreground">
                    {shell.output}
                  </pre>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
