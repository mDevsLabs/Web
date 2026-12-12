"use client";

import {
  DownloadIcon,
  EyeIcon,
  ImageIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
  Wand2Icon,
} from "@mdevs/icons";
import { useState } from "react";
import { AsyncState } from "@/components/common/async-state";
import { toDisplayImageSrc } from "@/lib/images/display-src";
import {
  cn,
  downloadImage,
  formatImageModelName,
  formatImageSrc,
} from "@/lib/utils";
import type { GeneratedImage } from "./types";

export function ImageGalleryGrid({
  history,
  historyError,
  isLoadingHistory,
  onRefresh,
  onSwitchToCreate,
  onPreviewImage,
  onTogglePin,
  onStartRename,
  onEditAsSource,
  onDelete,
}: {
  history: GeneratedImage[];
  historyError?: unknown;
  isLoadingHistory: boolean;
  onRefresh: () => void;
  onSwitchToCreate: () => void;
  onPreviewImage: (src: string) => void;
  onTogglePin: (id: string, currentPinned: boolean) => void;
  onStartRename: (image: { id: string; title: string }) => void;
  onEditAsSource: (src: string, prompt?: string) => void;
  onDelete: (id: string) => void;
}) {
  // Une URL de fournisseur expirée ne se recharge pas : la carte affiche alors
  // un encart explicite, et non le texte alternatif géant du navigateur.
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  return (
    <div className="mx-auto max-w-7xl flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-foreground">
            Historique de vos créations
          </h2>
          <p className="text-xs text-muted-foreground">
            Retrouvez toutes les images générées avec votre compte mAI
          </p>
        </div>

        <button
          className="flex items-center gap-1.5 rounded-xl border border-border/60 bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted/40 transition"
          onClick={onRefresh}
          type="button"
        >
          <RefreshCwIcon className="size-3.5" />
          <span>Actualiser</span>
        </button>
      </div>

      <AsyncState
        emptyAction={
          <button
            className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:opacity-90"
            onClick={onSwitchToCreate}
            type="button"
          >
            <PlusIcon className="size-4" /> Créer une image
          </button>
        }
        emptyDescription="Générez des images depuis la page Images pour les retrouver sauvegardées ici."
        emptyIcon={ImageIcon}
        emptyTitle="Votre galerie est vide"
        error={historyError && history.length === 0 ? historyError : undefined}
        errorMessage="Impossible de charger l'historique de vos images. Vérifiez votre connexion et réessayez."
        errorTitle="Erreur lors du chargement de la galerie"
        isEmpty={history.length === 0}
        isLoading={isLoadingHistory && history.length === 0}
        loadingLabel="Chargement de votre galerie..."
        onRetry={onRefresh}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
          {history.map((item) => (
            <div
              className={cn(
                "surface-card group relative flex flex-col",
                item.pinned &&
                  "border-warning/50 bg-warning/5 dark:bg-warning/10"
              )}
              data-flush="true"
              data-interactive="true"
              key={item.id}
            >
              {/* Badge épinglé */}
              {item.pinned && (
                <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1 rounded-full bg-warning/90 text-white px-2 py-0.5 text-[10px] font-bold shadow-md backdrop-blur-sm">
                  <PinIcon className="size-3 fill-current" />
                  <span>Épinglé</span>
                </div>
              )}

              <div className="relative aspect-square overflow-hidden bg-black/10">
                {failedImages[item.id] ? (
                  <div className="flex size-full flex-col items-center justify-center gap-2 bg-muted/40 p-4 text-center text-muted-foreground">
                    <ImageIcon className="size-7" />
                    <p className="text-[11px] font-medium leading-snug">
                      Image expirée, régénérez-la
                    </p>
                  </div>
                ) : (
                  <button
                    aria-label={`Afficher l'aperçu de ${item.title || item.prompt}`}
                    className="group/preview relative block size-full cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-[-2px]"
                    onClick={() =>
                      onPreviewImage(formatImageSrc(item.image_url))
                    }
                    type="button"
                  >
                    <img
                      alt={item.prompt}
                      className="size-full object-cover transition duration-300 group-hover/preview:scale-105"
                      onError={() =>
                        setFailedImages((current) => ({
                          ...current,
                          [item.id]: true,
                        }))
                      }
                      src={toDisplayImageSrc(item.image_url)}
                    />
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-hover/preview:opacity-100 group-focus-visible/preview:opacity-100"
                    >
                      <EyeIcon className="size-6 text-white" />
                    </span>
                  </button>
                )}
              </div>

              <div className="p-3.5 flex flex-col gap-2 flex-1 justify-between text-xs">
                <div>
                  {item.title && (
                    <p className="text-foreground font-semibold text-xs line-clamp-1">
                      {item.title}
                    </p>
                  )}
                  <p
                    className={cn(
                      "line-clamp-2",
                      item.title
                        ? "text-[11px] text-muted-foreground mt-0.5 font-normal"
                        : "text-foreground font-medium"
                    )}
                    title={item.prompt}
                  >
                    {item.prompt}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1 pt-2 border-t border-border/40 text-[11px] text-muted-foreground">
                  <span
                    className="truncate max-w-[140px] font-medium text-foreground/80"
                    title={formatImageModelName(item.model)}
                  >
                    {formatImageModelName(item.model)}
                  </span>
                  <div className="-mr-2 flex flex-wrap items-center">
                    {/* Bouton Épingler */}
                    <button
                      aria-label={
                        item.pinned
                          ? `Désépingler ${item.title || "l'image"}`
                          : `Épingler ${item.title || "l'image"}`
                      }
                      aria-pressed={Boolean(item.pinned)}
                      className={cn(
                        "flex size-11 items-center justify-center rounded-lg transition",
                        item.pinned
                          ? "text-warning hover:text-warning hover:bg-warning/10"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
                      )}
                      onClick={() => onTogglePin(item.id, Boolean(item.pinned))}
                      type="button"
                    >
                      {item.pinned ? (
                        <PinOffIcon className="size-3.5" />
                      ) : (
                        <PinIcon className="size-3.5" />
                      )}
                    </button>

                    {/* Bouton Renommer */}
                    <button
                      aria-label={`Renommer ${item.title || "l'image"}`}
                      className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/40 transition"
                      onClick={() =>
                        onStartRename({
                          id: item.id,
                          title: item.title || item.prompt,
                        })
                      }
                      type="button"
                    >
                      <PencilIcon className="size-3.5" />
                    </button>

                    <button
                      aria-label={`Utiliser ${item.title || "l'image"} comme source`}
                      className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-primary hover:bg-muted/40 transition disabled:opacity-40 disabled:pointer-events-none"
                      disabled={Boolean(failedImages[item.id])}
                      onClick={() =>
                        onEditAsSource(
                          formatImageSrc(item.image_url),
                          item.prompt
                        )
                      }
                      type="button"
                    >
                      <Wand2Icon className="size-3.5" />
                    </button>
                    <button
                      aria-label={`Télécharger ${item.title || "l'image"}`}
                      className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/40 transition disabled:opacity-40 disabled:pointer-events-none"
                      disabled={Boolean(failedImages[item.id])}
                      onClick={() =>
                        downloadImage(
                          formatImageSrc(item.image_url),
                          `mai-image-${item.id}.png`
                        )
                      }
                      type="button"
                    >
                      <DownloadIcon className="size-3.5" />
                    </button>
                    <button
                      aria-label={`Supprimer ${item.title || "l'image"}`}
                      className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition"
                      onClick={() => onDelete(item.id)}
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
