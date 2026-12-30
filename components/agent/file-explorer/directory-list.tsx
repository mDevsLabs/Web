"use client";

import {
  ArrowLeftIcon,
  ChevronRightIcon,
  FileCodeIcon,
  FileTextIcon,
  FolderIcon,
  Loader2Icon,
  LockIcon,
  SearchIcon,
  XIcon,
} from "@mdevs/icons";
import {
  formatExplorerBytes,
  resolveFileLanguage,
} from "@/lib/code/file-explorer-utils";
import { cn } from "@/lib/utils";
import type { EntrySortMode, ExplorerEntry, ListResponse } from "./types";

/**
 * Liste filtrable et triable des entrées du dossier courant (lecture seule),
 * partagée entre le tiroir étroit et la vue scindée plein écran.
 */
export function ExplorerDirectoryList({
  compactMode,
  dirSearch,
  filteredEntries,
  listData,
  listError,
  listLoading,
  onDirSearchChange,
  onNavigateParent,
  onSelectEntry,
  onToggleSortMode,
  selectedFile,
  sortMode,
  subpath,
}: {
  compactMode: boolean;
  dirSearch: string;
  filteredEntries: ExplorerEntry[];
  listData?: ListResponse;
  listError: unknown;
  listLoading: boolean;
  onDirSearchChange: (value: string) => void;
  onNavigateParent: () => void;
  onSelectEntry: (entry: ExplorerEntry) => void;
  onToggleSortMode: () => void;
  selectedFile: string | null;
  sortMode: EntrySortMode;
  subpath: string;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            aria-label="Filtrer les fichiers du dossier"
            className="field-input h-8 w-full pr-7 pl-8 text-xs"
            onChange={(e) => onDirSearchChange(e.target.value)}
            placeholder="Filtrer fichiers et dossiers…"
            type="text"
            value={dirSearch}
          />
          {dirSearch ? (
            <button
              aria-label="Effacer le filtre"
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => onDirSearchChange("")}
              type="button"
            >
              <XIcon className="size-3" />
            </button>
          ) : null}
        </div>
        <button
          className="chip shrink-0 text-[11px]"
          data-active={sortMode === "size"}
          onClick={onToggleSortMode}
          title={
            sortMode === "name"
              ? "Trié par nom — cliquer pour trier par taille"
              : "Trié par taille — cliquer pour trier par nom"
          }
          type="button"
        >
          {sortMode === "size" ? "Taille" : "Nom"}
        </button>
      </div>

      {listError ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
          Impossible de parcourir ce dossier (appareil hors ligne, racine
          manquante ou accès refusé).
        </p>
      ) : null}

      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto rounded-lg border border-border/60 bg-background/50 p-1.5",
          compactMode ? "max-h-[420px]" : "h-full"
        )}
      >
        {listLoading && !listData ? (
          <div className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
            <Loader2Icon className="size-3.5 animate-spin" />
            Chargement du dossier…
          </div>
        ) : filteredEntries.length > 0 ? (
          <ul className="space-y-0.5 text-xs">
            {subpath ? (
              <li>
                <button
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                  onClick={onNavigateParent}
                  type="button"
                >
                  <ArrowLeftIcon className="size-3.5 shrink-0" />
                  <span className="font-mono">..</span>
                </button>
              </li>
            ) : null}
            {filteredEntries.map((entry) => {
              const isSelected =
                entry.type === "file" && entry.name === selectedFile;
              const entryLang =
                entry.type === "file" && !entry.envProtected
                  ? resolveFileLanguage(entry.name)
                  : null;
              return (
                <li key={entry.name}>
                  <button
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors focus-visible:outline-2",
                      isSelected
                        ? "bg-muted font-medium text-foreground"
                        : "hover:bg-muted/60"
                    )}
                    onClick={() => onSelectEntry(entry)}
                    type="button"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {entry.type === "directory" ? (
                        <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      ) : entry.envProtected ? (
                        <LockIcon className="size-3.5 shrink-0 text-warning" />
                      ) : entryLang?.shikiLang ? (
                        <FileCodeIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      ) : (
                        <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className="truncate font-mono text-[11.5px]">
                        {entry.name}
                      </span>
                    </span>
                    <span className="shrink-0 text-[10.5px] text-muted-foreground">
                      {entry.envProtected ? (
                        <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-warning">
                          Clés seules
                        </span>
                      ) : entry.type === "directory" ? (
                        <ChevronRightIcon className="size-3 opacity-50" />
                      ) : (
                        formatExplorerBytes(entry.size)
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="p-3 text-xs text-muted-foreground">
            {dirSearch.trim()
              ? `Aucun résultat pour « ${dirSearch.trim()} ».`
              : "Aucun fichier visible dans ce dossier."}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          {filteredEntries.length} élément
          {filteredEntries.length > 1 ? "s" : ""}
          {dirSearch.trim() && listData?.entries
            ? ` sur ${listData.entries.length}`
            : ""}
        </span>
        {listData?.truncated ? (
          <span className="text-warning">Liste plafonnée (sécurité)</span>
        ) : null}
      </div>
    </div>
  );
}
