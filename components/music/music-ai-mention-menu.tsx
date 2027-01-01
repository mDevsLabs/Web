"use client";

import {
  GlobeIcon,
  ListMusicIcon,
  MusicIcon,
  PlayIcon,
  SearchIcon,
  SparklesIcon,
  XIcon,
} from "@mdevs/icons";
import { useEffect, useMemo, useRef } from "react";
import { MusicArtwork } from "@/components/music/music-artwork";
import {
  formatMusicDuration,
  labelForMood,
  type MusicPlaylistDTO,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { cn } from "@/lib/utils";

export type MusicSlashAction = {
  autoSend?: boolean;
  description: string;
  id: string;
  label: string;
  prompt: string;
};

export const MUSIC_SLASH_QUICK_ACTIONS: readonly MusicSlashAction[] = [
  {
    description: "Composer une nouvelle playlist sur mesure",
    id: "creer",
    label: "/créer",
    prompt: "Crée une playlist ",
  },
  {
    description: "Trier une playlist (BPM, titre, aléatoire…)",
    id: "trier",
    label: "/trier",
    prompt: "Trie cette playlist par BPM croissant",
  },
  {
    description: "Dupliquer une playlist dans votre bibliothèque",
    id: "dupliquer",
    label: "/dupliquer",
    prompt: "Duplique la playlist ",
  },
  {
    description: "Activer le lien public de partage d'une playlist",
    id: "partager",
    label: "/partager",
    prompt: "Rends cette playlist partageable publiquement",
  },
  {
    autoSend: true,
    description: "Activer la lecture aléatoire sur le lecteur",
    id: "aleatoire",
    label: "/aléatoire",
    prompt: "Active la lecture aléatoire",
  },
  {
    autoSend: true,
    description: "Activer la boucle sur la file active",
    id: "boucle",
    label: "/boucle",
    prompt: "Active la boucle sur la file active",
  },
  {
    autoSend: true,
    description: "Mettre la lecture en pause",
    id: "pause",
    label: "/pause",
    prompt: "Mets la lecture en pause",
  },
  {
    autoSend: true,
    description: "Reprendre la lecture en cours",
    id: "reprendre",
    label: "/reprendre",
    prompt: "Reprends la lecture",
  },
  {
    autoSend: true,
    description: "Passer à la piste suivante",
    id: "suivant",
    label: "/suivant",
    prompt: "Passe au titre suivant",
  },
  {
    autoSend: true,
    description: "Créer une playlist avec vos titres aimés",
    id: "favoris",
    label: "/favoris",
    prompt: "Fais-moi une playlist avec mes titres favoris",
  },
  {
    autoSend: true,
    description: "Analyser vos habitudes et genres favoris",
    id: "stats",
    label: "/stats",
    prompt: "Analyse mes habitudes d'écoute et mes genres favoris",
  },
  {
    description: "Lancer un mix d'ambiance ou similaire",
    id: "mix",
    label: "/mix",
    prompt: "Lance un mix ",
  },
  {
    description: "Régler le fondu enchaîné (crossfade 0 à 12 s)",
    id: "fondu",
    label: "/fondu",
    prompt: "Active un fondu enchaîné de 6 secondes",
  },
  {
    description: "Choisir un profil d'égaliseur (Basses+, Vocal, Nocturne…)",
    id: "egaliseur",
    label: "/égaliseur",
    prompt: "Passe l'égaliseur sur ",
  },
  {
    description: "Composer une session intelligente par durée et énergie",
    id: "session",
    label: "/session",
    prompt: "Compose une session de 25 min en courbe vague ",
  },
  {
    description: "Déplacer ou copier des titres vers une autre playlist",
    id: "deplacer",
    label: "/déplacer",
    prompt: "Déplace les titres de ",
  },
  {
    description: "Épingler une playlist en haut de l'accueil Music",
    id: "epingler",
    label: "/épingler",
    prompt: "Épingle cette playlist sur mon accueil Music",
  },
  {
    description: "Personnaliser l'ordre ou les sections de l'accueil Music",
    id: "accueil",
    label: "/accueil",
    prompt: "Réorganise mon accueil Music pour ",
  },
];

export type MusicMentionMode = "tracks" | "playlists";
export type MusicSlashTab = "playlists" | "actions";

export function foldMusicQuery(raw: string): string {
  return raw.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

export function filterMentionTracks(
  tracks: readonly MusicTrackDTO[],
  query: string
): MusicTrackDTO[] {
  const folded = foldMusicQuery(query);
  if (!folded) {
    return [...tracks].slice(0, 30);
  }
  const terms = folded.split(/\s+/).filter(Boolean);
  return tracks
    .filter((track) => {
      const haystack = foldMusicQuery(
        [
          track.title,
          track.genre,
          track.mood,
          labelForMood(track.mood),
          track.album ?? "",
          track.tags.join(" "),
        ].join(" ")
      );
      return terms.every((term) => haystack.includes(term));
    })
    .slice(0, 30);
}

export function filterMentionPlaylists(
  playlists: readonly MusicPlaylistDTO[],
  query: string
): MusicPlaylistDTO[] {
  const folded = foldMusicQuery(query);
  const sorted = [...playlists].sort(
    (a, b) =>
      Number(b.isOwner) - Number(a.isOwner) ||
      a.title.localeCompare(b.title, "fr")
  );
  if (!folded) {
    return sorted.slice(0, 25);
  }
  const terms = folded.split(/\s+/).filter(Boolean);
  return sorted
    .filter((playlist) => {
      const haystack = foldMusicQuery(
        [playlist.title, playlist.description ?? ""].join(" ")
      );
      return terms.every((term) => haystack.includes(term));
    })
    .slice(0, 25);
}

export function filterSlashActions(query: string): MusicSlashAction[] {
  const folded = foldMusicQuery(query);
  if (!folded) {
    return [...MUSIC_SLASH_QUICK_ACTIONS];
  }
  return MUSIC_SLASH_QUICK_ACTIONS.filter((action) => {
    const haystack = foldMusicQuery(
      `${action.id} ${action.label} ${action.description}`
    );
    return haystack.includes(folded);
  });
}

/**
 * Menu popover de mentions `@` (titres) et `/` (playlists + actions rapides)
 * avec barre de recherche intégrée pour le panneau mAI de mAI Music.
 */
export function MusicAiMentionMenu({
  activePlaylistId,
  activeTab,
  currentTrackId,
  mode,
  onClose,
  onPlayPreview,
  onQueryChange,
  onSelectAction,
  onSelectPlaylist,
  onSelectTrack,
  onTabChange,
  playlists,
  query,
  selectedIndex,
  tracks,
}: {
  activePlaylistId?: string;
  activeTab: MusicSlashTab;
  currentTrackId?: string;
  mode: MusicMentionMode;
  onClose: () => void;
  onPlayPreview?: (track: MusicTrackDTO) => void;
  onQueryChange: (next: string) => void;
  onSelectAction: (action: MusicSlashAction) => void;
  onSelectPlaylist: (playlist: MusicPlaylistDTO) => void;
  onSelectTrack: (track: MusicTrackDTO) => void;
  onTabChange: (tab: MusicSlashTab) => void;
  playlists: readonly MusicPlaylistDTO[];
  query: string;
  selectedIndex: number;
  tracks: readonly MusicTrackDTO[];
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const filteredTracks = useMemo(
    () => (mode === "tracks" ? filterMentionTracks(tracks, query) : []),
    [mode, query, tracks]
  );
  const filteredPlaylists = useMemo(
    () =>
      mode === "playlists" ? filterMentionPlaylists(playlists, query) : [],
    [mode, playlists, query]
  );
  const filteredActions = useMemo(
    () => (mode === "playlists" ? filterSlashActions(query) : []),
    [mode, query]
  );

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-mention-index="${selectedIndex}"]`
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const count =
    mode === "tracks"
      ? filteredTracks.length
      : activeTab === "playlists"
        ? filteredPlaylists.length
        : filteredActions.length;

  return (
    <div
      aria-label={
        mode === "tracks"
          ? "Mentionner un titre (@)"
          : "Mentionner une playlist ou action (/)"
      }
      className="absolute right-3 bottom-full left-3 z-40 mb-2 flex max-h-80 flex-col overflow-hidden rounded-2xl border border-border/70 bg-popover text-popover-foreground shadow-xl backdrop-blur-md"
      role="dialog"
    >
      {/* En-tête + barre de recherche dédiée */}
      <div className="space-y-2 border-b border-border/50 bg-muted/30 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {mode === "tracks" ? (
              <>
                <MusicIcon className="size-3.5 text-info" />
                <span>Titres (@)</span>
              </>
            ) : (
              <>
                <ListMusicIcon className="size-3.5 text-info" />
                <span>Playlists &amp; actions (/)</span>
              </>
            )}
            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium normal-case">
              {count}
            </span>
          </div>
          <button
            aria-label="Fermer le menu de mentions"
            className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={onClose}
            type="button"
          >
            <XIcon className="size-3.5" />
          </button>
        </div>

        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            aria-label={
              mode === "tracks"
                ? "Rechercher un titre à mentionner"
                : "Rechercher une playlist ou commande"
            }
            className="field-input h-8 w-full pr-2 pl-8 text-xs"
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (mode === "tracks" && filteredTracks[selectedIndex]) {
                  onSelectTrack(filteredTracks[selectedIndex]);
                } else if (
                  mode === "playlists" &&
                  activeTab === "playlists" &&
                  filteredPlaylists[selectedIndex]
                ) {
                  onSelectPlaylist(filteredPlaylists[selectedIndex]);
                } else if (
                  mode === "playlists" &&
                  activeTab === "actions" &&
                  filteredActions[selectedIndex]
                ) {
                  onSelectAction(filteredActions[selectedIndex]);
                }
              }
            }}
            placeholder={
              mode === "tracks"
                ? "Rechercher un titre, genre, ambiance…"
                : activeTab === "playlists"
                  ? "Rechercher une playlist…"
                  : "Filtrer une action rapide…"
            }
            ref={searchInputRef}
            type="search"
            value={query}
          />
        </div>

        {mode === "playlists" ? (
          <div className="flex items-center gap-1">
            <button
              className="chip text-[11px]"
              data-active={activeTab === "playlists"}
              onClick={() => onTabChange("playlists")}
              type="button"
            >
              <ListMusicIcon className="mr-1 size-3" />
              Playlists ({filteredPlaylists.length})
            </button>
            <button
              className="chip text-[11px]"
              data-active={activeTab === "actions"}
              onClick={() => onTabChange("actions")}
              type="button"
            >
              <SparklesIcon className="mr-1 size-3" />
              Actions rapides ({filteredActions.length})
            </button>
          </div>
        ) : null}
      </div>

      {/* Liste des résultats */}
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5" ref={listRef}>
        {mode === "tracks" ? (
          filteredTracks.length === 0 ? (
            <p className="px-3 py-5 text-center text-xs text-muted-foreground">
              Aucun titre trouvé pour « {query} ».
            </p>
          ) : (
            <ul className="space-y-0.5">
              {filteredTracks.map((track, idx) => {
                const isSelected = idx === selectedIndex;
                const isPlayingNow = track.id === currentTrackId;
                return (
                  <li key={track.id}>
                    <div
                      className={cn(
                        "flex items-center gap-2 rounded-xl px-2 py-1.5 text-xs transition-colors",
                        isSelected
                          ? "bg-muted text-foreground"
                          : "hover:bg-muted/60"
                      )}
                      data-mention-index={idx}
                    >
                      <button
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                        onClick={() => onSelectTrack(track)}
                        onMouseDown={(e) => e.preventDefault()}
                        type="button"
                      >
                        <MusicArtwork
                          alt={track.title}
                          className="size-8 shrink-0 rounded-md"
                          iconClassName="size-3.5"
                          src={track.coverSrc}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-medium text-foreground">
                              {track.title}
                            </span>
                            {isPlayingNow ? (
                              <span className="shrink-0 rounded-full bg-info/15 px-1.5 py-0.5 text-[9.5px] font-medium text-info">
                                En cours
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate text-[10.5px] text-muted-foreground">
                            {track.genre} · {labelForMood(track.mood)} ·{" "}
                            {formatMusicDuration(track.durationSeconds)}
                            {track.bpm ? ` · ${track.bpm} BPM` : ""}
                          </p>
                        </div>
                      </button>
                      {onPlayPreview ? (
                        <button
                          aria-label={`Écouter ${track.title}`}
                          className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlayPreview(track);
                          }}
                          onMouseDown={(e) => e.preventDefault()}
                          title="Écouter ce titre"
                          type="button"
                        >
                          <PlayIcon className="size-3" />
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : activeTab === "playlists" ? (
          filteredPlaylists.length === 0 ? (
            <p className="px-3 py-5 text-center text-xs text-muted-foreground">
              Aucune playlist trouvée pour « {query} ».
            </p>
          ) : (
            <ul className="space-y-0.5">
              {filteredPlaylists.map((playlist, idx) => {
                const isSelected = idx === selectedIndex;
                const isCurrent = playlist.id === activePlaylistId;
                return (
                  <li key={playlist.id}>
                    <button
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-left text-xs transition-colors",
                        isSelected
                          ? "bg-muted text-foreground"
                          : "hover:bg-muted/60"
                      )}
                      data-mention-index={idx}
                      onClick={() => onSelectPlaylist(playlist)}
                      onMouseDown={(e) => e.preventDefault()}
                      type="button"
                    >
                      <MusicArtwork
                        alt={playlist.title}
                        className="size-8 shrink-0 rounded-md"
                        iconClassName="size-3.5"
                        src={playlist.coverSrc}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium text-foreground">
                            {playlist.title}
                          </span>
                          {playlist.isOfficial ? (
                            <span className="shrink-0 rounded-full bg-info/15 px-1.5 py-0.5 text-[9.5px] font-medium text-info">
                              mAI
                            </span>
                          ) : null}
                          {playlist.isPublic ? (
                            <GlobeIcon className="size-3 shrink-0 text-success" />
                          ) : null}
                          {isCurrent ? (
                            <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[9.5px] text-muted-foreground">
                              Ouverte
                            </span>
                          ) : null}
                        </div>
                        <p className="truncate text-[10.5px] text-muted-foreground">
                          {playlist.trackCount} titre
                          {playlist.trackCount > 1 ? "s" : ""} ·{" "}
                          {formatMusicDuration(playlist.totalDurationSeconds)}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : filteredActions.length === 0 ? (
          <p className="px-3 py-5 text-center text-xs text-muted-foreground">
            Aucune action rapide correspondante.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {filteredActions.map((action, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <li key={action.id}>
                  <button
                    className={cn(
                      "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors",
                      isSelected
                        ? "bg-muted text-foreground"
                        : "hover:bg-muted/60"
                    )}
                    data-mention-index={idx}
                    onClick={() => onSelectAction(action)}
                    onMouseDown={(e) => e.preventDefault()}
                    type="button"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-foreground">
                        {action.label}
                      </p>
                      <p className="truncate text-[10.5px] text-muted-foreground">
                        {action.description}
                      </p>
                    </div>
                    {action.autoSend ? (
                      <span className="shrink-0 rounded-full bg-info/15 px-1.5 py-0.5 text-[9.5px] font-medium text-info">
                        Direct
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
