"use client";

import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  Code2Icon,
  CopyIcon,
  EyeIcon,
  FileTextIcon,
  HashIcon,
  Loader2Icon,
  LockIcon,
  Maximize2Icon,
  RefreshCwIcon,
  SearchIcon,
  XIcon,
} from "@mdevs/icons";
import dynamic from "next/dynamic";
import { MessageResponse } from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import {
  formatExplorerBytes,
  type InFileMatch,
  type resolveFileLanguage,
} from "@/lib/code/file-explorer-utils";
import { cn } from "@/lib/utils";
import { HighlightedPlainCode } from "./highlighted-plain-code";
import type { FileResponse } from "./types";

const CodeBlockContent = dynamic(
  () =>
    import("@/components/ai-elements/code-block").then(
      (mod) => mod.CodeBlockContent
    ),
  { ssr: false }
);

/**
 * Visionneuse lecture seule d'un fichier sélectionné : barre d'actions,
 * recherche intra-fichier, rendu Markdown/Shiki, gestion des binaires et
 * affichage filtrable des clés `.env`.
 */
export function ExplorerFileViewer({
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
  isModal,
  languageInfo,
  lines,
  markdownPreview,
  onBackToList,
  onCopy,
  onEnvFilterChange,
  onInFileQueryChange,
  onNextMatch,
  onOpenFullscreen,
  onPrevMatch,
  onRefresh,
  onToggleInFileSearch,
  onToggleLineNumbers,
  onToggleMarkdownPreview,
  onTogglePrettyJson,
  onToggleWrapLines,
  prettyJson,
  safeActiveMatchIndex,
  selectedFile,
  selectedFileSize,
  showLineNumbers,
  wrapLines,
}: {
  copiedTarget: "content" | "path" | string | null;
  displayedContent: string | null;
  envFilter: string;
  fileData?: FileResponse;
  fileError: unknown;
  fileLoading: boolean;
  filteredEnvNames: string[];
  formattedJson: string | null;
  fullSelectedPath: string | null;
  inFileMatches: InFileMatch[];
  inFileQuery: string;
  inFileSearchOpen: boolean;
  isBinary: boolean;
  isModal: boolean;
  languageInfo: ReturnType<typeof resolveFileLanguage> | null;
  lines: string[];
  markdownPreview: boolean;
  onBackToList: () => void;
  onCopy: (value: string, key: string, successMessage: string) => void;
  onEnvFilterChange: (value: string) => void;
  onInFileQueryChange: (value: string) => void;
  onNextMatch: () => void;
  onOpenFullscreen: () => void;
  onPrevMatch: () => void;
  onRefresh: () => void;
  onToggleInFileSearch: () => void;
  onToggleLineNumbers: () => void;
  onToggleMarkdownPreview: () => void;
  onTogglePrettyJson: () => void;
  onToggleWrapLines: () => void;
  prettyJson: boolean;
  safeActiveMatchIndex: number;
  selectedFile: string | null;
  selectedFileSize?: number;
  showLineNumbers: boolean;
  wrapLines: boolean;
}) {
  if (!selectedFile) {
    return (
      <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border/60 bg-muted/15 p-6 text-center text-xs text-muted-foreground">
        <EyeIcon className="size-5 opacity-60" />
        <p>Sélectionnez un fichier pour l&apos;inspecter en lecture seule.</p>
      </div>
    );
  }

  const showMarkdownRendered =
    Boolean(languageInfo?.isMarkdown) &&
    markdownPreview &&
    !inFileSearchOpen &&
    displayedContent !== null &&
    !isBinary;

  const useShikiView =
    Boolean(languageInfo?.shikiLang) &&
    !inFileSearchOpen &&
    !showMarkdownRendered &&
    displayedContent !== null &&
    !isBinary;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-border/60 bg-muted/25 px-2.5 py-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {isModal ? null : (
            <Button
              className="h-7 px-2 text-xs"
              onClick={onBackToList}
              size="sm"
              type="button"
              variant="ghost"
            >
              <ArrowLeftIcon className="mr-1 size-3.5" />
              Fichiers
            </Button>
          )}
          <span className="max-w-44 truncate font-mono text-xs font-semibold text-foreground">
            {selectedFile}
          </span>
          {languageInfo && !fileData?.envProtected ? (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {languageInfo.label}
            </span>
          ) : null}
          {!fileData?.envProtected && !isBinary && displayedContent !== null ? (
            <span className="text-[10.5px] text-muted-foreground">
              {lines.length} ligne{lines.length > 1 ? "s" : ""}
            </span>
          ) : null}
          {selectedFileSize === undefined ? null : (
            <span className="text-[10.5px] text-muted-foreground">
              {formatExplorerBytes(selectedFileSize)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {languageInfo?.isMarkdown &&
          !isBinary &&
          displayedContent !== null ? (
            <button
              className="chip h-6 px-2 text-[10.5px]"
              data-active={markdownPreview}
              onClick={onToggleMarkdownPreview}
              type="button"
            >
              {markdownPreview ? "Code" : "Aperçu"}
            </button>
          ) : null}

          {formattedJson === null ? null : (
            <button
              className="chip h-6 px-2 text-[10.5px]"
              data-active={prettyJson}
              onClick={onTogglePrettyJson}
              title="Formater le JSON"
              type="button"
            >
              <Code2Icon className="mr-1 size-3" />
              Formaté
            </button>
          )}

          {!fileData?.envProtected && !isBinary && displayedContent !== null ? (
            <>
              <button
                aria-label="Rechercher dans le fichier"
                className="chip h-6 px-1.5 text-[10.5px]"
                data-active={inFileSearchOpen}
                onClick={onToggleInFileSearch}
                title="Rechercher dans le fichier"
                type="button"
              >
                <SearchIcon className="size-3" />
              </button>
              <button
                aria-label="Afficher ou masquer les numéros de ligne"
                className="chip h-6 px-1.5 text-[10.5px]"
                data-active={showLineNumbers}
                onClick={onToggleLineNumbers}
                title="Numéros de ligne"
                type="button"
              >
                <HashIcon className="size-3" />
              </button>
              <button
                aria-label="Activer ou désactiver le retour à la ligne"
                className="chip h-6 px-2 text-[10.5px]"
                data-active={wrapLines}
                onClick={onToggleWrapLines}
                title="Retour à la ligne"
                type="button"
              >
                Wrap
              </button>
              <Button
                aria-label="Copier le contenu du fichier"
                className="h-6 px-2 text-[10.5px]"
                onClick={() =>
                  onCopy(
                    displayedContent,
                    "content",
                    "Contenu du fichier copié."
                  )
                }
                size="sm"
                title="Copier le contenu"
                type="button"
                variant="ghost"
              >
                {copiedTarget === "content" ? (
                  <CheckIcon className="mr-1 size-3 text-success" />
                ) : (
                  <CopyIcon className="mr-1 size-3" />
                )}
                Copier
              </Button>
            </>
          ) : null}

          {fullSelectedPath ? (
            <Button
              aria-label="Copier le chemin complet"
              className="h-6 px-2 text-[10.5px]"
              onClick={() => onCopy(fullSelectedPath, "path", "Chemin copié.")}
              size="sm"
              title={`Copier le chemin : ${fullSelectedPath}`}
              type="button"
              variant="ghost"
            >
              {copiedTarget === "path" ? (
                <CheckIcon className="size-3 text-success" />
              ) : (
                <span>Chemin</span>
              )}
            </Button>
          ) : null}

          <Button
            aria-label="Actualiser le fichier"
            className="h-6 w-6 p-0"
            onClick={onRefresh}
            size="sm"
            title="Actualiser"
            type="button"
            variant="ghost"
          >
            <RefreshCwIcon
              className={cn("size-3", fileLoading && "animate-spin")}
            />
          </Button>

          {isModal ? null : (
            <Button
              aria-label="Ouvrir en plein écran"
              className="h-6 w-6 p-0"
              onClick={onOpenFullscreen}
              size="sm"
              title="Plein écran"
              type="button"
              variant="ghost"
            >
              <Maximize2Icon className="size-3" />
            </Button>
          )}
        </div>
      </div>

      {inFileSearchOpen && !fileData?.envProtected && !isBinary ? (
        <div className="flex items-center gap-1.5 rounded-lg border border-border/60 bg-background px-2 py-1">
          <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            aria-label="Rechercher un texte dans ce fichier"
            autoFocus
            className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
            onChange={(e) => onInFileQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && inFileMatches.length > 0) {
                e.preventDefault();
                if (e.shiftKey) onPrevMatch();
                else onNextMatch();
              } else if (e.key === "Escape") {
                onToggleInFileSearch();
              }
            }}
            placeholder="Rechercher dans le fichier…"
            type="text"
            value={inFileQuery}
          />
          {inFileQuery.trim() ? (
            <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
              {inFileMatches.length > 0
                ? `${safeActiveMatchIndex + 1}/${inFileMatches.length}`
                : "0/0"}
            </span>
          ) : null}
          <Button
            aria-label="Occurrence précédente"
            className="h-6 w-6 p-0"
            disabled={inFileMatches.length === 0}
            onClick={onPrevMatch}
            size="sm"
            type="button"
            variant="ghost"
          >
            <ChevronUpIcon className="size-3.5" />
          </Button>
          <Button
            aria-label="Occurrence suivante"
            className="h-6 w-6 p-0"
            disabled={inFileMatches.length === 0}
            onClick={onNextMatch}
            size="sm"
            type="button"
            variant="ghost"
          >
            <ChevronDownIcon className="size-3.5" />
          </Button>
          <Button
            aria-label="Fermer la recherche"
            className="h-6 w-6 p-0"
            onClick={onToggleInFileSearch}
            size="sm"
            type="button"
            variant="ghost"
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      ) : null}

      <div
        className={cn(
          "min-h-0 flex-1 overflow-auto rounded-lg border border-border/60 bg-background/80",
          isModal ? "h-full" : "max-h-[460px]"
        )}
      >
        {fileLoading && !fileData ? (
          <div className="flex items-center gap-2 p-4 text-xs text-muted-foreground">
            <Loader2Icon className="size-3.5 animate-spin" />
            Lecture de {selectedFile}…
          </div>
        ) : fileError ? (
          <div className="p-4 text-xs text-destructive">
            Impossible de lire ce fichier (droits insuffisants, fichier protégé
            ou appareil hors ligne).
          </div>
        ) : fileData?.envProtected ? (
          <div className="space-y-3 p-3 text-xs">
            <div className="surface-muted flex items-start gap-2 text-warning">
              <LockIcon className="mt-0.5 size-4 shrink-0" />
              <span>
                {fileData.message ??
                  "Fichier .env protégé : le contenu n'est jamais lu ni transmis, seuls les noms de variables sont affichés."}
              </span>
            </div>
            {(fileData.variableNames?.length ?? 0) > 0 ? (
              <>
                <div className="relative">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    aria-label="Filtrer les variables d'environnement"
                    className="field-input h-8 w-full pl-8 text-xs"
                    onChange={(e) => onEnvFilterChange(e.target.value)}
                    placeholder={`Filtrer parmi ${fileData.variableNames?.length} variable(s)…`}
                    type="text"
                    value={envFilter}
                  />
                </div>
                <ul className="divide-y divide-border/40 rounded-lg border border-border/50 bg-background">
                  {filteredEnvNames.map((varName) => (
                    <li
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                      key={varName}
                    >
                      <code className="truncate font-mono text-[11.5px] text-foreground">
                        {varName}
                      </code>
                      <button
                        aria-label={`Copier le nom de variable ${varName}`}
                        className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        onClick={() =>
                          onCopy(
                            varName,
                            `env:${varName}`,
                            `Nom « ${varName} » copié.`
                          )
                        }
                        type="button"
                      >
                        {copiedTarget === `env:${varName}` ? (
                          <CheckIcon className="size-3 text-success" />
                        ) : (
                          <CopyIcon className="size-3" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-muted-foreground">
                Aucune variable détectée dans ce fichier.
              </p>
            )}
          </div>
        ) : isBinary ? (
          <div className="flex flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
            <FileTextIcon className="size-5 opacity-60" />
            <p className="font-medium text-foreground">
              Fichier binaire détecté
            </p>
            <p>
              L&apos;aperçu texte n&apos;est pas disponible pour ce type de
              fichier
              {selectedFileSize === undefined
                ? ""
                : ` (${formatExplorerBytes(selectedFileSize)})`}
              .
            </p>
          </div>
        ) : displayedContent === null ? null : (
          <div className="flex flex-col">
            {fileData?.truncated ? (
              <div className="border-b border-warning/30 bg-warning/10 px-3 py-1.5 text-[11px] text-warning">
                Aperçu tronqué au plafond technique de sécurité (512 Ko).
              </div>
            ) : null}

            {showMarkdownRendered ? (
              <div className="prose prose-sm dark:prose-invert max-w-none p-4 text-xs leading-6">
                <MessageResponse>{displayedContent}</MessageResponse>
              </div>
            ) : useShikiView && languageInfo?.shikiLang ? (
              <div
                className={cn(
                  "[&_pre]:!m-0 [&_pre]:!p-3 [&_pre]:!text-[11.5px] [&_pre]:!leading-5 [&_code]:!text-[11.5px]",
                  wrapLines
                    ? "[&_pre]:!whitespace-pre-wrap [&_pre]:!break-words"
                    : "[&_pre]:!whitespace-pre"
                )}
              >
                <CodeBlockContent
                  code={displayedContent}
                  language={languageInfo.shikiLang}
                  showLineNumbers={showLineNumbers}
                />
              </div>
            ) : (
              <HighlightedPlainCode
                activeMatchIndex={safeActiveMatchIndex}
                lines={lines}
                matches={inFileMatches}
                showLineNumbers={showLineNumbers}
                wrapLines={wrapLines}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
