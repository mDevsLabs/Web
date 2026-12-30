"use client";

import {
  ChevronRightIcon,
  EyeIcon,
  Maximize2Icon,
  RefreshCwIcon,
} from "@mdevs/icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  findInFileMatches,
  isLikelyBinaryContent,
  resolveFileLanguage,
  tryPrettyFormatJson,
} from "@/lib/code/file-explorer-utils";
import { cn, fetcher } from "@/lib/utils";
import { ExplorerDirectoryList } from "./file-explorer/directory-list";
import { ExplorerFileViewer } from "./file-explorer/file-viewer";
import type {
  EntrySortMode,
  ExplorerEntry,
  FileResponse,
  ListResponse,
} from "./file-explorer/types";

/**
 * Explorateur de fichiers Web en lecture seule dans le dossier choisi (CLI-D36).
 *
 * Conçu pour rester lisible aussi bien dans le tiroir latéral étroit
 * (navigation liste ↔ aperçu) qu'en fenêtre plein écran (vue scindée).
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
  const [selectedFileSize, setSelectedFileSize] = useState<number | undefined>(
    undefined
  );
  const [dirSearch, setDirSearch] = useState("");
  const [sortMode, setSortMode] = useState<EntrySortMode>("name");
  const [fullscreen, setFullscreen] = useState(false);

  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [wrapLines, setWrapLines] = useState(false);
  const [markdownPreview, setMarkdownPreview] = useState(true);
  const [prettyJson, setPrettyJson] = useState(false);
  const [inFileSearchOpen, setInFileSearchOpen] = useState(false);
  const [inFileQuery, setInFileQuery] = useState("");
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [envFilter, setEnvFilter] = useState("");
  const [copiedTarget, setCopiedTarget] = useState<
    "content" | "path" | string | null
  >(null);

  const normalizedRoot = useMemo(
    () => directory.replace(/\/+$/, "") || "/",
    [directory]
  );
  const rootLabel = useMemo(
    () => normalizedRoot.split("/").filter(Boolean).at(-1) ?? normalizedRoot,
    [normalizedRoot]
  );
  const subpathSegments = useMemo(
    () => subpath.split("/").filter(Boolean),
    [subpath]
  );

  const currentDir = subpath ? `${normalizedRoot}/${subpath}` : normalizedRoot;
  const fullSelectedPath = selectedFile
    ? `${currentDir}/${selectedFile}`
    : null;

  const listKey = `/api/code/devices/${encodeURIComponent(deviceId)}/files?directory=${encodeURIComponent(currentDir)}`;
  const fileKey = selectedFile
    ? `/api/code/devices/${encodeURIComponent(deviceId)}/files?directory=${encodeURIComponent(currentDir)}&file=${encodeURIComponent(selectedFile)}`
    : null;

  const {
    data: listData,
    error: listError,
    isLoading: listLoading,
    mutate: mutateList,
  } = useSWR<ListResponse>(listKey, fetcher, { revalidateOnFocus: false });

  const {
    data: fileData,
    error: fileError,
    isLoading: fileLoading,
    mutate: mutateFile,
  } = useSWR<FileResponse>(fileKey, fetcher, { revalidateOnFocus: false });

  const prevDirectoryRef = useRef(directory);

  const resetFileViewState = () => {
    setInFileQuery("");
    setActiveMatchIndex(0);
    setInFileSearchOpen(false);
    setEnvFilter("");
    setPrettyJson(false);
  };

  useEffect(() => {
    if (prevDirectoryRef.current === directory) {
      return;
    }
    prevDirectoryRef.current = directory;
    setSubpath("");
    setSelectedFile(null);
    setSelectedFileSize(undefined);
    setDirSearch("");
    setInFileQuery("");
    setActiveMatchIndex(0);
    setInFileSearchOpen(false);
    setEnvFilter("");
    setPrettyJson(false);
  }, [directory]);

  const filteredEntries = useMemo(() => {
    const entries = listData?.entries ?? [];
    const needle = dirSearch.trim().toLowerCase();
    const matched = needle
      ? entries.filter((entry) => entry.name.toLowerCase().includes(needle))
      : entries;

    return [...matched].sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === "directory" ? -1 : 1;
      }
      if (sortMode === "size" && a.type === "file" && b.type === "file") {
        return (
          (b.size ?? 0) - (a.size ?? 0) || a.name.localeCompare(b.name, "fr")
        );
      }
      return a.name.localeCompare(b.name, "fr");
    });
  }, [dirSearch, listData?.entries, sortMode]);

  const languageInfo = useMemo(
    () => (selectedFile ? resolveFileLanguage(selectedFile) : null),
    [selectedFile]
  );

  const rawContent =
    fileData && !fileData.envProtected ? fileData.content : null;
  const isBinary = useMemo(
    () => (rawContent === null ? false : isLikelyBinaryContent(rawContent)),
    [rawContent]
  );

  const formattedJson = useMemo(() => {
    if (!languageInfo?.isJson || rawContent === null || isBinary) {
      return null;
    }
    return tryPrettyFormatJson(rawContent);
  }, [isBinary, languageInfo?.isJson, rawContent]);

  const displayedContent = useMemo(() => {
    if (rawContent === null) return null;
    if (prettyJson && formattedJson !== null) {
      return formattedJson;
    }
    return rawContent;
  }, [formattedJson, prettyJson, rawContent]);

  const lines = useMemo(
    () => (displayedContent === null ? [] : displayedContent.split(/\r?\n/)),
    [displayedContent]
  );

  const inFileMatches = useMemo(
    () =>
      inFileSearchOpen && inFileQuery.trim()
        ? findInFileMatches(lines, inFileQuery)
        : [],
    [inFileQuery, inFileSearchOpen, lines]
  );

  const safeActiveMatchIndex =
    inFileMatches.length === 0 ? 0 : activeMatchIndex % inFileMatches.length;

  const filteredEnvNames = useMemo(() => {
    const names = fileData?.variableNames ?? [];
    const needle = envFilter.trim().toLowerCase();
    return needle
      ? names.filter((name) => name.toLowerCase().includes(needle))
      : names;
  }, [envFilter, fileData?.variableNames]);

  async function copyToClipboard(
    value: string,
    key: string,
    successMessage: string
  ) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTarget(key);
      toast.success(successMessage);
      setTimeout(() => {
        setCopiedTarget((prev) => (prev === key ? null : prev));
      }, 1500);
    } catch {
      toast.error("Impossible de copier dans le presse-papiers.");
    }
  }

  function handleNavigateToSegment(index: number) {
    if (index < 0) {
      setSubpath("");
    } else {
      setSubpath(subpathSegments.slice(0, index + 1).join("/"));
    }
    setSelectedFile(null);
    setSelectedFileSize(undefined);
    setDirSearch("");
    resetFileViewState();
  }

  function handleSelectEntry(entry: ExplorerEntry) {
    if (entry.type === "directory") {
      setSubpath((prev) => (prev ? `${prev}/${entry.name}` : entry.name));
      setSelectedFile(null);
      setSelectedFileSize(undefined);
      setDirSearch("");
      resetFileViewState();
    } else {
      setSelectedFile(entry.name);
      setSelectedFileSize(entry.size);
      resetFileViewState();
    }
  }

  const breadcrumbs = (
    <nav
      aria-label="Fil d'Ariane du dossier"
      className="flex min-w-0 flex-wrap items-center gap-0.5 text-[11px] text-muted-foreground"
    >
      <button
        className={cn(
          "max-w-36 truncate rounded px-1 py-0.5 font-mono transition-colors hover:bg-muted/70 hover:text-foreground",
          subpathSegments.length === 0 && !selectedFile
            ? "font-semibold text-foreground"
            : ""
        )}
        onClick={() => handleNavigateToSegment(-1)}
        title={normalizedRoot}
        type="button"
      >
        {rootLabel}
      </button>
      {subpathSegments.map((segment, index) => (
        <span
          className="inline-flex min-w-0 items-center gap-0.5"
          key={`${segment}-${index}`}
        >
          <ChevronRightIcon className="size-3 shrink-0 opacity-60" />
          <button
            className={cn(
              "max-w-28 truncate rounded px-1 py-0.5 font-mono transition-colors hover:bg-muted/70 hover:text-foreground",
              index === subpathSegments.length - 1 && !selectedFile
                ? "font-semibold text-foreground"
                : ""
            )}
            onClick={() => handleNavigateToSegment(index)}
            type="button"
          >
            {segment}
          </button>
        </span>
      ))}
      {selectedFile ? (
        <span className="inline-flex min-w-0 items-center gap-0.5">
          <ChevronRightIcon className="size-3 shrink-0 opacity-60" />
          <span className="max-w-44 truncate px-1 font-mono font-semibold text-foreground">
            {selectedFile}
          </span>
        </span>
      ) : null}
    </nav>
  );

  const sharedListProps = {
    dirSearch,
    filteredEntries,
    listData,
    listError,
    listLoading,
    onDirSearchChange: setDirSearch,
    onNavigateParent: () => handleNavigateToSegment(subpathSegments.length - 2),
    onSelectEntry: handleSelectEntry,
    onToggleSortMode: () =>
      setSortMode((prev) => (prev === "name" ? "size" : "name")),
    selectedFile,
    sortMode,
    subpath,
  };

  const sharedViewerProps = {
    copiedTarget,
    displayedContent,
    envFilter,
    fileData,
    fileError,
    fileLoading,
    filteredEnvNames,
    formattedJson,
    fullSelectedPath,
    inFileMatches,
    inFileQuery,
    inFileSearchOpen,
    isBinary,
    languageInfo,
    lines,
    markdownPreview,
    onBackToList: () => {
      setSelectedFile(null);
      setSelectedFileSize(undefined);
      resetFileViewState();
    },
    onCopy: (value: string, key: string, successMessage: string) =>
      void copyToClipboard(value, key, successMessage),
    onEnvFilterChange: setEnvFilter,
    onInFileQueryChange: (value: string) => {
      setInFileQuery(value);
      setActiveMatchIndex(0);
    },
    onNextMatch: () =>
      setActiveMatchIndex((prev) => (prev + 1) % inFileMatches.length),
    onOpenFullscreen: () => setFullscreen(true),
    onPrevMatch: () =>
      setActiveMatchIndex(
        (prev) => (prev - 1 + inFileMatches.length) % inFileMatches.length
      ),
    onRefresh: () => void mutateFile(),
    onToggleInFileSearch: () => {
      setInFileSearchOpen((prev) => {
        if (prev) setInFileQuery("");
        return !prev;
      });
    },
    onToggleLineNumbers: () => setShowLineNumbers((prev) => !prev),
    onToggleMarkdownPreview: () => setMarkdownPreview((prev) => !prev),
    onTogglePrettyJson: () => {
      setPrettyJson((prev) => !prev);
      setActiveMatchIndex(0);
    },
    onToggleWrapLines: () => setWrapLines((prev) => !prev),
    prettyJson,
    safeActiveMatchIndex,
    selectedFile,
    selectedFileSize,
    showLineNumbers,
    wrapLines,
  };

  return (
    <>
      <section
        aria-label="Explorateur de fichiers en lecture seule"
        className="surface-card flex flex-col space-y-2.5 p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
            <EyeIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">Explorateur (lecture seule)</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              aria-label="Actualiser le dossier"
              className="h-7 w-7 p-0"
              onClick={() => void mutateList()}
              size="sm"
              title="Actualiser"
              type="button"
              variant="outline"
            >
              <RefreshCwIcon
                className={cn("size-3.5", listLoading && "animate-spin")}
              />
            </Button>
            <Button
              aria-label="Ouvrir l'explorateur en plein écran"
              className="h-7 w-7 p-0"
              onClick={() => setFullscreen(true)}
              size="sm"
              title="Ouvrir en plein écran"
              type="button"
              variant="outline"
            >
              <Maximize2Icon className="size-3.5" />
            </Button>
          </div>
        </div>

        {breadcrumbs}

        {selectedFile ? (
          <ExplorerFileViewer {...sharedViewerProps} isModal={false} />
        ) : (
          <ExplorerDirectoryList {...sharedListProps} compactMode />
        )}
      </section>

      <Dialog onOpenChange={setFullscreen} open={fullscreen}>
        <DialogContent className="flex h-[85vh] w-[95vw] max-w-5xl flex-col gap-3 p-4 sm:max-w-5xl">
          <DialogHeader className="shrink-0 gap-1.5 pr-8">
            <DialogTitle className="flex items-center gap-2 text-sm">
              <EyeIcon className="size-4 text-muted-foreground" />
              <span>Explorateur de fichiers (lecture seule)</span>
            </DialogTitle>
            {breadcrumbs}
          </DialogHeader>

          <div className="grid min-h-0 flex-1 gap-3 md:grid-cols-[270px_minmax(0,1fr)]">
            <div className="flex min-h-0 flex-col">
              <ExplorerDirectoryList {...sharedListProps} compactMode={false} />
            </div>
            <div className="flex min-h-0 flex-col">
              <ExplorerFileViewer {...sharedViewerProps} isModal />
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
