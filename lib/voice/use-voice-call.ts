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
  synthesizeVoiceViaApi,
  transcribeVoiceViaApi,
  VOICE_SERVER_DIFFICULTIES_MESSAGE,
} from "@/lib/voice/tts-client";
import { encodeFloat32PcmToWavBlob } from "@/lib/voice/wav-encode";

export type VoiceTurnEntry = {
  id: string;
  role: "user" | "assistant";
  /** Indique que la bulle IA est encore en cours de génération en streaming. */
  streaming?: boolean;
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
  audioUrl: string;
  text: string;
  turnId: number;
};

/**
 * Orchestrateur d'appel vocal temps réel mAI Voice :
 * - Synthèse vocale via `/api/audio/generations` (chaîne de fallback
 *   OpenRouter 3 modèles) ; si les 3 échouent, affiche exactement :
 *   « Nos serveurs rencontrent des difficultés. »
 * - Transcription via `/api/audio/transcriptions`
 *   (`fish-audio/transcribe-2-pro:free`) sur fin de segment VAD, avec repli
 *   automatique sur la Web Speech API du navigateur.
 * - Aura multi-bandes pilotée à 60 FPS par les analyseurs audio réels.
 */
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
  const [liveUserText, setLiveUserText] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sttSupported, setSttSupported] = useState(true);
  const [transcript, setTranscript] = useState<VoiceTurnEntry[]>([]);
  const [activeVoiceLabel, setActiveVoiceLabel] = useState<string>(
    "Audio HD · Transcription intelligente"
  );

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
  const synthAbortRef = useRef<AbortController | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const outAnalyserRef = useRef<AnalyserNode | null>(null);
  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const audioQueueRef = useRef<AudioQueueItem[]>([]);
  const isPlayingRef = useRef(false);
  const streamDoneRef = useRef(true);
  const serverSttFailedRef = useRef(false);
  const vadActiveRef = useRef(false);
  const vadRef = useRef<{
    destroy: () => void;
    pause: () => void;
    start: () => void;
  } | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const recognitionErrorsRef = useRef(0);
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
  const sendTurnRef = useRef<
    (text: string, options?: { allowWhilePaused?: boolean }) => void
  >(() => undefined);

  const touchActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  const stopAudioPlayback = useCallback(() => {
    audioQueueRef.current = [];
    isPlayingRef.current = false;
    if (synthAbortRef.current) {
      synthAbortRef.current.abort();
      synthAbortRef.current = null;
    }
    if (audioElementRef.current) {
      try {
        audioElementRef.current.onended = null;
        audioElementRef.current.onerror = null;
        audioElementRef.current.pause();
        audioElementRef.current.src = "";
      } catch {
        // Ignore
      }
      audioElementRef.current = null;
    }
  }, []);

  /** Interruption immédiate (barge-in ou clic sur l'aura). */
  const interrupt = useCallback(
    (nextState: VoiceCallState = "listening") => {
      turnIdRef.current += 1;
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      streamDoneRef.current = true;
      stopAudioPlayback();
      setTranscript((prev) =>
        prev.map((entry) =>
          entry.streaming ? { ...entry, streaming: false } : entry
        )
      );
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
    touchActivity();

    try {
      const audio = new Audio(next.audioUrl);
      audio.playbackRate = Math.min(1.5, Math.max(0.6, prefsRef.current.speed));
      audioElementRef.current = audio;

      // Connecte le flux audio à l'analyseur de sortie pour animer l'aura.
      const ctx = audioCtxRef.current;
      if (ctx && outAnalyserRef.current) {
        try {
          if (ctx.state === "suspended") {
            await ctx.resume();
          }
          const source = ctx.createMediaElementSource(audio);
          source.connect(outAnalyserRef.current);
          outAnalyserRef.current.connect(ctx.destination);
        } catch {
          // Si le flux data: ne peut être routé, l'aura anime avec l'enveloppe harmonique.
        }
      }

      await new Promise<void>((resolve) => {
        audio.onended = () => resolve();
        audio.onerror = () => resolve();
        void audio.play().catch(() => resolve());
      });
    } catch {
      // Ignore une erreur de lecture isolée.
    } finally {
      if (audioElementRef.current) {
        audioElementRef.current = null;
      }
      isPlayingRef.current = false;
      void drainAudioQueue();
    }
  }, [touchActivity]);

  const enqueueSentence = useCallback(
    async (sentence: string, turnId: number, signal: AbortSignal) => {
      const clean = stripForSpeech(sentence);
      if (!clean || turnId !== turnIdRef.current || closedRef.current) {
        return;
      }
      if (aiMutedRef.current) {
        return;
      }

      const synth = await synthesizeVoiceViaApi({
        signal,
        speed: prefsRef.current.speed,
        text: clean,
      });

      if (turnId !== turnIdRef.current || signal.aborted || closedRef.current) {
        return;
      }

      if (!synth.ok) {
        // Si les 3 modèles OpenRouter échouent, on affiche le message exact.
        setErrorMessage(synth.message || VOICE_SERVER_DIFFICULTIES_MESSAGE);
        return;
      }

      audioQueueRef.current.push({
        audioUrl: synth.audioUrl,
        text: clean,
        turnId,
      });
      void drainAudioQueue();
    },
    [drainAudioQueue]
  );

  const sendTurn = useCallback(
    (rawText: string, options?: { allowWhilePaused?: boolean }) => {
      const text = rawText.trim();
      if (!text || closedRef.current) {
        return;
      }
      if (pausedRef.current) {
        if (!options?.allowWhilePaused) {
          return;
        }
        setPaused(false);
        pausedRef.current = false;
      }

      interrupt("thinking");
      const activeTurnId = turnIdRef.current;
      streamDoneRef.current = false;
      setLiveUserText("");
      setErrorMessage(null);
      touchActivity();

      const now = Date.now();
      const userId = `voice-u-${now}-${activeTurnId}`;
      const assistantId = `voice-a-${now}-${activeTurnId}`;

      setTranscript((prev) => [
        ...prev,
        { id: userId, role: "user", text, timestamp: now },
        {
          id: assistantId,
          role: "assistant",
          streaming: true,
          text: "",
          timestamp: now + 1,
        },
      ]);

      const controller = new AbortController();
      abortRef.current = controller;
      synthAbortRef.current = controller;
      const chunker = new StreamingSentenceChunker();
      let fullReply = "";
      let synthChain = Promise.resolve();

      const queueChunk = (sentence: string) => {
        synthChain = synthChain.then(() =>
          enqueueSentence(sentence, activeTurnId, controller.signal)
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

              const displayReply = stripForSpeech(fullReply) || fullReply;
              setTranscript((prev) =>
                prev.map((entry) =>
                  entry.id === assistantId
                    ? { ...entry, streaming: true, text: displayReply }
                    : entry
                )
              );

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
          const cleanedFinal = stripForSpeech(effectiveReply) || effectiveReply;

          setTranscript((prev) =>
            prev
              .map((entry) =>
                entry.id === assistantId
                  ? { ...entry, streaming: false, text: cleanedFinal }
                  : entry
              )
              .filter(
                (entry) => entry.id !== assistantId || entry.text.length > 0
              )
          );

          const tail = chunker.flush();
          for (const sentence of tail) {
            queueChunk(sentence);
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
          setTranscript((prev) =>
            prev.filter(
              (entry) => entry.id !== assistantId || entry.text.length > 0
            )
          );
          const msg =
            err instanceof Error && err.message
              ? err.message
              : VOICE_SERVER_DIFFICULTIES_MESSAGE;
          setErrorMessage(msg);
          setCallState(pausedRef.current ? "paused" : "listening");
        }
      })();
    },
    [enqueueSentence, interrupt, streamReply, touchActivity]
  );
  sendTurnRef.current = sendTurn;

  const sendTextMessage = useCallback(
    (rawText: string) => {
      sendTurn(rawText, { allowWhilePaused: true });
    },
    [sendTurn]
  );

  // Boucle rAF mettant à jour les niveaux multi-bandes de l'aura à 60 FPS.
  useEffect(() => {
    if (!open) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const bins = new Uint8Array(64);
    let smoothLevel = 0;
    let smoothLow = 0;
    let smoothMid = 0;
    let smoothHigh = 0;

    const tick = () => {
      const now = performance.now();
      const state = callStateRef.current;
      let targetLevel = 0;
      let targetLow = 0;
      let targetMid = 0;
      let targetHigh = 0;

      const analyser =
        state === "speaking"
          ? outAnalyserRef.current
          : micMutedRef.current || pausedRef.current
            ? null
            : micAnalyserRef.current;

      if (analyser) {
        analyser.getByteFrequencyData(bins);
        const lowEnd = 10;
        const midEnd = 30;
        let lowSum = 0;
        let midSum = 0;
        let highSum = 0;
        for (let i = 0; i < bins.length; i += 1) {
          const val = bins[i] ?? 0;
          if (i < lowEnd) lowSum += val;
          else if (i < midEnd) midSum += val;
          else highSum += val;
        }
        targetLow = Math.min(1, lowSum / (lowEnd * 150));
        targetMid = Math.min(1, midSum / ((midEnd - lowEnd) * 130));
        targetHigh = Math.min(1, highSum / ((bins.length - midEnd) * 110));
        targetLevel = Math.min(
          1,
          targetLow * 0.45 + targetMid * 0.4 + targetHigh * 0.15
        );
      }

      if (state === "speaking" && targetLevel < 0.05) {
        targetLow = 0.45 + Math.sin(now * 0.009) * 0.22;
        targetMid = 0.4 + Math.sin(now * 0.015 + 1.1) * 0.24;
        targetHigh = 0.32 + Math.cos(now * 0.022 + 0.6) * 0.2;
        targetLevel = (targetLow + targetMid + targetHigh) / 3;
      } else if (state === "thinking") {
        targetLow = 0.22 + Math.sin(now * 0.0048) * 0.08;
        targetMid = 0.28 + Math.sin(now * 0.0068 + 1.4) * 0.1;
        targetHigh = 0.2 + Math.cos(now * 0.009 + 2.2) * 0.08;
        targetLevel = (targetLow + targetMid + targetHigh) / 3;
      } else if (state === "connecting") {
        targetLevel = 0.15 + Math.sin(now * 0.005) * 0.07;
        targetLow = targetLevel;
        targetMid = targetLevel * 0.8;
        targetHigh = targetLevel * 0.6;
      }

      smoothLevel = smoothLevel * 0.74 + targetLevel * 0.26;
      smoothLow = smoothLow * 0.72 + targetLow * 0.28;
      smoothMid = smoothMid * 0.74 + targetMid * 0.26;
      smoothHigh = smoothHigh * 0.7 + targetHigh * 0.3;

      if (orbRef.current) {
        orbRef.current.style.setProperty(
          "--voice-level",
          smoothLevel.toFixed(3)
        );
        orbRef.current.style.setProperty("--voice-low", smoothLow.toFixed(3));
        orbRef.current.style.setProperty("--voice-mid", smoothMid.toFixed(3));
        orbRef.current.style.setProperty("--voice-high", smoothHigh.toFixed(3));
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

  // Initialisation audio / VAD (STT serveur prioritaire + repli navigateur).
  useEffect(() => {
    if (!open) {
      return;
    }
    closedRef.current = false;
    endSentRef.current = false;
    serverSttFailedRef.current = false;
    vadActiveRef.current = false;
    recognitionErrorsRef.current = 0;
    setErrorMessage(null);
    setCallState("connecting");
    setPaused(false);
    setMicMuted(false);
    setAiMuted(prefsRef.current.startAiMuted);
    setShowSubtitles(prefsRef.current.showSubtitles);
    setLiveUserText("");
    setTranscript([]);
    setActiveVoiceLabel("Audio HD · Transcription HD");
    touchActivity();

    let localStream: MediaStream | null = null;
    let recognition: SpeechRecognitionInstance | null = null;

    const scheduleRecognitionRestart = (delayMs: number) => {
      if (restartTimerRef.current !== null) {
        window.clearTimeout(restartTimerRef.current);
      }
      restartTimerRef.current = window.setTimeout(() => {
        restartTimerRef.current = null;
        if (
          closedRef.current ||
          pausedRef.current ||
          micMutedRef.current ||
          !recognitionRef.current
        ) {
          return;
        }
        try {
          recognitionRef.current.start();
        } catch {
          // Déjà actif.
        }
      }, delayMs);
    };

    const startBrowserRecognition = () => {
      if (recognitionRef.current || closedRef.current) {
        return;
      }
      const speechWindow = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionInstance;
        webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
      };
      const SpeechRec =
        speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
      if (!SpeechRec) {
        setSttSupported(false);
        return;
      }

      setSttSupported(true);
      setActiveVoiceLabel("Audio HD · Transcription navigateur");
      recognition = new SpeechRec();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = "fr-FR";

      recognition.onresult = (event) => {
        if (closedRef.current || micMutedRef.current || pausedRef.current) {
          return;
        }
        recognitionErrorsRef.current = 0;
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
          if (callStateRef.current === "speaking" && display.length >= 8) {
            interrupt("listening");
          }
          setLiveUserText(display);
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
          }, prefsRef.current.silenceTimeoutMs);
        }
      };

      recognition.onerror = (event) => {
        const code = event?.error ?? "";
        if (code === "not-allowed" || code === "service-not-allowed") {
          setErrorMessage(
            "Autorisez l'accès au microphone pour utiliser la dictée vocale."
          );
          return;
        }
        recognitionErrorsRef.current += 1;
      };

      recognition.onend = () => {
        if (closedRef.current || pausedRef.current || micMutedRef.current) {
          return;
        }
        const delay = Math.min(
          2000,
          120 * 2 ** Math.min(recognitionErrorsRef.current, 4)
        );
        scheduleRecognitionRestart(delay);
      };

      try {
        recognition.start();
        recognitionRef.current = recognition;
      } catch {
        scheduleRecognitionRestart(300);
      }
    };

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
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const micSource = ctx.createMediaStreamSource(localStream);
          const micAnalyser = ctx.createAnalyser();
          micAnalyser.fftSize = 128;
          micAnalyser.smoothingTimeConstant = 0.65;
          micSource.connect(micAnalyser);
          micAnalyserRef.current = micAnalyser;

          const outAnalyser = ctx.createAnalyser();
          outAnalyser.fftSize = 128;
          outAnalyser.smoothingTimeConstant = 0.65;
          outAnalyserRef.current = outAnalyser;
        }

        // VAD local : envoie chaque segment de parole à `/api/audio/transcriptions`
        // (`fish-audio/transcribe-2-pro:free`), avec repli automatique navigateur.
        try {
          const { MicVAD } = await import("@ricky0123/vad-web");
          const thresholds = resolveVadThresholds(
            prefsRef.current.bargeInSensitivity
          );
          const vad = await MicVAD.new({
            baseAssetPath: "/voice/vad/",
            getStream: async () => localStream as MediaStream,
            onSpeechEnd: async (audio: Float32Array) => {
              if (
                closedRef.current ||
                micMutedRef.current ||
                pausedRef.current ||
                serverSttFailedRef.current
              ) {
                return;
              }
              // Ignore les bruits très courts (< 0.3 s à 16 kHz).
              if (!audio || audio.length < 4800) {
                return;
              }
              touchActivity();
              setLiveUserText("Transcription en cours…");
              const wavBlob = encodeFloat32PcmToWavBlob(audio, 16_000);
              const result = await transcribeVoiceViaApi({
                blob: wavBlob,
                filename: "segment.wav",
                language: "fr",
              });
              if (closedRef.current) {
                return;
              }
              if (result.ok) {
                sendTurnRef.current(result.text);
                return;
              }
              // Repli transparent vers la reconnaissance vocale du navigateur.
              serverSttFailedRef.current = true;
              setLiveUserText("");
              startBrowserRecognition();
            },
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
          vadActiveRef.current = true;
        } catch {
          // Si le VAD échoue, bascule immédiate sur la reconnaissance vocale navigateur.
          startBrowserRecognition();
        }

        if (!vadActiveRef.current) {
          startBrowserRecognition();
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
      if (restartTimerRef.current !== null) {
        window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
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
      micAnalyserRef.current = null;
      outAnalyserRef.current = null;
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
        setLiveUserText("");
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
      stopAudioPlayback();
      const savedTurns = transcriptRef.current.filter(
        (entry) => entry.text.trim().length > 0
      );
      if (
        prefsRef.current.saveTranscript &&
        savedTurns.length > 0 &&
        onCallEnd
      ) {
        await onCallEnd(savedTurns);
      }
    }
  }, [onCallEnd, stopAudioPlayback]);

  return {
    activeVoiceLabel,
    aiMuted,
    callState,
    errorMessage,
    hangUp,
    interrupt,
    liveUserText,
    micMuted,
    orbRef,
    paused,
    sendTextMessage,
    setShowSubtitles,
    showSubtitles,
    sttSupported,
    toggleAiMute,
    toggleMicMute,
    togglePause,
    transcript,
  };
}
