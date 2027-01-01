"use client";

import { CheckIcon, Loader2Icon, PencilIcon, XIcon } from "@mdevs/icons";

export interface SpeechModel {
  created?: number;
  description: string;
  id: string;
  name: string;
  provider?: string;
  supportedFormats?: string[];
  supportsSpeed?: boolean;
  voices?: string[];
}

export interface SpeechVoice {
  category?: string;
  description?: string;
  gender?: string;
  id: string;
  name: string;
}

export interface GeneratedAudio {
  audio_url: string;
  character_count?: number;
  created_at: string;
  id: string | number;
  input_text: string;
  model: string;
  pinned?: boolean;
  status?: string;
  title?: string | null;
  tokens_count?: number;
  user_id?: string;
  voice?: string;
}

export const TEXT_SUGGESTIONS = [
  "Bienvenue sur mAI Web ! Votre assistant d'intelligence artificielle nouvelle génération pour transformer vos idées en réalité.",
  "La créativité n'a pas de limites lorsque la technologie s'associe à l'imagination humaine pour repousser les frontières du possible.",
  "Voici le flash d'information du jour : les modèles d'intelligence artificielle connaissent une accélération majeure dans le domaine de la synthèse vocale.",
  "Prenez une profonde inspiration, détendez vos épaules et appréciez ce moment de calme avant de reprendre votre journée.",
  "Alerte système : toutes les fonctionnalités audio et visuelles sont maintenant opérationnelles avec une fidélité maximale.",
];

export const fetcher = (url: string) =>
  fetch(url).then((res) => {
    if (!res.ok) {
      throw new Error("Erreur de chargement");
    }
    return res.json();
  });

export function formatDate(dateStr?: string) {
  if (!dateStr) {
    return "Récemment";
  }
  try {
    const d = new Date(dateStr);
    return new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      month: "short",
      year: "numeric",
    }).format(d);
  } catch {
    return dateStr;
  }
}

export interface AudioWorkspaceProps {
  modeSwitcher?: React.ReactNode;
}

interface AudioRenameModalProps {
  baseId: string;
  editingAudio: { id: string | number; title: string } | null;
  editTitleInput: string;
  isSavingRename: boolean;
  onChangeTitle: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
}

export function AudioRenameModal({
  baseId,
  editingAudio,
  editTitleInput,
  isSavingRename,
  onChangeTitle,
  onClose,
  onSave,
}: AudioRenameModalProps) {
  if (!editingAudio) return null;
  const setEditingAudio = (
    val: { id: string | number; title: string } | null
  ) => {
    if (!val) onClose();
  };
  const setEditTitleInput = onChangeTitle;
  const handleSaveRename = onSave;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={() => setEditingAudio(null)}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-border/80 bg-card p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-info/10 text-info">
              <PencilIcon className="size-4" />
            </div>
            <h3 className="text-sm font-bold text-foreground">
              Renommer l'enregistrement
            </h3>
          </div>
          <button
            className="p-1 text-muted-foreground hover:text-foreground rounded-lg"
            onClick={() => setEditingAudio(null)}
            type="button"
          >
            <XIcon className="size-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label
            className="text-xs font-medium text-muted-foreground"
            htmlFor={`${baseId}-audio-rename`}
          >
            Titre ou étiquette personnalisée
          </label>
          <input
            autoFocus
            className="w-full rounded-xl border border-border bg-background px-3.5 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-info focus:outline-none focus:ring-2 focus:ring-info/20"
            id={`${baseId}-audio-rename`}
            onChange={(e) => setEditTitleInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                handleSaveRename();
              } else if (e.key === "Escape") {
                setEditingAudio(null);
              }
            }}
            placeholder="Ex: Narration Chapitre 1..."
            value={editTitleInput}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            className="rounded-xl px-3.5 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/40 transition"
            onClick={() => setEditingAudio(null)}
            type="button"
          >
            Annuler
          </button>
          <button
            className="inline-flex items-center gap-1.5 rounded-xl bg-info px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-info disabled:opacity-50"
            disabled={isSavingRename}
            onClick={handleSaveRename}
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
