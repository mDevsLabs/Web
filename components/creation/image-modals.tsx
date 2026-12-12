"use client";

import {
  CheckIcon,
  DownloadIcon,
  ImageIcon,
  Loader2Icon,
  PencilIcon,
  Wand2Icon,
  XIcon,
} from "@mdevs/icons";
import { useState } from "react";
import { toDisplayImageSrc } from "@/lib/images/display-src";
import { downloadImage, formatImageSrc } from "@/lib/utils";

export function ImagePreviewModal({
  previewImage,
  onClose,
  onEditAsSource,
}: {
  previewImage: string | null;
  onClose: () => void;
  onEditAsSource: (imgUrl: string) => void;
}) {
  // Une URL de fournisseur expirée ne se recharge pas : on remplace l'image
  // cassée — et son texte alternatif géant — par un message explicite.
  // L'échec est mémorisé PAR source : ouvrir une autre image repart proprement,
  // sans effet de réinitialisation ni dépendance supplémentaire.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === previewImage;

  if (!previewImage) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="relative max-h-[90vh] max-w-[90vw] flex flex-col items-center"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className="absolute -top-10 right-0 p-2 text-white/80 hover:text-white rounded-full transition"
          onClick={onClose}
          type="button"
        >
          <XIcon className="size-6" />
        </button>

        {failed ? (
          <div className="flex w-[min(90vw,420px)] flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-8 text-center">
            <ImageIcon className="size-8 text-white/60" />
            <p className="text-sm font-semibold text-white">Image expirée</p>
            <p className="text-xs leading-relaxed text-white/60">
              Le lien du fournisseur a expiré et l&apos;image n&apos;a pas été
              conservée. Régénérez-la depuis le Studio de Création.
            </p>
          </div>
        ) : (
          <img
            alt="Prévisualisation plein écran"
            className="max-h-[85vh] max-w-[85vw] object-contain rounded-2xl shadow-2xl border border-white/10"
            onError={() => setFailedSrc(previewImage)}
            src={toDisplayImageSrc(previewImage)}
          />
        )}

        {!failed && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
            <button
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white px-4 py-2 text-xs font-semibold backdrop-blur-md transition"
              onClick={() =>
                downloadImage(
                  formatImageSrc(previewImage),
                  `mai-image-${Date.now()}.png`
                )
              }
              type="button"
            >
              <DownloadIcon className="size-4" /> Télécharger l'original
            </button>
            <button
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-primary/90 text-white px-4 py-2 text-xs font-semibold transition"
              onClick={() => {
                onEditAsSource(formatImageSrc(previewImage));
                onClose();
              }}
              type="button"
            >
              <Wand2Icon className="size-4" /> Éditer dans Images
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function ImageRenameModal({
  editingImage,
  editTitleInput,
  isSavingRename,
  onClose,
  onTitleChange,
  onSave,
}: {
  editingImage: { id: string; title: string } | null;
  editTitleInput: string;
  isSavingRename: boolean;
  onClose: () => void;
  onTitleChange: (val: string) => void;
  onSave: () => void;
}) {
  if (!editingImage) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-border/80 bg-card p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <PencilIcon className="size-4" />
            </div>
            <h3 className="text-sm font-bold text-foreground">
              Renommer l'image
            </h3>
          </div>
          <button
            className="p-1 text-muted-foreground hover:text-foreground rounded-lg"
            onClick={onClose}
            type="button"
          >
            <XIcon className="size-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label
            className="text-xs font-medium text-muted-foreground"
            htmlFor="image-rename-input"
          >
            Titre personnalisé
          </label>
          <input
            autoFocus
            className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            id="image-rename-input"
            onChange={(e) => onTitleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                onSave();
              } else if (e.key === "Escape") {
                onClose();
              }
            }}
            placeholder="Ex: Concept futuriste cyber..."
            value={editTitleInput}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            className="rounded-xl px-3.5 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/40 transition"
            onClick={onClose}
            type="button"
          >
            Annuler
          </button>
          <button
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:opacity-90 disabled:opacity-50"
            disabled={isSavingRename}
            onClick={onSave}
            type="button"
          >
            {isSavingRename ? (
              <Loader2Icon className="size-3.5 animate-spin" />
            ) : (
              <CheckIcon className="size-3.5" />
            )}
            <span>Enregistrer</span>
          </button>
        </div>
      </div>
    </div>
  );
}
