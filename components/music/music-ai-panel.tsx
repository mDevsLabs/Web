"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import type {
  MusicAssistantResponsePayload,
  MusicPlayerCommandDTO,
  MusicPlaylistDTO,
  MusicTrackDTO,
} from "@/lib/music/types";
import { cn } from "@/lib/utils";
import { MusicAiComposer } from "./ai-panel/composer";
import { MusicAiHistoryDrawer } from "./ai-panel/history-drawer";
import { MusicAiMessageList } from "./ai-panel/message-list";
import { MusicAiPanelHeader } from "./ai-panel/panel-header";
import {
  deriveThreadTitle,
  extractActivePlaylistId,
  loadSavedThreads,
  MAX_MESSAGES_PER_THREAD,
  MAX_THREADS,
  MODEL_STORAGE_KEY,
  type MusicPanelMessage,
  type MusicPanelThread,
  QUICK_CATEGORIES,
  type QuickCategoryId,
  saveThreads,
} from "./ai-panel/storage";
import { useMusicMentions } from "./ai-panel/use-music-mentions";

/**
 * Panneau mAI intégré dans mAI Music : orchestre l'historique local, la
 * communication avec `/api/music/assistant`, les commandes du lecteur et
 * délègue l'affichage aux sous-composants de `./ai-panel/`.
 */
export function MusicAiPanel({
  initialMentionPlaylist,
  initialMentionTrack,
  initialPrompt,
  onClose,
  onConsumeInitialPrompt,
  shouldAutoSend,
}: {
  initialMentionPlaylist?: MusicPlaylistDTO | null;
  initialMentionTrack?: MusicTrackDTO | null;
  initialPrompt?: string | null;
  onClose: () => void;
  onConsumeInitialPrompt?: () => void;
  shouldAutoSend?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const {
    applyFavoriteChanges,
    cancelSleepTimer,
    clearQueue,
    currentTrack,
    cycleRepeatMode,
    enqueueTrack,
    favoriteIds,
    isPlaying,
    isShuffle,
    nextTrack,
    pausePlayback,
    playQueue,
    playTrack,
    previousTrack,
    registerFavoriteStates,
    repeatMode,
    resumePlayback,
    setAudioEffects,
    setPlaybackRate,
    setRepeatMode,
    setShuffle,
    setSleepEndOfTrack,
    setSleepTimerMinutes,
    toggleFavorite,
    togglePlay,
    toggleShuffle,
  } = useMusicPlayer();

  const { data: userPrefs } = useSWR<{ defaultChatModel?: string | null }>(
    "/api/user/preferences",
    (url: string) => fetch(url).then((r) => r.json()),
    { dedupingInterval: 60_000, revalidateOnFocus: false }
  );
  const { data: catalogData } = useSWR<{ tracks: MusicTrackDTO[] }>(
    "/api/music/tracks?limit=100",
    (url: string) => fetch(url).then((r) => r.json()),
    { dedupingInterval: 60_000, revalidateOnFocus: false }
  );
  const { data: playlistsData } = useSWR<{ playlists: MusicPlaylistDTO[] }>(
    "/api/music/playlists",
    (url: string) => fetch(url).then((r) => r.json()),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );

  const allCatalogTracks = catalogData?.tracks ?? [];
  const allVisiblePlaylists = playlistsData?.playlists ?? [];

  const [threads, setThreads] = useState<MusicPanelThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MusicPanelMessage[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [activeCategory, setActiveCategory] =
    useState<QuickCategoryId>("playlists");
  const [input, setInput] = useState("");
  const [mentionedTracks, setMentionedTracks] = useState<MusicTrackDTO[]>([]);
  const [mentionedPlaylists, setMentionedPlaylists] = useState<
    MusicPlaylistDTO[]
  >([]);
  const [sending, setSending] = useState(false);
  const [lastFailedText, setLastFailedText] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [selectedModelId, setSelectedModelId] =
    useState<string>(DEFAULT_CHAT_MODEL);
  const [hasExplicitModel, setHasExplicitModel] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const hydratedRef = useRef(false);

  const activePlaylistId = useMemo(
    () => extractActivePlaylistId(pathname),
    [pathname]
  );

  useEffect(() => {
    const saved = loadSavedThreads();
    setThreads(saved);
    if (saved.length > 0) {
      setActiveThreadId(saved[0].id);
      setMessages(saved[0].messages);
    }
    try {
      const savedModel = window.localStorage.getItem(MODEL_STORAGE_KEY)?.trim();
      if (savedModel) {
        setSelectedModelId(savedModel);
        setHasExplicitModel(true);
      }
    } catch {
      // Ignorer si localStorage est indisponible.
    }
    hydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (hasExplicitModel) return;
    const preferred = userPrefs?.defaultChatModel?.trim();
    if (preferred) {
      setSelectedModelId(preferred);
    }
  }, [hasExplicitModel, userPrefs?.defaultChatModel]);

  const handleModelChange = useCallback((modelId: string) => {
    setSelectedModelId(modelId);
    setHasExplicitModel(true);
    try {
      window.localStorage.setItem(MODEL_STORAGE_KEY, modelId);
    } catch {
      // Ignorer si localStorage est indisponible.
    }
  }, []);

  const persistCurrentThread = useCallback(
    (threadId: string | null, nextMessages: MusicPanelMessage[]) => {
      if (!hydratedRef.current || nextMessages.length === 0) return;
      const firstUser = nextMessages.find((m) => m.role === "user");
      const id = threadId ?? `thread-${Date.now()}`;
      if (!threadId) {
        setActiveThreadId(id);
      }
      const trimmed = nextMessages.slice(-MAX_MESSAGES_PER_THREAD);
      const updatedThread: MusicPanelThread = {
        id,
        messages: trimmed,
        title: deriveThreadTitle(firstUser?.content ?? "Discussion"),
        updatedAt: Date.now(),
      };
      setThreads((prev) => {
        const next = [updatedThread, ...prev.filter((t) => t.id !== id)].slice(
          0,
          MAX_THREADS
        );
        saveThreads(next);
        return next;
      });
    },
    []
  );

  const executePlayerCommands = useCallback(
    (commands: readonly MusicPlayerCommandDTO[]) => {
      for (const cmd of commands) {
        switch (cmd.action) {
          case "play_track":
            playTrack(cmd.track, cmd.queue);
            break;
          case "play_queue":
            playQueue(cmd.tracks, cmd.startIndex ?? 0);
            break;
          case "enqueue_tracks":
            for (const track of cmd.tracks) {
              enqueueTrack(track);
            }
            break;
          case "pause":
            pausePlayback();
            break;
          case "resume":
            resumePlayback();
            break;
          case "next":
            nextTrack();
            break;
          case "previous":
            previousTrack();
            break;
          case "set_repeat":
            setRepeatMode(cmd.mode);
            break;
          case "set_shuffle":
            setShuffle(cmd.enabled);
            break;
          case "set_playback_rate":
            setPlaybackRate(cmd.rate);
            break;
          case "set_sleep_timer":
            if (cmd.mode === "off") {
              cancelSleepTimer();
            } else if (cmd.mode === "end_of_track") {
              setSleepEndOfTrack();
            } else if (typeof cmd.minutes === "number") {
              setSleepTimerMinutes(cmd.minutes);
            }
            break;
          case "set_audio_effects":
            setAudioEffects(cmd.effects);
            break;
          case "clear_queue":
            clearQueue();
            break;
        }
      }
    },
    [
      cancelSleepTimer,
      clearQueue,
      enqueueTrack,
      nextTrack,
      pausePlayback,
      playQueue,
      playTrack,
      previousTrack,
      resumePlayback,
      setAudioEffects,
      setPlaybackRate,
      setRepeatMode,
      setShuffle,
      setSleepEndOfTrack,
      setSleepTimerMinutes,
    ]
  );

  const activeCategoryPrompts = useMemo(() => {
    const base =
      QUICK_CATEGORIES.find((cat) => cat.id === activeCategory)?.prompts ?? [];
    const contextual: string[] = [];
    if (activeCategory === "playlists" && activePlaylistId) {
      contextual.push("Ajoute 4 pistes cohérentes à cette playlist");
    }
    if (
      (activeCategory === "playlists" || activeCategory === "discovery") &&
      currentTrack
    ) {
      contextual.push(
        `Crée une playlist dans le même style que « ${currentTrack.title} »`
      );
    }
    return [...contextual, ...base].slice(0, 4);
  }, [activeCategory, activePlaylistId, currentTrack]);

  const lastMessage = messages.at(-1);
  useEffect(() => {
    const node = scrollRef.current;
    if (!(node && (lastMessage || sending))) {
      return;
    }
    node.scrollTop = node.scrollHeight;
  }, [lastMessage, sending]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    []
  );

  const mentionMenuSetterRef = useRef<((val: null) => void) | null>(null);

  const sendMessage = useCallback(
    async (
      rawText: string,
      options?: {
        baseMessages?: MusicPanelMessage[];
        extraPlaylistIds?: string[];
        extraTrackIds?: string[];
      }
    ) => {
      const text = rawText.trim();
      if (!text || sending) return;

      const trackIdsForRequest = [
        ...new Set([
          ...mentionedTracks.map((t) => t.id),
          ...(options?.extraTrackIds ?? []),
        ]),
      ];
      const playlistIdsForRequest = [
        ...new Set([
          ...mentionedPlaylists.map((p) => p.id),
          ...(options?.extraPlaylistIds ?? []),
        ]),
      ];

      setLastFailedText(null);
      setHistoryOpen(false);
      mentionMenuSetterRef.current?.(null);
      setInput("");
      setMentionedTracks([]);
      setMentionedPlaylists([]);

      const base = options?.baseMessages ?? messages;
      const userMessage: MusicPanelMessage = {
        content: text,
        id: `user-${Date.now()}`,
        role: "user",
      };

      const threadId = activeThreadId ?? `thread-${Date.now()}`;
      if (!activeThreadId) {
        setActiveThreadId(threadId);
      }

      const historyForApi = [...base.filter((m) => !m.error), userMessage]
        .slice(-22)
        .map((m) => ({
          content: m.content,
          role: m.role,
        }));

      const optimisticMessages = [...base, userMessage];
      setMessages(optimisticMessages);
      persistCurrentThread(threadId, optimisticMessages);
      setSending(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch("/api/music/assistant", {
          body: JSON.stringify({
            ...(activePlaylistId ? { activePlaylistId } : {}),
            ...(currentTrack ? { currentTrackId: currentTrack.id } : {}),
            ...(playlistIdsForRequest.length > 0
              ? { mentionedPlaylistIds: playlistIdsForRequest }
              : {}),
            ...(trackIdsForRequest.length > 0
              ? { mentionedTrackIds: trackIdsForRequest }
              : {}),
            messages: historyForApi,
            modelId: selectedModelId,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
          signal: controller.signal,
        });

        const payload = (await res.json().catch(() => ({}))) as Partial<
          MusicAssistantResponsePayload & { message?: string }
        >;

        if (!res.ok || !payload.ok) {
          const errorText =
            payload.message ??
            "Impossible d'obtenir une réponse de mAI pour le moment.";
          setLastFailedText(text);
          const nextWithError: MusicPanelMessage[] = [
            ...optimisticMessages,
            {
              content: errorText,
              error: true,
              id: `err-${Date.now()}`,
              role: "assistant",
            },
          ];
          setMessages(nextWithError);
          persistCurrentThread(threadId, nextWithError);
          return;
        }

        const playlists = Array.isArray(payload.playlists)
          ? payload.playlists
          : [];
        const deletedPlaylistIds = Array.isArray(payload.deletedPlaylistIds)
          ? payload.deletedPlaylistIds
          : [];
        const favoriteChanges = Array.isArray(payload.favoriteChanges)
          ? payload.favoriteChanges
          : [];
        const playerCommands = Array.isArray(payload.playerCommands)
          ? payload.playerCommands
          : [];
        const actions = Array.isArray(payload.actions) ? payload.actions : [];
        const tracks = Array.isArray(payload.tracks) ? payload.tracks : [];

        if (tracks.length > 0) {
          registerFavoriteStates(tracks);
        }
        if (favoriteChanges.length > 0) {
          applyFavoriteChanges(favoriteChanges);
          void mutate("/api/music/favorites");
          void mutate("/api/music/home");
        }

        const assistantMessage: MusicPanelMessage = {
          actions,
          content: payload.reply ?? "C'est prêt.",
          id: `ai-${Date.now()}`,
          playlists,
          ...(payload.reasoning ? { reasoning: payload.reasoning } : {}),
          role: "assistant",
          tracks,
        };
        const completedMessages = [...optimisticMessages, assistantMessage];
        setMessages(completedMessages);
        persistCurrentThread(threadId, completedMessages);

        if (playlists.length > 0 || deletedPlaylistIds.length > 0) {
          void mutate("/api/music/playlists");
          void mutate("/api/music/home");
          for (const item of playlists) {
            void mutate(
              `/api/music/playlists/${encodeURIComponent(item.playlist.id)}`
            );
          }
          if (
            activePlaylistId &&
            deletedPlaylistIds.includes(activePlaylistId)
          ) {
            toast.success("Playlist supprimée par mAI.");
            router.push("/music/library");
          } else if (deletedPlaylistIds.length > 0) {
            toast.success("Playlist supprimée par mAI.");
          } else if (playlists.some((p) => p.kind === "created")) {
            toast.success(
              `Playlist « ${playlists[0].playlist.title} » créée par mAI.`
            );
          } else if (playlists.some((p) => p.kind === "duplicated")) {
            toast.success(
              `Playlist « ${playlists[0].playlist.title} » dupliquée par mAI.`
            );
          } else {
            toast.success(
              `Playlist « ${playlists[0].playlist.title} » mise à jour par mAI.`
            );
          }
        }

        if (payload.preferencesUpdated) {
          void mutate("/api/music/home");
          void mutate("/api/music/preferences");
          if (playlists.length === 0 && deletedPlaylistIds.length === 0) {
            toast.success("Préférences mAI Music mises à jour.");
          }
        }

        if (playerCommands.length > 0) {
          executePlayerCommands(playerCommands);
        } else if (payload.autoPlayQueue && tracks.length > 0) {
          playQueue(tracks, 0);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") {
          return;
        }
        setLastFailedText(text);
        const nextWithError: MusicPanelMessage[] = [
          ...optimisticMessages,
          {
            content:
              "Connexion interrompue avec mAI. Vérifiez votre réseau puis réessayez.",
            error: true,
            id: `err-${Date.now()}`,
            role: "assistant",
          },
        ];
        setMessages(nextWithError);
        persistCurrentThread(threadId, nextWithError);
      } finally {
        setSending(false);
        abortRef.current = null;
      }
    },
    [
      activePlaylistId,
      activeThreadId,
      applyFavoriteChanges,
      currentTrack,
      executePlayerCommands,
      mentionedPlaylists,
      mentionedTracks,
      messages,
      mutate,
      persistCurrentThread,
      playQueue,
      registerFavoriteStates,
      router,
      selectedModelId,
      sending,
    ]
  );

  useEffect(() => {
    if (!initialPrompt && !initialMentionTrack && !initialMentionPlaylist) {
      return;
    }
    if (initialMentionTrack) {
      setMentionedTracks((prev) =>
        prev.some((t) => t.id === initialMentionTrack.id)
          ? prev
          : [...prev, initialMentionTrack]
      );
    }
    if (initialMentionPlaylist) {
      setMentionedPlaylists((prev) =>
        prev.some((p) => p.id === initialMentionPlaylist.id)
          ? prev
          : [...prev, initialMentionPlaylist]
      );
    }
    if (initialPrompt) {
      if (shouldAutoSend) {
        void sendMessage(initialPrompt, {
          extraPlaylistIds: initialMentionPlaylist
            ? [initialMentionPlaylist.id]
            : undefined,
          extraTrackIds: initialMentionTrack
            ? [initialMentionTrack.id]
            : undefined,
        });
      } else {
        setInput(initialPrompt);
        textareaRef.current?.focus();
      }
    } else if (initialMentionTrack) {
      setInput((prev) =>
        prev.trim()
          ? `${prev.trim()} @« ${initialMentionTrack.title} » `
          : `@« ${initialMentionTrack.title} » `
      );
      textareaRef.current?.focus();
    } else if (initialMentionPlaylist) {
      setInput((prev) =>
        prev.trim()
          ? `${prev.trim()} /« ${initialMentionPlaylist.title} » `
          : `/« ${initialMentionPlaylist.title} » `
      );
      textareaRef.current?.focus();
    }
    onConsumeInitialPrompt?.();
  }, [
    initialMentionPlaylist,
    initialMentionTrack,
    initialPrompt,
    onConsumeInitialPrompt,
    sendMessage,
    shouldAutoSend,
  ]);

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
  }, []);

  const handleNewThread = useCallback(() => {
    abortRef.current?.abort();
    setSending(false);
    setActiveThreadId(null);
    setMessages([]);
    setLastFailedText(null);
    setHistoryOpen(false);
    setInput("");
  }, []);

  const handleSelectThread = useCallback((thread: MusicPanelThread) => {
    abortRef.current?.abort();
    setSending(false);
    setActiveThreadId(thread.id);
    setMessages(thread.messages);
    setLastFailedText(null);
    setHistoryOpen(false);
  }, []);

  const handleDeleteThread = useCallback(
    (threadId: string) => {
      setThreads((prev) => {
        const next = prev.filter((t) => t.id !== threadId);
        saveThreads(next);
        return next;
      });
      if (activeThreadId === threadId) {
        setActiveThreadId(null);
        setMessages([]);
      }
    },
    [activeThreadId]
  );

  const handleCopyReply = useCallback(async (message: MusicPanelMessage) => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedMessageId(message.id);
      toast.success("Réponse copiée.");
      setTimeout(() => setCopiedMessageId(null), 1600);
    } catch {
      toast.error("Copie impossible.");
    }
  }, []);

  const handleRegenerateLast = useCallback(() => {
    if (sending) return;
    let lastUserIndex = -1;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === "user") {
        lastUserIndex = i;
        break;
      }
    }
    if (lastUserIndex < 0) return;
    const promptText = messages[lastUserIndex].content;
    const baseMessages = messages.slice(0, lastUserIndex);
    void sendMessage(promptText, { baseMessages });
  }, [messages, sendMessage, sending]);

  const handleSaveSelectionAsPlaylist = useCallback(
    async (title: string, trackIds: string[]) => {
      const res = await fetch("/api/music/playlists", {
        body: JSON.stringify({ title, trackIds }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        message?: string;
        playlist?: { id: string; title: string };
      };
      if (!res.ok || !payload.playlist) {
        toast.error(payload.message ?? "Impossible de créer la playlist.");
        return;
      }
      void mutate("/api/music/playlists");
      void mutate("/api/music/home");
      toast.success(`Playlist « ${payload.playlist.title} » enregistrée.`);
    },
    [mutate]
  );

  const {
    detectMentionTrigger,
    handleKeyDown,
    handleSelectMentionPlaylist,
    handleSelectMentionTrack,
    handleSelectSlashAction,
    mentionIndex,
    mentionMenu,
    setMentionIndex,
    setMentionMenu,
    setSlashTab,
    slashTab,
  } = useMusicMentions({
    allCatalogTracks,
    allVisiblePlaylists,
    input,
    sendMessage,
    setInput,
    setMentionedPlaylists,
    setMentionedTracks,
    textareaRef,
  });
  mentionMenuSetterRef.current = setMentionMenu;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    void sendMessage(input);
  }

  const lastAssistantId = useMemo(() => {
    const found = [...messages].reverse().find((m) => m.role === "assistant");
    return found?.id ?? null;
  }, [messages]);

  return (
    <div
      aria-label="mAI"
      className={cn(
        "flex h-full flex-col bg-sidebar text-foreground",
        currentTrack ? "lg:pb-24" : ""
      )}
    >
      <MusicAiPanelHeader
        activePlaylistId={activePlaylistId ?? null}
        currentTrack={currentTrack}
        cycleRepeatMode={cycleRepeatMode}
        historyOpen={historyOpen}
        isPlaying={isPlaying}
        isShuffle={isShuffle}
        nextTrack={nextTrack}
        onClose={onClose}
        onNewThread={handleNewThread}
        onToggleHistory={() => setHistoryOpen((v) => !v)}
        repeatMode={repeatMode}
        togglePlay={togglePlay}
        toggleShuffle={toggleShuffle}
      />

      {historyOpen ? (
        <MusicAiHistoryDrawer
          activeThreadId={activeThreadId}
          onBack={() => setHistoryOpen(false)}
          onDeleteThread={handleDeleteThread}
          onSelectThread={handleSelectThread}
          threads={threads}
        />
      ) : (
        <MusicAiMessageList
          activeCategory={activeCategory}
          activeCategoryPrompts={activeCategoryPrompts}
          copiedMessageId={copiedMessageId}
          favoriteIds={favoriteIds}
          lastAssistantId={lastAssistantId}
          lastFailedText={lastFailedText}
          messages={messages}
          onCopyReply={(message) => void handleCopyReply(message)}
          onEnqueue={enqueueTrack}
          onPlayQueue={playQueue}
          onPlayTrack={playTrack}
          onRegenerateLast={handleRegenerateLast}
          onSaveSelectionAsPlaylist={handleSaveSelectionAsPlaylist}
          onSelectCategory={setActiveCategory}
          onSendSuggestion={(text) => void sendMessage(text)}
          onToggleFavorite={toggleFavorite}
          scrollRef={scrollRef}
          sending={sending}
        />
      )}

      <MusicAiComposer
        activePlaylistId={activePlaylistId}
        allCatalogTracks={allCatalogTracks}
        allVisiblePlaylists={allVisiblePlaylists}
        currentTrackId={currentTrack?.id}
        input={input}
        mentionedPlaylists={mentionedPlaylists}
        mentionedTracks={mentionedTracks}
        mentionIndex={mentionIndex}
        mentionMenu={mentionMenu}
        onChangeInput={(nextVal, cursorPos) => {
          setInput(nextVal);
          detectMentionTrigger(nextVal, cursorPos);
        }}
        onCloseMentionMenu={() => setMentionMenu(null)}
        onKeyDown={handleKeyDown}
        onModelChange={handleModelChange}
        onPlayPreview={(track) => playTrack(track, allCatalogTracks)}
        onRemoveMentionPlaylist={(id) =>
          setMentionedPlaylists((prev) => prev.filter((p) => p.id !== id))
        }
        onRemoveMentionTrack={(id) =>
          setMentionedTracks((prev) => prev.filter((t) => t.id !== id))
        }
        onSelectMentionPlaylist={handleSelectMentionPlaylist}
        onSelectMentionTrack={handleSelectMentionTrack}
        onSelectSlashAction={handleSelectSlashAction}
        onStop={handleStop}
        onSubmit={handleSubmit}
        onTabChange={(nextTab) => {
          setSlashTab(nextTab);
          setMentionIndex(0);
        }}
        onTogglePlaylistsMenu={() => {
          setSlashTab("playlists");
          setMentionMenu((prev) =>
            prev?.mode === "playlists"
              ? null
              : { mode: "playlists", query: "", triggerStart: null }
          );
          setMentionIndex(0);
        }}
        onToggleTracksMenu={() => {
          setMentionMenu((prev) =>
            prev?.mode === "tracks"
              ? null
              : { mode: "tracks", query: "", triggerStart: null }
          );
          setMentionIndex(0);
        }}
        onUpdateMentionQuery={(nextQuery) => {
          setMentionMenu((prev) =>
            prev ? { ...prev, query: nextQuery } : null
          );
          setMentionIndex(0);
        }}
        selectedModelId={selectedModelId}
        sending={sending}
        setInput={setInput}
        slashTab={slashTab}
        textareaRef={textareaRef}
      />
    </div>
  );
}
