"use client";

import {
  ArrowUpIcon,
  BarChart3Icon,
  BrainIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  ExternalLinkIcon,
  GlobeIcon,
  HeartIcon,
  HistoryIcon,
  ListMusicIcon,
  ListPlusIcon,
  Loader2Icon,
  MessageSquarePlusIcon,
  MusicIcon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  RepeatIcon,
  SaveIcon,
  ShuffleIcon,
  SkipForwardIcon,
  SparklesIcon,
  SquareStopIcon,
  Trash2Icon,
  XIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { MessageResponse } from "@/components/ai-elements/message";
import { VoiceRecorderButton } from "@/components/chat/input/voice-recorder-button";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import { MusicArtwork } from "@/components/music/music-artwork";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { Button } from "@/components/ui/button";
import { chatModels, DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import {
  formatMusicDuration,
  type MusicAssistantPlaylistActionDTO,
  type MusicAssistantResponsePayload,
  type MusicPlayerCommandDTO,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { cn } from "@/lib/utils";

type MusicPanelMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  actions?: string[];
  playlists?: MusicAssistantPlaylistActionDTO[];
  tracks?: MusicTrackDTO[];
  reasoning?: string;
  error?: boolean;
};

type MusicPanelThread = {
  id: string;
  title: string;
  updatedAt: number;
  messages: MusicPanelMessage[];
};

type QuickCategoryId = "playlists" | "player" | "discovery" | "stats";

const THREADS_STORAGE_KEY = "mai.music-ai.threads.v1";
const MODEL_STORAGE_KEY = "mai.music-ai.model.v1";
const MAX_THREADS = 20;
const MAX_MESSAGES_PER_THREAD = 40;

const PLAYLIST_PATH_RE =
  /^\/music\/playlists\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

const QUICK_CATEGORIES: ReadonlyArray<{
  id: QuickCategoryId;
  label: string;
  prompts: readonly string[];
}> = [
  {
    id: "playlists",
    label: "Playlists",
    prompts: [
      "Crée une playlist Focus & Code de 6 titres",
      "Fais-moi une playlist avec mes titres favoris",
      "Crée une playlist Chill & Lo-Fi partageable",
      "Trie ma playlist par BPM croissant",
    ],
  },
  {
    id: "player",
    label: "Lecteur",
    prompts: [
      "Lance un mix énergique en mode aléatoire",
      "Active la boucle sur la file et passe au suivant",
      "Ajoute 4 pistes calmes à ma file d'attente",
      "Mets la lecture en pause",
    ],
  },
  {
    id: "discovery",
    label: "Découverte",
    prompts: [
      "Trouve des morceaux nocturnes autour de 100 BPM",
      "Propose-moi un mix Cinématique",
      "Recommande mes meilleurs titres à réécouter",
      "Cherche des pistes électroniques récentes",
    ],
  },
  {
    id: "stats",
    label: "Stats",
    prompts: [
      "Analyse mes habitudes d'écoute et mes genres favoris",
      "Quelles sont mes pistes les plus écoutées ?",
      "Résume toutes mes playlists personnelles",
      "Affiche ma liste de titres aimés",
    ],
  },
];

function extractActivePlaylistId(pathname: string | null): string | undefined {
  if (!pathname) return undefined;
  const match = PLAYLIST_PATH_RE.exec(pathname);
  return match?.[1];
}

function deriveThreadTitle(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "Nouvelle discussion";
  return clean.length > 48 ? `${clean.slice(0, 47)}…` : clean;
}

function loadSavedThreads(): MusicPanelThread[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(THREADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is MusicPanelThread =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as MusicPanelThread).id === "string" &&
          typeof (item as MusicPanelThread).title === "string" &&
          Array.isArray((item as MusicPanelThread).messages)
      )
      .slice(0, MAX_THREADS);
  } catch {
    return [];
  }
}

function saveThreads(threads: readonly MusicPanelThread[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      THREADS_STORAGE_KEY,
      JSON.stringify(threads.slice(0, MAX_THREADS))
    );
  } catch {
    // Quota localStorage éventuel : ignoré sans bloquer l'interface.
  }
}

function PlaylistResultCard({
  item,
  onPlayPlaylist,
}: {
  item: MusicAssistantPlaylistActionDTO;
  onPlayPlaylist: (tracks: MusicTrackDTO[]) => void;
}) {
  const [copied, setCopied] = useState(false);
  const { kind, playlist } = item;

  const badgeLabel =
    kind === "created"
      ? "Playlist créée"
      : kind === "duplicated"
        ? "Playlist dupliquée"
        : "Playlist mise à jour";

  async function handleCopyShare() {
    if (!playlist.shareToken) return;
    const url = `${window.location.origin}/music/share/${playlist.shareToken}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Lien de partage copié.");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Copie impossible.");
    }
  }

  return (
    <div className="surface-card space-y-2.5 p-3 text-xs">
      <div className="flex items-start gap-2.5">
        <MusicArtwork
          alt={playlist.title}
          className="size-11 shrink-0 rounded-lg"
          iconClassName="size-4"
          src={playlist.coverSrc}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-success/15 px-1.5 py-0.5 text-[10px] font-medium text-success">
              {badgeLabel}
            </span>
            {playlist.isPublic ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-info/15 px-1.5 py-0.5 text-[10px] font-medium text-info">
                <GlobeIcon className="size-2.5" />
                Partagée
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-sm font-semibold text-foreground">
            {playlist.title}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {playlist.trackCount} titre{playlist.trackCount > 1 ? "s" : ""} ·{" "}
            {formatMusicDuration(playlist.totalDurationSeconds)}
          </p>
        </div>
      </div>

      {playlist.description ? (
        <p className="line-clamp-2 text-[11.5px] text-muted-foreground">
          {playlist.description}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        {playlist.tracks.length > 0 ? (
          <Button
            onClick={() => onPlayPlaylist(playlist.tracks)}
            size="sm"
            type="button"
          >
            <PlayIcon className="mr-1 size-3" />
            Écouter
          </Button>
        ) : null}
        <Button asChild size="sm" variant="outline">
          <Link href={`/music/playlists/${playlist.id}`}>
            <ExternalLinkIcon className="mr-1 size-3" />
            Ouvrir
          </Link>
        </Button>
        {playlist.isPublic && playlist.shareToken ? (
          <Button
            onClick={() => void handleCopyShare()}
            size="sm"
            type="button"
            variant="outline"
          >
            {copied ? (
              <CheckIcon className="mr-1 size-3 text-success" />
            ) : (
              <CopyIcon className="mr-1 size-3" />
            )}
            Lien
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function TrackSelectionCard({
  favoriteIds,
  messageId,
  onEnqueue,
  onPlayAll,
  onPlayTrack,
  onSaveAsPlaylist,
  onToggleFavorite,
  tracks,
}: {
  favoriteIds: ReadonlySet<string>;
  messageId: string;
  onEnqueue: (track: MusicTrackDTO) => void;
  onPlayAll: (tracks: MusicTrackDTO[]) => void;
  onPlayTrack: (track: MusicTrackDTO, queue: MusicTrackDTO[]) => void;
  onSaveAsPlaylist: (title: string, trackIds: string[]) => Promise<void>;
  onToggleFavorite: (trackId: string) => Promise<void>;
  tracks: MusicTrackDTO[];
}) {
  const [savingOpen, setSavingOpen] = useState(false);
  const [savingBusy, setSavingBusy] = useState(false);
  const [saveTitle, setSaveTitle] = useState("Sélection mAI");

  async function handleConfirmSave(event: React.FormEvent) {
    event.preventDefault();
    const title = saveTitle.trim();
    if (!title) return;
    setSavingBusy(true);
    try {
      await onSaveAsPlaylist(
        title,
        tracks.map((t) => t.id)
      );
      setSavingOpen(false);
    } finally {
      setSavingBusy(false);
    }
  }

  return (
    <div className="surface-card space-y-2 p-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-1">
        <span className="text-[11px] font-medium text-muted-foreground">
          {tracks.length} piste{tracks.length > 1 ? "s" : ""}
        </span>
        <div className="flex items-center gap-1">
          <Button
            onClick={() => setSavingOpen((v) => !v)}
            size="sm"
            title="Enregistrer cette sélection en playlist"
            type="button"
            variant="ghost"
          >
            <SaveIcon className="mr-1 size-3" />
            Enregistrer
          </Button>
          <Button
            onClick={() => onPlayAll(tracks)}
            size="sm"
            type="button"
            variant="ghost"
          >
            <PlayIcon className="mr-1 size-3" />
            Tout lire
          </Button>
        </div>
      </div>

      {savingOpen ? (
        <form
          className="flex items-center gap-1.5 px-1 pb-1"
          onSubmit={(e) => void handleConfirmSave(e)}
        >
          <input
            aria-label="Nom de la playlist à créer"
            className="field-input h-7 flex-1 text-xs"
            maxLength={120}
            onChange={(e) => setSaveTitle(e.target.value)}
            placeholder="Nom de la playlist…"
            type="text"
            value={saveTitle}
          />
          <Button
            disabled={savingBusy || !saveTitle.trim()}
            size="sm"
            type="submit"
          >
            {savingBusy ? (
              <Loader2Icon className="size-3 animate-spin" />
            ) : (
              "Créer"
            )}
          </Button>
        </form>
      ) : null}

      <ul className="divide-y divide-border/40">
        {tracks.slice(0, 8).map((track) => {
          const isFav = favoriteIds.has(track.id);
          return (
            <li
              className="flex items-center gap-2 py-1.5"
              key={`${messageId}-${track.id}`}
            >
              <MusicArtwork
                alt={track.title}
                className="size-8 shrink-0 rounded-md"
                iconClassName="size-3.5"
                src={track.coverSrc}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-foreground">
                  {track.title}
                </p>
                <p className="truncate text-[10.5px] text-muted-foreground">
                  {track.artist} · {track.genre} ·{" "}
                  {formatMusicDuration(track.durationSeconds)}
                </p>
              </div>
              <Button
                aria-label={
                  isFav
                    ? `Retirer ${track.title} des favoris`
                    : `Ajouter ${track.title} aux favoris`
                }
                onClick={() => void onToggleFavorite(track.id)}
                size="icon-sm"
                title={isFav ? "Retirer des favoris" : "Ajouter aux favoris"}
                type="button"
                variant="ghost"
              >
                <HeartIcon
                  className={cn(
                    "size-3.5",
                    isFav ? "fill-destructive text-destructive" : ""
                  )}
                />
              </Button>
              <Button
                aria-label={`Écouter ${track.title}`}
                onClick={() => onPlayTrack(track, tracks)}
                size="icon-sm"
                title="Écouter"
                type="button"
                variant="ghost"
              >
                <PlayIcon className="size-3.5" />
              </Button>
              <Button
                aria-label={`Ajouter ${track.title} à la file`}
                onClick={() => {
                  onEnqueue(track);
                }}
                size="icon-sm"
                title="Ajouter à la file"
                type="button"
                variant="ghost"
              >
                <ListPlusIcon className="size-3.5" />
              </Button>
            </li>
          );
        })}
      </ul>

      {tracks.length > 8 ? (
        <p className="px-1 text-[10.5px] text-muted-foreground">
          + {tracks.length - 8} autre{tracks.length - 8 > 1 ? "s" : ""} piste
          {tracks.length - 8 > 1 ? "s" : ""} dans cette sélection.
        </p>
      ) : null}
    </div>
  );
}

/**
 * Panneau mAI intégré dans mAI Music.
 * Inclut le sélecteur de modèles unifié (comme Chat, Agent et Plan),
 * la dictée vocale, l'historique persistant, la gestion complète des playlists
 * et favoris, les statistiques d'écoute et le pilotage direct du lecteur.
 */
export function MusicAiPanel({
  initialPrompt,
  onClose,
  onConsumeInitialPrompt,
  shouldAutoSend,
}: {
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
    setRepeatMode,
    setShuffle,
    toggleFavorite,
    togglePlay,
    toggleShuffle,
  } = useMusicPlayer();

  const { data: userPrefs } = useSWR<{ defaultChatModel?: string | null }>(
    "/api/user/preferences",
    (url: string) => fetch(url).then((r) => r.json()),
    { dedupingInterval: 60_000, revalidateOnFocus: false }
  );

  const [threads, setThreads] = useState<MusicPanelThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MusicPanelMessage[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [activeCategory, setActiveCategory] =
    useState<QuickCategoryId>("playlists");
  const [input, setInput] = useState("");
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

  // Hydratation de l'historique local et du modèle sélectionné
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

  // Repli sur le modèle par défaut du compte tant que l'utilisateur n'en choisit pas un pour Music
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
          case "clear_queue":
            clearQueue();
            break;
        }
      }
    },
    [
      clearQueue,
      enqueueTrack,
      nextTrack,
      pausePlayback,
      playQueue,
      playTrack,
      previousTrack,
      resumePlayback,
      setRepeatMode,
      setShuffle,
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

  // Défilement automatique vers le dernier message
  const lastMessage = messages.at(-1);
  useEffect(() => {
    const node = scrollRef.current;
    if (!(node && (lastMessage || sending))) {
      return;
    }
    node.scrollTop = node.scrollHeight;
  }, [lastMessage, sending]);

  // Annulation propre si le panneau est démonté pendant une requête
  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    []
  );

  const sendMessage = useCallback(
    async (
      rawText: string,
      options?: { baseMessages?: MusicPanelMessage[] }
    ) => {
      const text = rawText.trim();
      if (!text || sending) return;

      setLastFailedText(null);
      setHistoryOpen(false);
      setInput("");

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

        // Rafraîchit instantanément la barre latérale, l'accueil et les playlists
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

  // Consomme un prompt transmis lors de l'ouverture depuis un bouton CTA Music
  useEffect(() => {
    if (!initialPrompt) return;
    if (shouldAutoSend) {
      void sendMessage(initialPrompt);
    } else {
      setInput(initialPrompt);
      textareaRef.current?.focus();
    }
    onConsumeInitialPrompt?.();
  }, [initialPrompt, onConsumeInitialPrompt, sendMessage, shouldAutoSend]);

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

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    void sendMessage(input);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage(input);
    }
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
      {/* En-tête */}
      <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <SparklesIcon className="size-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight">mAI</p>
            <p className="truncate text-[11px] text-muted-foreground">
              Playlists, mix &amp; lecteur
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            aria-label="Historique mAI"
            aria-pressed={historyOpen}
            onClick={() => setHistoryOpen((v) => !v)}
            size="icon-sm"
            title="Historique"
            type="button"
            variant={historyOpen ? "secondary" : "ghost"}
          >
            <HistoryIcon className="size-3.5" />
          </Button>
          <Button
            aria-label="Nouvelle discussion"
            onClick={handleNewThread}
            size="icon-sm"
            title="Nouvelle discussion"
            type="button"
            variant="ghost"
          >
            <MessageSquarePlusIcon className="size-3.5" />
          </Button>
          <Button
            aria-label="Fermer mAI"
            onClick={onClose}
            size="icon-sm"
            title="Fermer"
            type="button"
            variant="ghost"
          >
            <XIcon className="size-4" />
          </Button>
        </div>
      </div>

      {/* Bandeau de contexte actif & mini-contrôles lecteur */}
      {currentTrack || activePlaylistId ? (
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border/40 bg-background/40 px-3.5 py-2 text-[11px] text-muted-foreground">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {currentTrack ? (
              <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-border/50 bg-background/80 px-2 py-0.5">
                <MusicIcon className="size-3 shrink-0 text-info" />
                <span className="truncate">
                  <strong className="text-foreground">
                    {currentTrack.title}
                  </strong>
                </span>
              </span>
            ) : null}
            {activePlaylistId ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-border/50 bg-background/80 px-2 py-0.5">
                <ListMusicIcon className="size-3 shrink-0 text-info" />
                <span>Playlist ouverte</span>
              </span>
            ) : null}
          </div>

          {currentTrack ? (
            <div className="flex shrink-0 items-center gap-0.5">
              <Button
                aria-label={isPlaying ? "Mettre en pause" : "Lire"}
                onClick={togglePlay}
                size="icon-sm"
                title={isPlaying ? "Pause" : "Lire"}
                type="button"
                variant="ghost"
              >
                {isPlaying ? (
                  <PauseIcon className="size-3.5" />
                ) : (
                  <PlayIcon className="size-3.5" />
                )}
              </Button>
              <Button
                aria-label="Piste suivante"
                onClick={nextTrack}
                size="icon-sm"
                title="Suivant"
                type="button"
                variant="ghost"
              >
                <SkipForwardIcon className="size-3.5" />
              </Button>
              <Button
                aria-label="Lecture aléatoire"
                onClick={toggleShuffle}
                size="icon-sm"
                title={isShuffle ? "Aléatoire actif" : "Aléatoire désactivé"}
                type="button"
                variant="ghost"
              >
                <ShuffleIcon
                  className={cn("size-3.5", isShuffle ? "text-info" : "")}
                />
              </Button>
              <Button
                aria-label="Mode boucle"
                onClick={cycleRepeatMode}
                size="icon-sm"
                title={`Boucle : ${repeatMode === "one" ? "1 titre" : repeatMode === "all" ? "file" : "non"}`}
                type="button"
                variant="ghost"
              >
                <RepeatIcon
                  className={cn(
                    "size-3.5",
                    repeatMode === "off" ? "" : "text-info"
                  )}
                />
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Tiroir interne d'historique des discussions */}
      {historyOpen ? (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3.5 py-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Discussions récentes ({threads.length})
            </span>
            <button
              className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
              onClick={() => setHistoryOpen(false)}
              type="button"
            >
              Retour
            </button>
          </div>
          {threads.length === 0 ? (
            <p className="surface-muted text-xs text-muted-foreground">
              Aucune discussion enregistrée sur cet appareil.
            </p>
          ) : (
            <ul className="space-y-1">
              {threads.map((thread) => (
                <li
                  className={cn(
                    "flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs transition-colors",
                    thread.id === activeThreadId
                      ? "border-border bg-muted font-medium text-foreground"
                      : "border-border/40 bg-background/50 text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                  )}
                  key={thread.id}
                >
                  <button
                    className="min-w-0 flex-1 cursor-pointer text-left"
                    onClick={() => handleSelectThread(thread)}
                    type="button"
                  >
                    <p className="truncate">{thread.title}</p>
                    <p className="text-[10.5px] opacity-70">
                      {thread.messages.length} message
                      {thread.messages.length > 1 ? "s" : ""}
                    </p>
                  </button>
                  <Button
                    aria-label="Supprimer cette discussion"
                    onClick={() => handleDeleteThread(thread.id)}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                  >
                    <Trash2Icon className="size-3.5 text-destructive" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        /* Fil d'échanges */
        <div
          className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-3.5 py-4"
          ref={scrollRef}
        >
          {messages.length === 0 ? (
            <div className="space-y-4 py-1">
              <div className="surface-muted space-y-1.5 text-xs">
                <p className="font-semibold text-foreground">Demandez à mAI</p>
                <p className="text-muted-foreground">
                  Créez, dupliquez ou triez des playlists, gérez vos favoris,
                  consultez vos statistiques et pilotez la lecture en direct
                  depuis le catalogue mAI Music.
                </p>
              </div>

              {/* Catégories d'actions rapides */}
              <div className="flex flex-wrap gap-1">
                {QUICK_CATEGORIES.map((category) => (
                  <button
                    className="chip text-[11px]"
                    data-active={activeCategory === category.id}
                    key={category.id}
                    onClick={() => setActiveCategory(category.id)}
                    type="button"
                  >
                    {category.id === "stats" ? (
                      <BarChart3Icon className="mr-1 size-3" />
                    ) : null}
                    {category.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-1.5">
                {activeCategoryPrompts.map((suggestion) => (
                  <button
                    className="chip justify-start text-left text-xs leading-snug"
                    disabled={sending}
                    key={suggestion}
                    onClick={() => void sendMessage(suggestion)}
                    type="button"
                  >
                    <SparklesIcon className="mr-1.5 size-3 shrink-0 text-muted-foreground" />
                    <span className="line-clamp-2">{suggestion}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((message) => {
              if (message.role === "user") {
                return (
                  <div className="flex justify-end" key={message.id}>
                    <div className="max-w-[88%] rounded-2xl bg-primary px-3.5 py-2 text-xs leading-relaxed text-primary-foreground">
                      {message.content}
                    </div>
                  </div>
                );
              }

              const tracks = message.tracks ?? [];
              const playlists = message.playlists ?? [];
              const actions = message.actions ?? [];
              const isLastAssistant = message.id === lastAssistantId;

              return (
                <div className="space-y-2.5" key={message.id}>
                  {/* Badges d'actions réellement exécutées */}
                  {actions.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {actions.map((label) => (
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-info/15 px-2 py-0.5 text-[10px] font-medium text-info"
                          key={`${message.id}-${label}`}
                        >
                          <CheckIcon className="size-2.5" />
                          {label}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {/* Bloc réflexion dépliable si renvoyé par le modèle */}
                  {message.reasoning ? (
                    <details className="group rounded-xl border border-border/50 bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
                      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium hover:text-foreground">
                        <BrainIcon className="size-3 text-warning" />
                        <span>Réflexion</span>
                        <ChevronDownIcon className="ml-auto size-3 transition-transform group-open:rotate-180" />
                      </summary>
                      <p className="mt-1.5 whitespace-pre-wrap leading-relaxed">
                        {message.reasoning}
                      </p>
                    </details>
                  ) : null}

                  <div
                    className={cn(
                      "rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed",
                      message.error
                        ? "border-destructive/40 bg-destructive/10 text-destructive"
                        : "border-border/50 bg-background/80 text-foreground"
                    )}
                  >
                    {message.error ? (
                      <div className="space-y-2">
                        <p>{message.content}</p>
                        {lastFailedText ? (
                          <Button
                            onClick={() => void sendMessage(lastFailedText)}
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            Réessayer
                          </Button>
                        ) : null}
                      </div>
                    ) : (
                      <MessageResponse className="prose-xs text-xs leading-relaxed">
                        {message.content}
                      </MessageResponse>
                    )}
                  </div>

                  {/* Actions sur la réponse (copier, régénérer, continuer sur Chat) */}
                  {message.error ? null : (
                    <div className="flex items-center gap-1 px-1">
                      <button
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() => void handleCopyReply(message)}
                        type="button"
                      >
                        {copiedMessageId === message.id ? (
                          <CheckIcon className="size-3 text-success" />
                        ) : (
                          <CopyIcon className="size-3" />
                        )}
                        Copier
                      </button>
                      {isLastAssistant && !sending ? (
                        <button
                          className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
                          onClick={handleRegenerateLast}
                          type="button"
                        >
                          <RefreshCwIcon className="size-3" />
                          Régénérer
                        </button>
                      ) : null}
                      <Link
                        className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
                        href="/"
                      >
                        Ouvrir mAI Chat
                        <ExternalLinkIcon className="size-2.5" />
                      </Link>
                    </div>
                  )}

                  {/* Cartes des playlists créées, dupliquées ou modifiées */}
                  {playlists.length > 0 ? (
                    <div className="space-y-2">
                      {playlists.map((item) => (
                        <PlaylistResultCard
                          item={item}
                          key={`${message.id}-${item.playlist.id}`}
                          onPlayPlaylist={(list) => playQueue(list, 0)}
                        />
                      ))}
                    </div>
                  ) : null}

                  {/* Liste interactive des pistes avec favoris & enregistrement en playlist */}
                  {tracks.length > 0 ? (
                    <TrackSelectionCard
                      favoriteIds={favoriteIds}
                      messageId={message.id}
                      onEnqueue={enqueueTrack}
                      onPlayAll={(list) => playQueue(list, 0)}
                      onPlayTrack={playTrack}
                      onSaveAsPlaylist={handleSaveSelectionAsPlaylist}
                      onToggleFavorite={toggleFavorite}
                      tracks={tracks}
                    />
                  ) : null}
                </div>
              );
            })
          )}

          {sending ? (
            <div className="flex items-center gap-2 rounded-2xl border border-border/50 bg-background/70 px-3.5 py-2.5 text-xs text-muted-foreground">
              <Loader2Icon className="size-3.5 animate-spin" />
              <span>mAI réfléchit…</span>
            </div>
          ) : null}
        </div>
      )}

      {/* Compositeur avec menu des modèles (identique aux autres modes) et dictée vocale */}
      <form
        className="space-y-2 border-t border-border/50 bg-background/60 p-3"
        onSubmit={handleSubmit}
      >
        <textarea
          aria-label="Demander à mAI"
          className="field-input max-h-28 min-h-[46px] w-full resize-none py-2 text-xs leading-relaxed"
          disabled={sending}
          maxLength={2000}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Créer une playlist, trier, gérer les favoris ou le lecteur…"
          ref={textareaRef}
          rows={2}
          value={input}
        />

        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1">
            <ModelSelectorCompact
              fallbackModels={chatModels}
              onModelChange={handleModelChange}
              placeholder="Modèle IA"
              selectedModelId={selectedModelId}
              side="top"
              source="chat"
              triggerClassName="h-7 max-w-[190px] sm:max-w-[205px]"
              variant="compact"
            />
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <VoiceRecorderButton
              input={input}
              setInput={setInput}
              textareaRef={textareaRef}
            />
            {sending ? (
              <Button
                aria-label="Arrêter la réponse"
                onClick={handleStop}
                size="icon-sm"
                title="Arrêter"
                type="button"
                variant="outline"
              >
                <SquareStopIcon className="size-4 text-destructive" />
              </Button>
            ) : (
              <Button
                aria-label="Envoyer à mAI"
                disabled={!input.trim()}
                size="icon-sm"
                type="submit"
              >
                <ArrowUpIcon className="size-4" />
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
