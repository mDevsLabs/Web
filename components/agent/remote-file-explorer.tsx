"use client";

import {
  EyeIcon,
  FileTextIcon,
  FolderIcon,
  LockIcon,
  RefreshCwIcon,
} from "@mdevs/icons";
import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/utils";

type ExplorerEntry = {
  name: string;
  type: "file" | "directory";
  size?: number;
  envProtected?: boolean;
};

type ListResponse = {
  directory: string;
  entries: ExplorerEntry[];
  truncated: boolean;
  readOnly: true;
};

type FileResponse = {
  content: string | null;
  truncated?: boolean;
  envProtected?: boolean;
  variableNames?: string[];
  message?: string;
  readOnly: true;
};

/**
 * Explorateur de fichiers Web en lecture seule dans le dossier choisi (CLI-D36).
 *
 * Borné côté serveur et appareil aux racines autorisées, denylist sensible,
 * `.gitignore`/cachés et `.env` (noms de variables seuls). Aucune édition,
 * aucun export en masse.
 */
export function RemoteFileExplorer({
  deviceId,
  directory,
}: {
  deviceId: string;
  directory: string;
}) {
  const [subpath, setSubpath] = useState("");
  const [selectedFile, setSelectedFile] = useState<string | null>(null);

  const currentDir = subpath ? `${directory}/${subpath}` : directory;
  const listKey = `/api/code/devices/${encodeURIComponent(deviceId)}/files?directory=${encodeURIComponent(currentDir)}`;
  const fileKey = selectedFile
    ? `/api/code/devices/${encodeURIComponent(deviceId)}/files?directory=${encodeURIComponent(currentDir)}&file=${encodeURIComponent(selectedFile)}`
    : null;

  const {
    data: listData,
    error: listError,
    mutate,
  } = useSWR<ListResponse>(listKey, fetcher);
  const { data: fileData, error: fileError } = useSWR<FileResponse>(
    fileKey,
    fetcher
  );

  return (
    <section
      aria-label="Explorateur de fichiers en lecture seule"
      className="surface-card space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium">
          <EyeIcon className="size-3.5 text-muted-foreground" />
          <span>Explorateur (lecture seule)</span>
          <code className="max-w-60 truncate text-muted-foreground">
            {currentDir}
          </code>
        </div>
        <div className="flex items-center gap-1.5">
          {subpath && (
            <Button
              onClick={() => {
                const parts = subpath.split("/").filter(Boolean);
                parts.pop();
                setSubpath(parts.join("/"));
                setSelectedFile(null);
              }}
              size="sm"
              variant="outline"
            >
              Dossier parent
            </Button>
          )}
          <Button onClick={() => void mutate()} size="sm" variant="outline">
            <RefreshCwIcon className="size-3.5" />
          </Button>
        </div>
      </div>

      {listError && (
        <p className="text-xs text-destructive">
          Impossible de parcourir ce dossier (appareil hors ligne, racine
          manquante ou accès refusé).
        </p>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <div className="max-h-72 overflow-y-auto rounded-lg border border-border/60 p-1.5">
          {listData?.entries?.length ? (
            <ul className="space-y-0.5 text-xs">
              {listData.entries.map((entry) => (
                <li key={entry.name}>
                  <button
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted/60 focus-visible:outline-2"
                    onClick={() => {
                      if (entry.type === "directory") {
                        setSubpath((prev) =>
                          prev ? `${prev}/${entry.name}` : entry.name
                        );
                        setSelectedFile(null);
                      } else {
                        setSelectedFile(entry.name);
                      }
                    }}
                    type="button"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {entry.type === "directory" ? (
                        <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      ) : entry.envProtected ? (
                        <LockIcon className="size-3.5 shrink-0 text-warning" />
                      ) : (
                        <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className="truncate font-mono">{entry.name}</span>
                    </span>
                    {entry.envProtected && (
                      <span className="text-[10px] text-warning">
                        Variables seules
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-2 text-xs text-muted-foreground">
              Aucun fichier visible dans ce dossier.
            </p>
          )}
          {listData?.truncated && (
            <p className="px-2 pt-2 text-[11px] text-muted-foreground">
              Liste tronquée au plafond technique de sécurité.
            </p>
          )}
        </div>

        <div className="max-h-72 overflow-auto rounded-lg border border-border/60 bg-muted/20 p-3 text-xs">
          {!selectedFile && (
            <p className="text-muted-foreground">
              Sélectionnez un fichier pour l&apos;apercevoir en lecture seule.
            </p>
          )}
          {fileError && (
            <p className="text-destructive">Impossible de lire ce fichier.</p>
          )}
          {fileData?.envProtected && (
            <div className="space-y-2">
              <p className="font-medium text-warning">
                {fileData.message ??
                  "Fichier .env protégé : seules les clés sont affichées."}
              </p>
              <ul className="space-y-1 font-mono text-[11px]">
                {(fileData.variableNames ?? []).map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </div>
          )}
          {fileData && !fileData.envProtected && fileData.content !== null && (
            <div className="space-y-2">
              {fileData.truncated && (
                <p className="text-[11px] text-warning">
                  Aperçu tronqué au plafond technique (512 Ko).
                </p>
              )}
              <pre className="whitespace-pre-wrap break-words font-mono text-[11px]">
                {fileData.content}
              </pre>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
