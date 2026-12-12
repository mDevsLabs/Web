"use client";

import { MicIcon } from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import type { ImageToolOutputPayload } from "@/lib/types";
import {
  copyImageToClipboard,
  downloadImage,
  formatImageSrc,
} from "@/lib/utils";
import { CopyIcon, DownloadIcon, EyeIcon } from "./icons";

export function AgentImageToolResult({
  output,
  toolCallId,
}: {
  output: ImageToolOutputPayload;
  toolCallId: string;
}) {
  // Sortie de l'outil Agent generate_image: même carte que l'image du Chat
  // (aperçu, copie, téléchargement), l'identifiant de part étant identique.
  return <ImageToolResult output={output} toolCallId={toolCallId} />;
}

export function AgentAudioToolResult({
  output,
}: {
  output: {
    audio_url?: string;
    error?: string;
    model?: string;
    text?: string;
    voice?: string;
  };
}) {
  // Sortie de l'outil Agent generate_audio: même carte lecteur que la
  // synthèse vocale du Chat (voix, transcription, lecture directe).
  return (
    <div className="flex w-[min(100%,480px)] flex-col gap-3 rounded-2xl border border-border/60 bg-card/90 p-4 shadow-sm backdrop-blur-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground ring-1 ring-border/60">
            <MicIcon className="size-4" />
          </span>
          <span className="font-semibold text-[13px] text-foreground">
            Synthèse vocale Agent
          </span>
        </div>
        {typeof output.voice === "string" ? (
          <span className="rounded-full border border-border/30 bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            Voix: {output.voice.replace("flux-", "").replace("-en", "")}
          </span>
        ) : null}
      </div>

      <audio
        className="h-10 w-full rounded-lg focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
        controls
        src={output.audio_url}
      >
        Votre navigateur ne supporte pas l'élément audio.
      </audio>

      {output.text ? (
        <div className="rounded-xl border border-border/20 bg-muted/30 p-2.5 text-[12px] italic leading-relaxed text-muted-foreground/90">
          «{output.text}»
        </div>
      ) : null}
    </div>
  );
}

export function ImageToolResult({
  output,
  toolCallId,
}: {
  output: ImageToolOutputPayload;
  toolCallId: string;
}) {
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const imageSrc = formatImageSrc(output.image_url);

  return (
    <div
      className="group relative w-[min(100%,480px)] overflow-hidden rounded-2xl border border-border/60 bg-card shadow-sm"
      key={toolCallId}
    >
      <div
        className="relative cursor-pointer overflow-hidden bg-black/5"
        onClick={() => setIsPreviewOpen(true)}
      >
        <img
          alt={output.prompt || "Image générée"}
          className="h-auto w-full object-contain transition duration-300 group-hover:scale-[1.01]"
          src={imageSrc}
        />
        <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition-opacity group-hover:opacity-100">
          <span className="flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md">
            <EyeIcon size={14} /> Agrandir
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-border/40 bg-muted/20 px-3.5 py-2 text-xs">
        <div className="min-w-0 flex-1 truncate pr-2 text-muted-foreground">
          {output.prompt || "Image générée par mAI"}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted/60 hover:text-foreground"
            onClick={async () => {
              const ok = await copyImageToClipboard(imageSrc);
              if (ok) {
                toast.success("Image copiée!");
              } else {
                toast.error("Échec de la copie.");
              }
            }}
            title="Copier l'image"
            type="button"
          >
            <CopyIcon size={14} />
          </button>
          <button
            className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted/60 hover:text-foreground"
            onClick={() =>
              downloadImage(imageSrc, `mai-image-${Date.now()}.png`)
            }
            title="Télécharger l'image"
            type="button"
          >
            <DownloadIcon size={14} />
          </button>
        </div>
      </div>

      {isPreviewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
          onClick={() => setIsPreviewOpen(false)}
        >
          <div
            className="relative flex max-h-[90vh] max-w-[90vw] flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              alt={output.prompt || "Image agrandie"}
              className="max-h-[85vh] max-w-[85vw] rounded-2xl border border-white/10 object-contain shadow-2xl"
              src={imageSrc}
            />
            <div className="flex items-center gap-3">
              <button
                className="inline-flex items-center gap-2 rounded-xl bg-white/20 px-4 py-2 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/30"
                onClick={() =>
                  downloadImage(imageSrc, `mai-image-${Date.now()}.png`)
                }
                type="button"
              >
                <DownloadIcon size={16} />
                <span>Télécharger</span>
              </button>
              <button
                className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/20"
                onClick={() => setIsPreviewOpen(false)}
                type="button"
              >
                <span>Fermer</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
