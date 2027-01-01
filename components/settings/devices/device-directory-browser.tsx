"use client";

import {
  ArrowUpIcon,
  FolderIcon,
  FolderSearchIcon,
  Loader2Icon,
  SearchIcon,
} from "@mdevs/icons";
import { Button } from "@/components/ui/button";
import type { DirectoryBrowseState } from "./types";

/**
 * Explorateur et champ de recherche des dossiers candidats d'un appareil CLI.
 */
export function DeviceDirectoryBrowser({
  busy,
  dirBrowser,
  onNavigate,
  onRequestRoot,
  onSearchChange,
  onSelectSuggestionDraft,
}: {
  busy: boolean;
  dirBrowser: DirectoryBrowseState;
  onNavigate: (base: string) => void;
  onRequestRoot: (path: string) => void;
  onSearchChange: (query: string) => void;
  onSelectSuggestionDraft: (path: string) => void;
}) {
  return (
    <div className="space-y-2.5 rounded-xl border border-border/60 bg-muted/20 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <FolderSearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="font-medium text-foreground">
            {dirBrowser.mode === "live"
              ? "Dossiers sur l'appareil"
              : "Suggestions de dossiers (appareil hors ligne)"}
          </span>
          {dirBrowser.base && (
            <code className="max-w-56 truncate text-muted-foreground">
              {dirBrowser.base}
            </code>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {dirBrowser.parent && dirBrowser.mode === "live" && (
            <Button
              disabled={dirBrowser.loading}
              onClick={() => onNavigate(dirBrowser.parent ?? "")}
              size="sm"
              type="button"
              variant="outline"
            >
              <ArrowUpIcon className="mr-1 size-3" />
              Parent
            </Button>
          )}
          {dirBrowser.base && dirBrowser.mode === "live" && (
            <Button
              disabled={busy}
              onClick={() => onRequestRoot(dirBrowser.base)}
              size="sm"
              type="button"
            >
              Demander ce dossier
            </Button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            aria-label="Rechercher un dossier sur l'appareil"
            className="field-input w-full pl-8 text-xs"
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Rechercher un dossier…"
            type="search"
            value={dirBrowser.query}
          />
        </div>
      </div>

      {dirBrowser.error && (
        <p className="text-destructive">{dirBrowser.error}</p>
      )}

      {dirBrowser.loading ? (
        <div className="flex items-center gap-2 py-2 text-muted-foreground">
          <Loader2Icon className="size-3.5 animate-spin" />
          Recherche des dossiers…
        </div>
      ) : dirBrowser.directories.length === 0 ? (
        <p className="py-1 text-muted-foreground">
          {dirBrowser.mode === "live"
            ? "Aucun sous-dossier visible dans ce répertoire."
            : "Appareil hors ligne : saisissez un chemin ci-dessus ou lancez « mai dossiers chercher » directement sur l'appareil."}
        </p>
      ) : (
        <ul className="max-h-52 space-y-1 overflow-y-auto">
          {dirBrowser.directories.map((entry) => (
            <li
              className="flex items-center justify-between gap-2 rounded-lg border border-border/40 bg-background/70 px-2.5 py-1.5"
              key={entry.path}
            >
              <button
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left hover:text-foreground"
                onClick={() => {
                  if (dirBrowser.mode === "live") {
                    onNavigate(entry.path);
                  } else {
                    onSelectSuggestionDraft(entry.path);
                  }
                }}
                type="button"
              >
                <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate font-mono">
                  {dirBrowser.mode === "live" ? `${entry.name}/` : entry.path}
                </span>
              </button>
              <Button
                disabled={busy}
                onClick={() => onRequestRoot(entry.path)}
                size="sm"
                type="button"
                variant="outline"
              >
                Choisir
              </Button>
            </li>
          ))}
        </ul>
      )}

      {dirBrowser.truncated && (
        <p className="text-[11px] text-muted-foreground">
          Affichage limité aux 100 premiers dossiers. Affinez la recherche
          ci-dessus.
        </p>
      )}
    </div>
  );
}
