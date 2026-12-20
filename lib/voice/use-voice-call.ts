"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { VoiceCallState } from "@/components/voice/voice-orb";
import {
  resolveVadThresholds,
  type VoicePreferences,
} from "@/lib/voice/preferences";
import {
  StreamingSentenceChunker,
  stripForSpeech,
} from "@/lib/voice/text-chunker";
import {
  speakWithBrowserSynthesis,
  type TtsStatusSnapshot,
  VoiceTtsClient,
} from "@/lib/voice/tts-client";

export type VoiceTurnEntry = {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
};

type SpeechRecognitionInstance = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<{
          0: { transcript: string };
          isFinal: boolean;
          length: number;
        }>;
      }) => void)
    | null;
  start: () => void;
  stop: () => void;
};

export type VoiceStreamParams = {
  onDelta: (delta: string) => void;
  signal: AbortSignal;
  text: string;
};

export type UseVoiceCallOptions = {
  onCallEnd?: (transcript: VoiceTurnEntry[]) => Promise<void> | void;
  open: boolean;
  preferences: VoicePreferences;
  streamReply: (params: VoiceStreamParams) => Promise<string>;
};

type AudioQueueItem = {
  pcm?: Float32Array;
  sampleRate?: number;
  text: string;
  turnId: number;
  useBrowserSpeech?: boolean;
};

export function useVoiceCall({
  open,
  preferences,
  streamReply,
  onCallEnd,
}: UseVoiceCallOptions) {
  const [callState, setCallState] = useState<VoiceCallState>("connecting");
  const [micMuted, setMicMuted] = useState(false);
  const [aiMuted, setAiMuted] = useState(preferences.startAiMuted);
  const [paused, setPaused] = useState(false);
  const [showSubtitles, setShowSubtitles] = useState(preferences.showSubtitles);
  const [userSubtitle, setUserSubtitle] = useState("");
  const [aiSubtitle, setAiSubtitle] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [ttsStatus, setTtsStatus] = useState<TtsStatusSnapshot>({
    device: null,
    status: "idle",
  });
  const [sttSupported, setSttSupported] = useState(true);
  const [transcript, setTranscript] = useState<VoiceTurnEntry[]>([]);

  const orbRef = useRef<HTMLButtonElement | null>(null);
  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;
  const callStateRef = useRef<VoiceCallState>("connecting");
  callStateRef.current = callState;
  const micMutedRef = useRef(micMuted);
  micMutedRef.current = micMuted;
  const aiMutedRef = useRef(aiMuted);
  aiMutedRef.current = aiMuted;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const transcriptRef = useRef<VoiceTurnEntry[]>([]);
  transcriptRef.current = transcript;

  const turnIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const ttsClientRef = useRef<VoiceTtsClient | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const outAnalyserRef = useRef<AnalyserNode | null>(null);
  const currentSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const cancelBrowserSpeechRef = useRef<(() => void) | null>(null);
  const audioQueueRef = useRef<AudioQueueItem[]>([]);
  const isPlayingRef = useRef(false);
  const streamDoneRef = useRef(true);
  const vadRef = useRef<{
    destroy: () => void;
    pause: () => void;
    start: () => void;
  } | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const inactivityTimerRef = useRef<ReturnType<typeof setInterval> | null>(
    null
  );
  const pendingUtteranceRef = useRef<string>("");
  const silenceSendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const closedRef = useRef(true);
  const endSentRef = useRef(false);
  const sendTurnRef = useRef<(text: string) => void>(() => undefined);

  const touchActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  const stopAudioPlayback = useCallback(() => {
    audioQueueRef.current = [];
    isPlayingRef.current = false;
    if (currentSourceRef.current) {
      try {
        currentSourceRef.current.onended = null;
        currentSourceRef.current.stop();
      } catch {
        // Source déjà arrêtée.
      }
      currentSourceRef.current = null;
    }
    if (cancelBrowserSpeechRef.current) {
      cancelBrowserSpeechRef.current();
      cancelBrowserSpeechRef.current = null;
    }
  }, []);

  /** Interruption immédiate (barge-in ou appui sur l'orbe). */
  const interrupt = useCallback(
    (nextState: VoiceCallState = "listening") => {
      turnIdRef.current += 1;
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      streamDoneRef.current = true;
      ttsClientRef.current?.cancel(turnIdRef.current);
      stopAudioPlayback();
      if (!pausedRef.current && !closedRef.current) {
        setCallState(nextState);
      }
      touchActivity();
    },
    [stopAudioPlayback, touchActivity]
  );

  const drainAudioQueue = useCallback(async () => {
    if (isPlayingRef.current || closedRef.current || pausedRef.current) {
      return;
    }
    const next = audioQueueRef.current.shift();
    if (!next) {
      if (streamDoneRef.current && callStateRef.current === "speaking") {
        setCallState(pausedRef.current ? "paused" : "listening");
      }
      return;
    }
    if (next.turnId !== turnIdRef.current || aiMutedRef.current) {
      void drainAudioQueue();
      return;
    }

    isPlayingRef.current = true;
    setCallState("speaking");
    setAiSubtitle(next.text);
    touchActivity();

    if (next.useBrowserSpeech || !next.pcm) {
      await new Promise<void>((resolve) => {
        cancelBrowserSpeechRef.current = speakWithBrowserSynthesis({
          onEnd: () => {
            cancelBrowserSpeechRef.current = null;
            resolve();
          },
          speed: prefsRef.current.speed,
          text: next.text,
        });
      });
      isPlayingRef.current = false;
      void drainAudioQueue();
      return;
    }

    const ctx = audioCtxRef.current;
    if (!ctx) {
      isPlayingRef.current = false;
      void drainAudioQueue();
      return;
    }
    try {
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      const sr = next.sampleRate || 24_000;
      const buffer = ctx.createBuffer(1, next.pcm.length, sr);
      buffer.copyToChannel(new Float32Array(next.pcm), 0);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      if (outAnalyserRef.current) {
        source.connect(outAnalyserRef.current);
        outAnalyserRef.current.connect(ctx.destination);
      } else {
        source.connect(ctx.destination);
      }
      currentSourceRef.current = source;
      await new Promise<void>((resolve) => {
        source.onended = () => {
          if (currentSourceRef.current === source) {
            currentSourceRef.current = null;
          }
          resolve();
        };
        source.start();
      });
    } catch {
      // Ignorer une erreur isolée de lecture audio.
    }
    isPlayingRef.current = false;
    void drainAudioQueue();
  }, [touchActivity]);

  const enqueueSentence = useCallback(
    async (sentence: string, turnId: number) => {
      const clean = stripForSpeech(sentence);
      if (!clean || turnId !== turnIdRef.current || closedRef.current) {
        return;
      }
      if (aiMutedRef.current) {
        setAiSubtitle(clean);
        return;
      }
      const client = ttsClientRef.current;
      const status = client?.getStatus().status;
      if (
        !client ||
        prefsRef.current.engine === "browser" ||
        status !== "ready"
      ) {
        audioQueueRef.current.push({
          text: clean,
          turnId,
          useBrowserSpeech: true,
        });
        void drainAudioQueue();
        return;
      }
      try {
        const result = await client.synthesize({
          speed: prefsRef.current.speed,
          text: clean,
          turnId,
          voice: prefsRef.current.voiceId,
        });
        if (result.cancelled || result.turnId !== turnIdRef.current) {
          return;
        }
        audioQueueRef.current.push({
          pcm: result.pcm,
          sampleRate: result.sampleRate,
          text: clean,
          turnId,
        });
        void drainAudioQueue();
      } catch {
        if (turnId === turnIdRef.current) {
          audioQueueRef.current.push({
            text: clean,
            turnId,
            useBrowserSpeech: true,
          });
          void drainAudioQueue();
        }
      }
    },
    [drainAudioQueue]
  );

  const sendTurn = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (!text || closedRef.current || pausedRef.current) {
        return;
      }
      interrupt("thinking");
      const activeTurnId = turnIdRef.current;
      streamDoneRef.current = false;
      setUserSubtitle(text);
      setAiSubtitle("");
      setErrorMessage(null);
      touchActivity();

      const userEntry: VoiceTurnEntry = {
        id: `voice-u-${Date.now()}-${activeTurnId}`,
        role: "user",
        text,
        timestamp: Date.now(),
      };
      setTranscript((prev) => [...prev, userEntry]);

      const controller = new AbortController();
      abortRef.current = controller;
      const chunker = new StreamingSentenceChunker();
      let fullReply = "";
      let synthChain = Promise.resolve();

      const queueChunk = (sentence: string) => {
        synthChain = synthChain.then(() =>
          enqueueSentence(sentence, activeTurnId)
        );
      };

      void (async () => {
        try {
          const finalText = await streamReply({
            onDelta: (delta) => {
              if (
                activeTurnId !== turnIdRef.current ||
                controller.signal.aborted
              ) {
                return;
              }
              fullReply += delta;
              touchActivity();
              if (aiMutedRef.current) {
                setAiSubtitle(stripForSpeech(fullReply));
              } else if (!isPlayingRef.current) {
                setAiSubtitle(stripForSpeech(fullReply));
              }
              const ready = chunker.push(delta);
              for (const sentence of ready) {
                queueChunk(sentence);
              }
            },
            signal: controller.signal,
            text,
          });

          if (activeTurnId !== turnIdRef.current || controller.signal.aborted) {
            return;
          }

          const effectiveReply = (finalText || fullReply).trim();
          const tail = chunker.flush();
          for (const sentence of tail) {
            queueChunk(sentence);
          }

          if (effectiveReply) {
            setTranscript((prev) => [
              ...prev,
              {
                id: `voice-a-${Date.now()}-${activeTurnId}`,
                role: "assistant",
                text: stripForSpeech(effectiveReply),
                timestamp: Date.now(),
              },
            ]);
          }

          await synthChain;
          if (activeTurnId !== turnIdRef.current) {
            return;
          }
          streamDoneRef.current = true;
          if (
            aiMutedRef.current ||
            (!isPlayingRef.current && audioQueueRef.current.length === 0)
          ) {
            setCallState(pausedRef.current ? "paused" : "listening");
          }
        } catch (err) {
          if (controller.signal.aborted || activeTurnId !== turnIdRef.current) {
            return;
          }
          streamDoneRef.current = true;
          const msg =
            err instanceof Error && err.message
              ? err.message
              : "Impossible d'obtenir une réponse vocale pour le moment.";
          setErrorMessage(msg);
          setCallState(pausedRef.current ? "paused" : "listening");
        }
      })();
    },
    [enqueueSentence, interrupt, streamReply, touchActivity]
  );
  sendTurnRef.current = sendTurn;

  // Boucle rAF mettant à jour --voice-level sur l'orbe sans re-rendu React.
  useEffect(() => {
    if (!open) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const data = new Uint8Array(64);
    let smoothed = 0;

    const tick = () => {
      let raw = 0;
      const analyser =
        callStateRef.current === "speaking"
          ? outAnalyserRef.current
          : micMutedRef.current || pausedRef.current
            ? null
            : micAnalyserRef.current;

      if (analyser) {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (const value of data) {
          sum += value;
        }
        raw = Math.min(1, sum / (data.length * 140));
      } else if (callStateRef.current === "thinking") {
        raw = 0.22 + Math.sin(performance.now() * 0.008) * 0.08;
      } else if (callStateRef.current === "speaking") {
        raw = 0.32 + Math.sin(performance.now() * 0.014) * 0.16;
      }

      smoothed = smoothed * 0.72 + raw * 0.28;
      if (orbRef.current) {
        orbRef.current.style.setProperty("--voice-level", smoothed.toFixed(3));
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [open]);

  // Initialisation complète à l'ouverture de l'appel & nettoyage strict à la fermeture.
  useEffect(() => {
    if (!open) {
      return;
    }
    closedRef.current = false;
    endSentRef.current = false;
    setErrorMessage(null);
    setCallState("connecting");
    setPaused(false);
    setMicMuted(false);
    setAiMuted(prefsRef.current.startAiMuted);
    setShowSubtitles(prefsRef.current.showSubtitles);
    setUserSubtitle("");
    setAiSubtitle("");
    setTranscript([]);
    touchActivity();

    // 1. Démarrage du Web Worker TTS (kokoro-js ff_siwis)
    const ttsClient = new VoiceTtsClient();
    ttsClientRef.current = ttsClient;
    const unsubTts = ttsClient.subscribe(setTtsStatus);
    ttsClient.init(prefsRef.current.engine);

    let localStream: MediaStream | null = null;
    let recognition: SpeechRecognitionInstance | null = null;

    void (async () => {
      try {
        if (
          typeof navigator === "undefined" ||
          !navigator.mediaDevices?.getUserMedia
        ) {
          throw new Error(
            "Accès au microphone non pris en charge par ce navigateur."
          );
        }
        // Capture micro unique partagée par l'analyseur audio et le VAD.
        localStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            autoGainControl: true,
            echoCancellation: prefsRef.current.echoCancellation,
            noiseSuppression: prefsRef.current.echoCancellation,
          },
          video: false,
        });
        if (closedRef.current) {
          for (const track of localStream.getTracks()) track.stop();
          return;
        }
        streamRef.current = localStream;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;

        const micSource = ctx.createMediaStreamSource(localStream);
        const micAnalyser = ctx.createAnalyser();
        micAnalyser.fftSize = 128;
        micSource.connect(micAnalyser);
        micAnalyserRef.current = micAnalyser;

        const outAnalyser = ctx.createAnalyser();
        outAnalyser.fftSize = 128;
        outAnalyserRef.current = outAnalyser;

        // 2. Détection vocale locale (@ricky0123/vad-web) avec barge-in
        try {
          const { MicVAD } = await import("@ricky0123/vad-web");
          const thresholds = resolveVadThresholds(
            prefsRef.current.bargeInSensitivity
          );
          const vad = await MicVAD.new({
            baseAssetPath: "/voice/vad/",
            getStream: async () => localStream as MediaStream,
            onSpeechRealStart: () => {
              if (
                closedRef.current ||
                micMutedRef.current ||
                pausedRef.current
              ) {
                return;
              }
              touchActivity();
              if (
                callStateRef.current === "speaking" ||
                callStateRef.current === "thinking"
              ) {
                interrupt("listening");
              }
            },
            onnxWASMBasePath: "/voice/vad/",
            pauseStream: async () => undefined,
            positiveSpeechThreshold: thresholds.idleThreshold,
            resumeStream: async () => localStream as MediaStream,
            startOnLoad: true,
          });
          if (closedRef.current) {
            vad.destroy();
            return;
          }
          vadRef.current = vad;
        } catch {
          // Si le VAD ONNX échoue (appareil limité), la Web Speech API reste active.
        }

        // 3. Web Speech API uniquement pour la transcription temps réel 0 €
        const SpeechRec =
          (
            window as unknown as {
              SpeechRecognition?: new () => SpeechRecognitionInstance;
              webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
            }
          ).SpeechRecognition ??
          (
            window as unknown as {
              webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
            }
          ).webkitSpeechRecognition;

        if (SpeechRec) {
          setSttSupported(true);
          recognition = new SpeechRec();
          recognition.continuous = true;
          recognition.interimResults = true;
          recognition.lang = "fr-FR";

          recognition.onresult = (event) => {
            if (closedRef.current || micMutedRef.current || pausedRef.current) {
              return;
            }
            touchActivity();
            let interim = "";
            let finalSegment = "";
            for (let i = event.resultIndex; i < event.results.length; i += 1) {
              const res = event.results[i];
              const chunk = res?.[0]?.transcript ?? "";
              if (res?.isFinal) {
                finalSegment += `${chunk} `;
              } else {
                interim += chunk;
              }
            }
            const display =
              `${pendingUtteranceRef.current} ${finalSegment}${interim}`.trim();
            if (display) {
              // Seuil anti-écho supplémentaire pendant que l'IA parle
              if (callStateRef.current === "speaking" && display.length >= 6) {
                interrupt("listening");
              }
              setUserSubtitle(display);
            }
            if (finalSegment.trim()) {
              pendingUtteranceRef.current =
                `${pendingUtteranceRef.current} ${finalSegment}`.trim();
              if (silenceSendTimerRef.current) {
                clearTimeout(silenceSendTimerRef.current);
              }
              silenceSendTimerRef.current = setTimeout(() => {
                const toSend = pendingUtteranceRef.current.trim();
                pendingUtteranceRef.current = "";
                if (toSend) {
                  sendTurnRef.current(toSend);
                }
              }, 750);
            }
          };

          recognition.onerror = () => {
            // Relance douce gérée par onend
          };

          recognition.onend = () => {
            if (
              !closedRef.current &&
              !pausedRef.current &&
              !micMutedRef.current
            ) {
              try {
                recognition?.start();
              } catch {
                // Déjà en cours de redémarrage.
              }
            }
          };

          try {
            recognition.start();
            recognitionRef.current = recognition;
          } catch {
            // Certains navigateurs exigent une seconde interaction.
          }
        } else {
          setSttSupported(false);
          setErrorMessage(
            "La reconnaissance vocale (Web Speech API) n'est pas disponible dans ce navigateur."
          );
        }

        if (!closedRef.current) {
          setCallState("listening");
        }
      } catch (err) {
        if (!closedRef.current) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Impossible d'accéder au microphone."
          );
          setCallState("paused");
        }
      }
    })();

    // Auto-pause après inactivité configurable
    inactivityTimerRef.current = setInterval(() => {
      const limitSec = prefsRef.current.autoPauseSeconds;
      if (
        limitSec > 0 &&
        !closedRef.current &&
        !pausedRef.current &&
        callStateRef.current === "listening" &&
        Date.now() - lastActivityRef.current > limitSec * 1000
      ) {
        setPaused(true);
        setCallState("paused");
        vadRef.current?.pause();
        try {
          recognitionRef.current?.stop();
        } catch {
          // Ignore
        }
      }
    }, 3000);

    return () => {
      closedRef.current = true;
      unsubTts();
      if (inactivityTimerRef.current) {
        clearInterval(inactivityTimerRef.current);
        inactivityTimerRef.current = null;
      }
      if (silenceSendTimerRef.current) {
        clearTimeout(silenceSendTimerRef.current);
        silenceSendTimerRef.current = null;
      }
      abortRef.current?.abort();
      abortRef.current = null;
      stopAudioPlayback();
      vadRef.current?.destroy();
      vadRef.current = null;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
        recognitionRef.current = null;
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined);
        audioCtxRef.current = null;
      }
      ttsClient.dispose();
      ttsClientRef.current = null;
    };
  }, [open, interrupt, stopAudioPlayback, touchActivity]);

  const toggleMicMute = useCallback(() => {
    setMicMuted((prev) => {
      const next = !prev;
      if (streamRef.current) {
        for (const track of streamRef.current.getAudioTracks()) {
          track.enabled = !next;
        }
      }
      if (next) {
        try {
          recognitionRef.current?.stop();
        } catch {
          // Ignore
        }
      } else if (!pausedRef.current && !closedRef.current) {
        try {
          recognitionRef.current?.start();
        } catch {
          // Ignore
        }
      }
      return next;
    });
    touchActivity();
  }, [touchActivity]);

  const toggleAiMute = useCallback(() => {
    setAiMuted((prev) => {
      const next = !prev;
      if (next) {
        stopAudioPlayback();
        ttsClientRef.current?.cancel(turnIdRef.current + 1);
      }
      return next;
    });
    touchActivity();
  }, [stopAudioPlayback, touchActivity]);

  const togglePause = useCallback(() => {
    setPaused((prev) => {
      const next = !prev;
      if (next) {
        interrupt("paused");
        vadRef.current?.pause();
        try {
          recognitionRef.current?.stop();
        } catch {
          // Ignore
        }
      } else {
        setCallState("listening");
        vadRef.current?.start();
        if (!micMutedRef.current) {
          try {
            recognitionRef.current?.start();
          } catch {
            // Ignore
          }
        }
      }
      return next;
    });
    touchActivity();
  }, [interrupt, touchActivity]);

  const hangUp = useCallback(async () => {
    if (!endSentRef.current) {
      endSentRef.current = true;
      const savedTurns = [...transcriptRef.current];
      if (
        prefsRef.current.saveTranscript &&
        savedTurns.length > 0 &&
        onCallEnd
      ) {
        await onCallEnd(savedTurns);
      }
    }
  }, [onCallEnd]);

  return {
    aiMuted,
    aiSubtitle,
    callState,
    errorMessage,
    hangUp,
    interrupt,
    micMuted,
    orbRef,
    paused,
    setShowSubtitles,
    showSubtitles,
    sttSupported,
    toggleAiMute,
    toggleMicMute,
    togglePause,
    transcript,
    ttsStatus,
    userSubtitle,
  };
}
