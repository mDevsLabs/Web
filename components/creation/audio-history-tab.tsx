"use client";

import {
  DownloadIcon,
  MusicIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  RefreshCwIcon,
  Trash2Icon,
  Wand2Icon,
} from "@mdevs/icons";
import { AsyncState } from "@/components/common/async-state";
import { cn } from "@/lib/utils";

type AudioHistoryItem = {
  audio_url: string;
  created_at: string;
  id: string | number;
  input_text: string;
  model: string;
  pinned?: boolean | null;
  title?: string | null;
  voice?: string | null;
};

export function AudioHistoryTab({
  formatAudioModelName,
  formatDate,
  history,
  historyError,
  isLoadingHistory,
  mutateHistory,
  onCreateFirst,
  onDelete,
  onEdit,
  onTogglePin,
}: {
  formatAudioModelName: (modelId: string) => string;
  formatDate: (value: string) => string;
  history: AudioHistoryItem[];
  historyError: unknown;
  isLoadingHistory: boolean;
  mutateHistory: () => unknown;
  onCreateFirst: () => void;
  onDelete: (id: string) => void;
  onEdit: (item: { id: string; title: string }) => void;
  onTogglePin: (id: string, currentlyPinned: boolean) => void;
}) {
  return (
    <div className="mx-auto max-w-7xl flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-foreground">
            Vos générations audio
          </h2>
          <p className="text-xs text-muted-foreground">
            Retrouvez et réécoutez tous les audios et voix créés précédemment
          </p>
        </div>

        <button
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border/60 text-xs font-semibold hover:bg-muted/40 transition cursor-pointer"
          onClick={() => mutateHistory()}
          type="button"
        >
          <RefreshCwIcon className="size-3.5" />
          Actualiser
        </button>
      </div>

      <AsyncState
        emptyAction={
          <button
            className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary text-primary-foreground px-4 py-2 text-xs font-semibold shadow-sm transition hover:opacity-90 cursor-pointer"
            onClick={onCreateFirst}
            type="button"
          >
            <Wand2Icon className="size-3.5" />
            Créer mon premier audio
          </button>
        }
        emptyDescription="Toutes vos synthèses vocales générées apparaîtront ici avec possibilité d'écoute et de téléchargement."
        emptyIcon={MusicIcon}
        emptyTitle="Aucun enregistrement dans votre historique"
        error={historyError && history.length === 0 ? historyError : undefined}
        errorMessage="Impossible de récupérer vos audios générés. Vérifiez votre connexion et réessayez."
        errorTitle="Erreur lors du chargement de l'historique audio"
        isEmpty={history.length === 0}
        isLoading={isLoadingHistory && history.length === 0}
        loadingLabel="Chargement de votre historique audio..."
        onRetry={() => void mutateHistory()}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {history.map((item) => (
            <div
              className={cn(
                "surface-card relative flex flex-col justify-between gap-3 p-4 shadow-xs transition",
                item.pinned
                  ? "border-warning/50 bg-warning/5 dark:bg-warning/10"
                  : "border-border/60 hover:border-info/30"
              )}
              key={item.id}
            >
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-info/10 text-info border border-info/20">
                      {item.voice
                        ? item.voice.replace("flux-", "").replace("-en", "")
                        : "Voix"}
                    </span>
                    {item.pinned && (
                      <span className="flex items-center gap-1 text-[10px] font-bold text-warning bg-warning/10 border border-warning/20 px-2 py-0.5 rounded-full">
                        <PinIcon className="size-2.5 fill-current" />
                        Épinglé
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground font-mono">
                    {formatDate(item.created_at)}
                  </span>
                </div>

                {item.title && (
                  <p className="text-xs font-semibold text-foreground line-clamp-1">
                    {item.title}
                  </p>
                )}

                <p
                  className={cn(
                    "line-clamp-3 italic leading-relaxed",
                    item.title
                      ? "text-[11px] text-muted-foreground"
                      : "text-xs text-foreground font-medium"
                  )}
                >
                  "{item.input_text}"
                </p>
              </div>

              <div className="pt-2 border-t border-border/30 flex flex-col gap-2">
                <audio
                  className="w-full h-9 rounded-lg focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                  controls
                  src={item.audio_url}
                >
                  Votre navigateur ne supporte pas l'élément audio.
                </audio>

                <div className="flex flex-wrap items-center justify-between gap-1 pt-1">
                  <span
                    className="text-[10px] text-muted-foreground font-medium truncate max-w-[120px]"
                    title={formatAudioModelName(item.model)}
                  >
                    {formatAudioModelName(item.model)}
                  </span>

                  <div className="-mr-2 flex items-center">
                    <button
                      aria-label={
                        item.pinned
                          ? "Désépingler de l'historique"
                          : "Épingler en haut"
                      }
                      aria-pressed={Boolean(item.pinned)}
                      className={cn(
                        "flex size-11 items-center justify-center rounded-lg border transition cursor-pointer",
                        item.pinned
                          ? "text-warning border-warning/30 bg-warning/10 hover:bg-warning/20"
                          : "text-muted-foreground border-transparent hover:text-foreground hover:bg-muted/50"
                      )}
                      onClick={() =>
                        onTogglePin(String(item.id), Boolean(item.pinned))
                      }
                      type="button"
                    >
                      {item.pinned ? (
                        <PinOffIcon className="size-3.5" />
                      ) : (
                        <PinIcon className="size-3.5" />
                      )}
                    </button>

                    <button
                      aria-label="Renommer l'audio"
                      className="flex size-11 items-center justify-center text-muted-foreground hover:text-foreground rounded-lg border border-transparent hover:bg-muted/50 transition cursor-pointer"
                      onClick={() =>
                        onEdit({
                          id: String(item.id),
                          title: item.title || item.input_text,
                        })
                      }
                      type="button"
                    >
                      <PencilIcon className="size-3.5" />
                    </button>

                    <a
                      aria-label="Télécharger l'audio"
                      className="flex size-11 items-center justify-center text-muted-foreground hover:text-foreground rounded-lg border border-transparent hover:bg-muted/50 transition"
                      download={`mai-speech-${item.id}.mp3`}
                      href={item.audio_url}
                      rel="noreferrer"
                      target="_blank"
                    >
                      <DownloadIcon className="size-3.5" />
                    </a>

                    <button
                      aria-label="Supprimer l'audio"
                      className="flex size-11 items-center justify-center text-muted-foreground hover:text-destructive rounded-lg border border-transparent hover:bg-destructive/10 transition cursor-pointer"
                      onClick={() => onDelete(String(item.id))}
                      type="button"
                    >
                      <Trash2Icon className="size-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </AsyncState>
    </div>
  );
}
