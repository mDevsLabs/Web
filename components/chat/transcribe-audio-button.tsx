"use client";

import { FileTextIcon, Loader2Icon } from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";

/**
 * Bouton réutilisable « Transcrire » pour une pièce audio (chat ou bibliothèque)
 * qui appelle `POST /api/audio/transcriptions` et transmet le texte obtenu au
 * compositeur ou à une Page.
 */
export function TranscribeAudioButton({
  audioUrl,
  filename = "audio.webm",
  mimeType = "audio/webm",
  onTranscribed,
}: {
  audioUrl: string;
  filename?: string;
  mimeType?: string;
  onTranscribed: (texte: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  const handleTranscribe = async () => {
    setBusy(true);
    try {
      const audioRes = await fetch(audioUrl, { credentials: "same-origin" });
      if (!audioRes.ok) {
        toast.error("Impossible de lire le fichier audio.");
        return;
      }
      const blob = await audioRes.blob();
      const file = new File([blob], filename, {
        type: blob.type || mimeType,
      });
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/audio/transcriptions", {
        body: formData,
        credentials: "same-origin",
        method: "POST",
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        texte?: string;
      };
      if (!res.ok) {
        toast.error(json.message || "Transcription indisponible.");
        return;
      }
      if (!json.texte?.trim()) {
        toast.info("Aucune parole détectée dans cet enregistrement.");
        return;
      }
      onTranscribed(json.texte.trim());
      toast.success("Audio transcrit.");
    } catch {
      toast.error("Erreur lors de la transcription audio.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
      disabled={busy}
      onClick={handleTranscribe}
      type="button"
    >
      {busy ? (
        <Loader2Icon className="size-3.5 animate-spin" />
      ) : (
        <FileTextIcon className="size-3.5" />
      )}
      {busy ? "Transcription..." : "Transcrire"}
    </button>
  );
}
