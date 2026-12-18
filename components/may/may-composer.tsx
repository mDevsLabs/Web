"use client";

import {
  ArrowUpIcon,
  MicIcon,
  MicOffIcon,
  PaperclipIcon,
  SquareIcon,
  WifiOffIcon,
  XIcon,
} from "@mdevs/icons";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type MayAttachment = {
  mediaType: string;
  name: string;
  url: string;
};

/**
 * Compositeur minimaliste de May.
 *
 * Règles produit strictes :
 * - Texte multiligne auto-extensible, pièces jointes images/fichiers, dictée vocale, envoi/arrêt.
 * - AUCUN sélecteur de modèle, AUCUN sélecteur d'outils, AUCUN bouton nouvelle conversation.
 * - Gestion hors-ligne propre et désactivation explicite en état quota épuisé / gelé.
 */
export function MayComposer({
  computerBusy = false,
  disabled = false,
  disabledReason,
  isStreaming = false,
  onSend,
  onStop,
}: {
  computerBusy?: boolean;
  disabled?: boolean;
  disabledReason?: string | null;
  isStreaming?: boolean;
  onSend: (payload: {
    attachments: MayAttachment[];
    text: string;
  }) => Promise<boolean>;
  onStop: () => void;
}) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<MayAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOffline(!navigator.onLine);
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // Ajustement automatique fluide de la hauteur du champ de saisie (max ~176 px)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (!text) {
      el.style.height = "";
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 176)}px`;
  }, [text]);

  const handleUploadFiles = useCallback(async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const uploaded: MayAttachment[] = [];
      for (const file of Array.from(files).slice(0, 6)) {
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch("/api/files/upload", {
          body: formData,
          method: "POST",
        });
        if (!res.ok) {
          toast.error(`Impossible d'envoyer « ${file.name} ».`);
          continue;
        }
        const data = (await res.json()) as {
          contentType?: string;
          pathname?: string;
          url?: string;
        };
        if (data.url) {
          uploaded.push({
            mediaType:
              data.contentType || file.type || "application/octet-stream",
            name: data.pathname || file.name,
            url: data.url,
          });
        }
      }
      if (uploaded.length > 0) {
        setAttachments((prev) => [...prev, ...uploaded]);
      }
    } catch {
      toast.error("Échec lors de l'ajout de la pièce jointe.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }, []);

  const toggleDictation = useCallback(() => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    const SpeechRec =
      typeof window === "undefined"
        ? undefined
        : ((
            window as unknown as {
              SpeechRecognition?: new () => {
                continuous: boolean;
                interimResults: boolean;
                lang: string;
                onend: () => void;
                onerror: () => void;
                onresult: (e: {
                  results: ArrayLike<ArrayLike<{ transcript: string }>>;
                }) => void;
                start: () => void;
                stop: () => void;
              };
              webkitSpeechRecognition?: new () => {
                continuous: boolean;
                interimResults: boolean;
                lang: string;
                onend: () => void;
                onerror: () => void;
                onresult: (e: {
                  results: ArrayLike<ArrayLike<{ transcript: string }>>;
                }) => void;
                start: () => void;
                stop: () => void;
              };
            }
          ).SpeechRecognition ??
          (window as unknown as { webkitSpeechRecognition?: never })
            .webkitSpeechRecognition);

    if (!SpeechRec) {
      toast.info(
        "La dictée vocale n'est pas prise en charge par ce navigateur."
      );
      return;
    }

    const rec = new SpeechRec();
    rec.lang = "fr-FR";
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((r) => r[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (transcript) {
        setText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => {
      setIsListening(false);
    };
    rec.onend = () => {
      setIsListening(false);
    };
    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  }, [isListening]);

  const handleSubmit = async () => {
    if (disabled || isStreaming || uploading) return;
    const clean = text.trim();
    if (!clean && attachments.length === 0) return;
    if (isOffline) {
      toast.error(
        "Vous êtes hors ligne. Votre message reste saisi afin de ne rien perdre."
      );
      return;
    }
    const currentAttachments = [...attachments];
    const ok = await onSend({ attachments: currentAttachments, text: clean });
    if (ok) {
      setText("");
      setAttachments([]);
    }
  };

  const canSend =
    !disabled && !uploading && (Boolean(text.trim()) || attachments.length > 0);

  return (
    <div className="sticky bottom-0 z-20 mx-auto w-full max-w-3xl bg-background/95 px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-2 backdrop-blur-md md:px-4">
      <AnimatePresence initial={false}>
        {isOffline ? (
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="mb-2 flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs text-warning"
            exit={{ opacity: 0, y: 6 }}
            initial={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.2 }}
          >
            <WifiOffIcon className="size-3.5 shrink-0" />
            <span>
              Connexion interrompue. Vos messages ne seront pas perdus.
            </span>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {disabled && disabledReason ? (
        <div className="surface-muted text-center text-xs text-muted-foreground">
          {disabledReason}
        </div>
      ) : (
        <div
          className={cn(
            "rounded-2xl border border-border/65 bg-card/85 p-2 shadow-[var(--shadow-composer)] backdrop-blur-md transition-all duration-200 focus-within:border-foreground/35 focus-within:shadow-[var(--shadow-composer-focus)] focus-within:ring-2 focus-within:ring-ring/15",
            isListening && "border-destructive/45 ring-2 ring-destructive/15"
          )}
        >
          <AnimatePresence initial={false}>
            {attachments.length > 0 || uploading ? (
              <motion.div
                animate={{ opacity: 1, height: "auto" }}
                className="mb-2 flex flex-wrap items-center gap-1.5 px-1"
                exit={{ opacity: 0, height: 0 }}
                initial={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18 }}
              >
                {attachments.map((att) => (
                  <motion.span
                    animate={{ opacity: 1, scale: 1 }}
                    className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/40 px-2.5 py-0.5 text-xs text-foreground"
                    exit={{ opacity: 0, scale: 0.85 }}
                    initial={{ opacity: 0, scale: 0.85 }}
                    key={att.url}
                    layout
                    transition={{ damping: 24, stiffness: 420, type: "spring" }}
                  >
                    <span className="max-w-[160px] truncate">{att.name}</span>
                    <button
                      aria-label={`Retirer ${att.name}`}
                      className="cursor-pointer text-muted-foreground transition-colors hover:text-destructive"
                      onClick={() =>
                        setAttachments((prev) =>
                          prev.filter((item) => item.url !== att.url)
                        )
                      }
                      type="button"
                    >
                      <XIcon className="size-3" />
                    </button>
                  </motion.span>
                ))}
                {uploading ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border/50 bg-muted/30 px-2.5 py-0.5 text-[11px] text-muted-foreground">
                    <span className="size-1.5 animate-pulse rounded-full bg-info" />
                    Envoi du fichier…
                  </span>
                ) : null}
              </motion.div>
            ) : null}
          </AnimatePresence>

          <textarea
            aria-label="Écrire un message à May"
            className="max-h-44 min-h-[44px] w-full resize-none bg-transparent px-2 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-0"
            disabled={disabled}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder="Écrire à May…"
            ref={textareaRef}
            rows={1}
            value={text}
          />

          <div className="mt-1 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-1">
              <input
                className="hidden"
                multiple
                onChange={(e) => void handleUploadFiles(e.target.files)}
                ref={fileInputRef}
                type="file"
              />
              <Button
                aria-label="Joindre une image ou un fichier"
                className="h-8 w-8 text-muted-foreground transition-transform hover:text-foreground active:scale-90"
                disabled={disabled || uploading}
                onClick={() => fileInputRef.current?.click()}
                size="icon-sm"
                title="Joindre un fichier"
                type="button"
                variant="ghost"
              >
                <PaperclipIcon className="size-4" />
              </Button>
              <Button
                aria-label={
                  isListening ? "Arrêter la dictée vocale" : "Dictée vocale"
                }
                className={cn(
                  "relative h-8 w-8 transition-transform active:scale-90",
                  isListening
                    ? "bg-destructive/10 text-destructive"
                    : "text-muted-foreground hover:text-foreground"
                )}
                disabled={disabled}
                onClick={toggleDictation}
                size="icon-sm"
                title="Dictée vocale"
                type="button"
                variant="ghost"
              >
                {isListening ? (
                  <>
                    <span
                      aria-hidden
                      className="absolute inset-0 animate-ping rounded-md bg-destructive/20"
                    />
                    <MicOffIcon className="relative size-4" />
                  </>
                ) : (
                  <MicIcon className="size-4" />
                )}
              </Button>
              <AnimatePresence>
                {isListening ? (
                  <motion.span
                    animate={{ opacity: 1, x: 0 }}
                    className="ml-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-destructive"
                    exit={{ opacity: 0, x: -4 }}
                    initial={{ opacity: 0, x: -4 }}
                  >
                    <span className="size-1.5 animate-pulse rounded-full bg-destructive" />
                    Écoute en cours…
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </div>

            <AnimatePresence initial={false} mode="wait">
              {isStreaming || computerBusy ? (
                <motion.div
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.88 }}
                  initial={{ opacity: 0, scale: 0.88 }}
                  key="stop"
                  transition={{ damping: 24, stiffness: 420, type: "spring" }}
                >
                  <Button
                    aria-label="Arrêter la tâche ou la réponse de May"
                    className="transition-transform active:scale-95"
                    onClick={onStop}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <SquareIcon className="mr-1.5 size-3.5" />
                    Arrêter
                  </Button>
                </motion.div>
              ) : (
                <motion.div
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.88 }}
                  initial={{ opacity: 0, scale: 0.88 }}
                  key="send"
                  transition={{ damping: 24, stiffness: 420, type: "spring" }}
                >
                  <Button
                    aria-label="Envoyer le message à May"
                    className={cn(
                      "rounded-xl transition-all duration-150 active:scale-90",
                      canSend && "shadow-xs"
                    )}
                    disabled={!canSend}
                    onClick={() => void handleSubmit()}
                    size="icon-sm"
                    type="button"
                  >
                    <ArrowUpIcon className="size-4" />
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
    </div>
  );
}
