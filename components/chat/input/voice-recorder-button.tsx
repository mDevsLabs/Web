"use client";

import { Loader2Icon, MicIcon, MicOffIcon } from "@mdevs/icons";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { useSpeechRecognition } from "@/hooks/use-speech";
import { AUTO_DICTATION_LANGUAGE } from "@/lib/i18n/languages";
import { cn } from "@/lib/utils";

export interface VoiceRecorderButtonProps {
  input: string;
  setInput: (value: string | ((prev: string) => string)) => void;
  /**
   * Champ de saisie à replacer à la fin du texte dicté.
   *
   * Le textarea est contrôlé : sans ce report après le rendu, la transcription
   * arrivait dans la `value` mais le caret restait à sa position précédente,
   * au milieu de la phrase dictée — la frappe suivante s'insérait au mauvais
   * endroit.
   */
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
}

export function VoiceRecorderButton({
  input,
  setInput,
  textareaRef,
}: VoiceRecorderButtonProps) {
  const speechBaseRef = useRef<string>("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const startingRef = useRef(false);
  const mountedRef = useRef(true);
  const mediaChunksRef = useRef<Blob[]>([]);
  const [isRecordingServer, setIsRecordingServer] = useState(false);
  const [isTranscribingServer, setIsTranscribingServer] = useState(false);
  // BUG-57a : capacité détectée en effet afin que SSR et premier rendu client
  // soient identiques (évite le mismatch d'hydratation sur opacity-40).
  const [canUseMediaRecorder, setCanUseMediaRecorder] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    setCanUseMediaRecorder(
      typeof window !== "undefined" &&
        "MediaRecorder" in window &&
        Boolean(navigator.mediaDevices?.getUserMedia)
    );
    return () => {
      // BUG-19 : coupe immédiatement le micro et le recorder au démontage.
      mountedRef.current = false;
      startingRef.current = false;
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (recorder) {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        try {
          if (recorder.state !== "inactive") {
            recorder.stop();
          }
        } catch {
          // Déjà arrêté
        }
      }
      const activeStream = mediaStreamRef.current;
      mediaStreamRef.current = null;
      if (activeStream) {
        for (const track of activeStream.getTracks()) {
          track.stop();
        }
      }
    };
  }, []);

  // Langue de dictée choisie dans les paramètres. Elle n'est lue qu'au montage
  // puis à chaque démarrage de la dictée : changer le réglage ne doit pas
  // couper une dictée en cours, seulement la prochaine.
  const { data: prefs } = useSWR<{ defaultDictationLanguage?: string }>(
    "/api/user/preferences",
    { dedupingInterval: 60_000, revalidateOnFocus: false }
  );
  const dictationLanguage =
    prefs?.defaultDictationLanguage ?? AUTO_DICTATION_LANGUAGE;

  const handleSpeechTranscript = useCallback(
    (text: string, isFinal: boolean) => {
      // Un seul espace de jonction : le texte déjà tapé peut finir par un
      // espace et le moteur de dictée peut en fournir un — deux espaces
      // laissaient un « trou » sous le curseur.
      const base = speechBaseRef.current.trimEnd();
      const apport = text.trimStart();
      if (!apport) {
        return;
      }
      const next = base ? `${base} ${apport}` : apport;
      if (isFinal) {
        speechBaseRef.current = next;
      }
      setInput(next);

      const zone = textareaRef?.current;
      if (zone) {
        // Après le rendu du champ contrôlé, pas pendant.
        requestAnimationFrame(() => {
          try {
            zone.setSelectionRange(next.length, next.length);
          } catch {}
        });
      }
    },
    [setInput, textareaRef]
  );

  const {
    isListening,
    isSupported: isSpeechSupported,
    toggle: toggleListening,
  } = useSpeechRecognition(handleSpeechTranscript, {
    language: dictationLanguage,
  });

  // Repli serveur (ex. Firefox où Web Speech est absent) : enregistre via
  // MediaRecorder puis envoie à POST /api/audio/transcriptions.
  const toggleServerRecording = useCallback(async () => {
    if (isRecordingServer || mediaRecorderRef.current) {
      mediaRecorderRef.current?.stop();
      setIsRecordingServer(false);
      return;
    }

    // BUG-19 : garde synchrone pendant l'attente de getUserMedia (évite le double flux).
    if (startingRef.current) {
      return;
    }

    if (!canUseMediaRecorder) {
      toast.error("Enregistrement audio non pris en charge par ce navigateur.");
      return;
    }

    startingRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/ogg")
          ? "audio/ogg"
          : "";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      speechBaseRef.current = input;
      mediaChunksRef.current = [];
      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          mediaChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        mediaRecorderRef.current = null;
        mediaStreamRef.current = null;
        for (const track of stream.getTracks()) {
          track.stop();
        }
        if (!mountedRef.current) {
          mediaChunksRef.current = [];
          return;
        }
        const blob = new Blob(mediaChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        mediaChunksRef.current = [];
        if (blob.size === 0) {
          return;
        }
        setIsTranscribingServer(true);
        try {
          const ext = blob.type.includes("ogg") ? "ogg" : "webm";
          const file = new File([blob], `dictee.${ext}`, { type: blob.type });
          const formData = new FormData();
          formData.append("file", file);
          if (dictationLanguage !== AUTO_DICTATION_LANGUAGE) {
            formData.append("language", dictationLanguage.slice(0, 2));
          }

          const res = await fetch("/api/audio/transcriptions", {
            body: formData,
            credentials: "same-origin",
            method: "POST",
          });
          const json = (await res.json().catch(() => ({}))) as {
            message?: string;
            texte?: string;
          };
          if (!mountedRef.current) {
            return;
          }
          if (!res.ok) {
            // Repli automatique sur la reconnaissance vocale du navigateur si disponible.
            if (isSpeechSupported) {
              toast.info("Bascule automatique sur la dictée du navigateur.");
              toggleListening();
              return;
            }
            toast.error(
              json.message ||
                "La transcription audio est momentanément indisponible."
            );
            return;
          }
          if (json.texte?.trim()) {
            handleSpeechTranscript(json.texte.trim(), true);
          } else {
            toast.info("Aucune parole détectée.");
          }
        } catch {
          if (!mountedRef.current) {
            return;
          }
          if (isSpeechSupported) {
            toast.info("Bascule automatique sur la dictée du navigateur.");
            toggleListening();
            return;
          }
          toast.error("Impossible de transcrire l'enregistrement audio.");
        } finally {
          if (mountedRef.current) {
            setIsTranscribingServer(false);
          }
        }
      };

      recorder.start();
      setIsRecordingServer(true);
    } catch {
      for (const track of mediaStreamRef.current?.getTracks() ?? []) {
        track.stop();
      }
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      if (mountedRef.current) {
        toast.error("Accès au microphone refusé ou indisponible.");
      }
    } finally {
      startingRef.current = false;
    }
  }, [
    canUseMediaRecorder,
    dictationLanguage,
    handleSpeechTranscript,
    input,
    isRecordingServer,
    isSpeechSupported,
    toggleListening,
  ]);

  const handleMicClick = useCallback(() => {
    if (isTranscribingServer) {
      return;
    }
    if (isListening) {
      toggleListening();
      return;
    }
    // Priorité au modèle serveur (`fish-audio/transcribe-2-pro:free`), avec
    // repli automatique vers la reconnaissance vocale du navigateur si indisponible.
    if (canUseMediaRecorder) {
      void toggleServerRecording();
      return;
    }
    if (!isSpeechSupported) {
      toast.error("Enregistrement audio non pris en charge par ce navigateur.");
      return;
    }
    speechBaseRef.current = input;
    toggleListening();
  }, [
    canUseMediaRecorder,
    isListening,
    isSpeechSupported,
    isTranscribingServer,
    input,
    toggleListening,
    toggleServerRecording,
  ]);

  const active = isListening || isRecordingServer;

  return (
    <Button
      className={cn(
        "h-11 w-11 rounded-full border p-1.5 sm:h-8 sm:w-8",
        active
          ? "animate-pulse border-destructive/30 bg-destructive/10 text-destructive"
          : "border-border/40 text-foreground hover:bg-muted",
        !(isSpeechSupported || canUseMediaRecorder) && "opacity-40"
      )}
      data-testid="voice-recorder"
      disabled={isTranscribingServer}
      onClick={handleMicClick}
      title={
        isTranscribingServer
          ? "Transcription en cours..."
          : active
            ? "Arrêter la dictée"
            : isSpeechSupported
              ? dictationLanguage === AUTO_DICTATION_LANGUAGE
                ? "Dictée vocale (langue du navigateur)"
                : "Dictée vocale"
              : "Dictée vocale (transcription audio)"
      }
      type="button"
      variant="ghost"
    >
      {isTranscribingServer ? (
        <Loader2Icon className="size-4 animate-spin" />
      ) : active ? (
        <MicOffIcon className="size-4" />
      ) : (
        <MicIcon className="size-4" />
      )}
    </Button>
  );
}
