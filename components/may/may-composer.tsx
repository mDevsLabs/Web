"use client";

import {
  CornerUpLeftIcon,
  MicIcon,
  MicOffIcon,
  PaperclipIcon,
  PlusIcon,
  SearchIcon,
  WifiOffIcon,
  XIcon,
} from "@mdevs/icons";
import { AnimatePresence, motion } from "framer-motion";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { AiSendIcon, AiStopIcon } from "@/components/common/ai-action-icons";
import { DeepResearchDialogHost } from "@/components/research/deep-research-dialog-host";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MayVoiceButton } from "@/components/voice/may-voice-button";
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
export type MayReplyTarget = {
  excerpt: string;
  messageId: string;
  role: "user" | "assistant" | "system";
};

export function MayComposer({
  assistantName = "May",
  computerBusy = false,
  disabled = false,
  disabledReason,
  externalTextareaRef,
  isStreaming = false,
  onCancelReply,
  onSend,
  onStop,
  onVoiceCallEnded,
  replyTarget = null,
}: {
  assistantName?: string;
  computerBusy?: boolean;
  disabled?: boolean;
  disabledReason?: string | null;
  externalTextareaRef?: React.MutableRefObject<HTMLTextAreaElement | null>;
  isStreaming?: boolean;
  onCancelReply?: () => void;
  onSend: (payload: {
    attachments: MayAttachment[];
    replyTo?: MayReplyTarget | null;
    text: string;
  }) => Promise<boolean>;
  onStop: () => void;
  onVoiceCallEnded?: () => Promise<void> | void;
  replyTarget?: MayReplyTarget | null;
}) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<MayAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [deepResearchOpen, setDeepResearchOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const uploadInFlightRef = useRef(0);
  const mountedRef = useRef(true);
  const attachmentsCountRef = useRef(0);

  useEffect(() => {
    attachmentsCountRef.current = attachments.length;
  }, [attachments.length]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      // BUG-19 & BUG-60a : arrêter la reconnaissance vocale au démontage.
      mountedRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {
        // Déjà arrêté
      }
      recognitionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (externalTextareaRef) {
      externalTextareaRef.current = textareaRef.current;
    }
  });

  useEffect(() => {
    if (replyTarget) {
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [replyTarget]);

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
  // avant peinture pour éviter tout saut visuel du curseur lors de la frappe.
  useLayoutEffect(() => {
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
    // BUG-60a : limite cumulée de 6 pièces jointes + garde de démontage + compteur de lots.
    const remainingSlots = Math.max(0, 6 - attachmentsCountRef.current);
    if (remainingSlots === 0) {
      toast.info("Vous pouvez joindre au maximum 6 fichiers par message.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const batch = Array.from(files).slice(0, remainingSlots);
    uploadInFlightRef.current += 1;
    setUploading(true);
    try {
      const uploaded: MayAttachment[] = [];
      for (const file of batch) {
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch("/api/files/upload", {
          body: formData,
          method: "POST",
        });
        if (!mountedRef.current) return;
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
      if (mountedRef.current && uploaded.length > 0) {
        setAttachments((prev) => [...prev, ...uploaded].slice(0, 6));
      }
    } catch {
      if (mountedRef.current) {
        toast.error("Échec lors de l'ajout de la pièce jointe.");
      }
    } finally {
      uploadInFlightRef.current = Math.max(0, uploadInFlightRef.current - 1);
      if (mountedRef.current && uploadInFlightRef.current === 0) {
        setUploading(false);
      }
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
    try {
      rec.start();
      setIsListening(true);
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      toast.error("Impossible de démarrer la dictée vocale.");
    }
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
    const currentReply = replyTarget;
    // Vidage optimiste immédiat : le message part tout de suite dans le fil
    // et ne reste plus bloqué dans la barre pendant tout le streaming.
    setText("");
    setAttachments([]);
    onCancelReply?.();
    const ok = await onSend({
      attachments: currentAttachments,
      replyTo: currentReply,
      text: clean,
    });
    if (!ok) {
      setText((prev) => (prev.trim() ? prev : clean));
      setAttachments((prev) => (prev.length > 0 ? prev : currentAttachments));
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
        <div className="flex items-end gap-2">
          <input
            className="hidden"
            multiple
            onChange={(e) => void handleUploadFiles(e.target.files)}
            ref={fileInputRef}
            type="file"
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                aria-label="Joindre un fichier ou lancer une recherche approfondie"
                className="size-10 shrink-0 rounded-full border border-border/65 bg-card/90 text-foreground shadow-[var(--shadow-composer)] backdrop-blur-md transition-transform hover:bg-muted/60 active:scale-95"
                disabled={disabled || uploading}
                size="icon"
                title="Ajouter"
                type="button"
                variant="ghost"
              >
                <PlusIcon className="size-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top">
              <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
                <PaperclipIcon className="mr-2 size-4" />
                Joindre un fichier
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDeepResearchOpen(true)}>
                <SearchIcon className="mr-2 size-4" />
                Recherche approfondie
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DeepResearchDialogHost
            initialQuery={text.trim()}
            mode="may"
            onOpenChange={setDeepResearchOpen}
            open={deepResearchOpen}
          />

          <div
            className={cn(
              "min-w-0 flex-1 rounded-[24px] border border-border/65 bg-card/90 px-3.5 py-1 shadow-[var(--shadow-composer)] backdrop-blur-md transition-all duration-200 focus-within:border-foreground/30 focus-within:shadow-[var(--shadow-composer-focus)]",
              isListening && "border-destructive/45 ring-2 ring-destructive/15"
            )}
          >
            <AnimatePresence initial={false}>
              {replyTarget ? (
                <motion.div
                  animate={{ opacity: 1, height: "auto" }}
                  className="mb-1 pt-1"
                  exit={{ opacity: 0, height: 0 }}
                  initial={{ opacity: 0, height: 0 }}
                  key="reply-banner"
                  transition={{ duration: 0.16 }}
                >
                  <div className="flex items-center gap-2 rounded-xl border border-info/30 bg-info/10 px-2.5 py-1.5 text-xs">
                    <CornerUpLeftIcon className="size-3.5 shrink-0 text-info" />
                    <div className="min-w-0 flex-1">
                      <span className="font-semibold text-foreground">
                        {replyTarget.role === "user"
                          ? "En réponse à vous"
                          : `En réponse à ${assistantName}`}
                      </span>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {replyTarget.excerpt}
                      </p>
                    </div>
                    <button
                      aria-label="Annuler la réponse"
                      className="shrink-0 cursor-pointer rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      onClick={onCancelReply}
                      type="button"
                    >
                      <XIcon className="size-3.5" />
                    </button>
                  </div>
                </motion.div>
              ) : null}
              {attachments.length > 0 || uploading ? (
                <motion.div
                  animate={{ opacity: 1, height: "auto" }}
                  className="mb-1 flex flex-wrap items-center gap-1.5 pt-1"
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
                      transition={{
                        damping: 24,
                        stiffness: 420,
                        type: "spring",
                      }}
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

            <div className="flex items-end gap-2">
              <textarea
                aria-label={`Écrire un message à ${assistantName}`}
                className="max-h-40 min-h-[36px] w-full resize-none bg-transparent py-1.5 font-sans text-[15px] md:text-[15px] font-normal leading-[1.625] tracking-normal [font-variant-ligatures:none] text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-0"
                disabled={disabled}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    void handleSubmit();
                  }
                }}
                placeholder={`Discuter avec ${assistantName}`}
                ref={textareaRef}
                rows={1}
                value={text}
              />

              <div className="mb-0.5 flex shrink-0 items-center gap-1">
                <AnimatePresence>
                  {isListening ? (
                    <motion.span
                      animate={{ opacity: 1, x: 0 }}
                      className="hidden items-center gap-1 text-[11px] font-medium text-destructive sm:inline-flex"
                      exit={{ opacity: 0, x: -4 }}
                      initial={{ opacity: 0, x: -4 }}
                    >
                      <span className="size-1.5 animate-pulse rounded-full bg-destructive" />
                      Écoute…
                    </motion.span>
                  ) : null}
                </AnimatePresence>

                <AnimatePresence initial={false} mode="wait">
                  {isStreaming || computerBusy ? (
                    <motion.div
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.88 }}
                      initial={{ opacity: 0, scale: 0.88 }}
                      key="stop"
                      transition={{
                        damping: 24,
                        stiffness: 420,
                        type: "spring",
                      }}
                    >
                      <Button
                        aria-label={`Arrêter la tâche ou la réponse de ${assistantName}`}
                        className="size-8 rounded-full bg-foreground text-background transition-transform hover:opacity-85 active:scale-90"
                        onClick={onStop}
                        size="icon-sm"
                        title="Arrêter"
                        type="button"
                      >
                        <AiStopIcon className="size-3.5" />
                      </Button>
                    </motion.div>
                  ) : canSend ? (
                    <motion.div
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.88 }}
                      initial={{ opacity: 0, scale: 0.88 }}
                      key="send"
                      transition={{
                        damping: 24,
                        stiffness: 420,
                        type: "spring",
                      }}
                    >
                      <Button
                        aria-label={`Envoyer le message à ${assistantName}`}
                        className="size-8 rounded-full bg-[var(--bubble-outgoing)] text-[var(--bubble-outgoing-foreground)] shadow-xs transition-transform hover:opacity-90 active:scale-90"
                        disabled={!canSend}
                        onClick={() => void handleSubmit()}
                        size="icon-sm"
                        type="button"
                      >
                        <AiSendIcon className="size-4" />
                      </Button>
                    </motion.div>
                  ) : (
                    <motion.div
                      animate={{ opacity: 1, scale: 1 }}
                      className="flex items-center gap-0.5"
                      exit={{ opacity: 0, scale: 0.88 }}
                      initial={{ opacity: 0, scale: 0.88 }}
                      key="voice"
                      transition={{
                        damping: 24,
                        stiffness: 420,
                        type: "spring",
                      }}
                    >
                      <Button
                        aria-label={
                          isListening
                            ? "Arrêter la dictée vocale"
                            : "Dictée vocale"
                        }
                        className={cn(
                          "relative size-8 rounded-full transition-transform active:scale-90",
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
                              className="absolute inset-0 animate-ping rounded-full bg-destructive/20"
                            />
                            <MicOffIcon className="relative size-4" />
                          </>
                        ) : (
                          <MicIcon className="size-4" />
                        )}
                      </Button>
                      <MayVoiceButton
                        assistantName={assistantName}
                        disabled={disabled}
                        onCallEnded={onVoiceCallEnded}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
