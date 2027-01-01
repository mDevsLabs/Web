"use client";

import {
  ArrowDownUpIcon,
  CheckIcon,
  CopyIcon,
  GlobeIcon,
  ListPlusIcon,
  LockIcon,
  PencilIcon,
  PinIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  RepeatIcon,
  Share2Icon,
  ShuffleIcon,
  SparklesIcon,
  Trash2Icon,
} from "@mdevs/icons";
import { MusicArtwork } from "@/components/music/music-artwork";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  formatMusicDuration,
  MAI_MUSIC_AI_PANEL_EVENT,
  type MaiMusicAiPanelEventDetail,
  type MusicPlaylistDetailDTO,
  type MusicRepeatMode,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { cn } from "@/lib/utils";

export type PlaylistSortStrategy =
  | "title_asc"
  | "title_desc"
  | "bpm_asc"
  | "bpm_desc"
  | "duration_asc"
  | "duration_desc"
  | "genre"
  | "reverse"
  | "shuffle";

/**
 * En-tête d'une playlist mAI Music : métadonnées éditables, actions de lecture
 * et menus d'organisation, de tri, de partage et d'ouverture dans mAI.
 */
export function PlaylistDetailHeader({
  busy,
  copied,
  editDescription,
  editingMeta,
  editTitle,
  isPinned,
  onCancelEditMeta,
  onCopyShareLink,
  onCycleRepeatMode,
  onDeletePlaylist,
  onDuplicatePlaylist,
  onEditDescriptionChange,
  onEditTitleChange,
  onEnqueueNextTracks,
  onEnqueueTracks,
  onPatchPlaylist,
  onPlayQueue,
  onSaveMeta,
  onSortPlaylist,
  onStartEditMeta,
  onTogglePicker,
  onTogglePin,
  playlist,
  repeatMode,
}: {
  busy: boolean;
  copied: boolean;
  editDescription: string;
  editingMeta: boolean;
  editTitle: string;
  isPinned: boolean;
  onCancelEditMeta: () => void;
  onCopyShareLink: () => void;
  onCycleRepeatMode: () => void;
  onDeletePlaylist: () => void;
  onDuplicatePlaylist: () => void;
  onEditDescriptionChange: (value: string) => void;
  onEditTitleChange: (value: string) => void;
  onEnqueueNextTracks: (tracks: MusicTrackDTO[]) => void;
  onEnqueueTracks: (tracks: MusicTrackDTO[]) => void;
  onPatchPlaylist: (body: Record<string, unknown>, okMsg?: string) => void;
  onPlayQueue: (tracks: MusicTrackDTO[], startIndex?: number) => void;
  onSaveMeta: (event: React.FormEvent) => void;
  onSortPlaylist: (strategy: PlaylistSortStrategy) => void;
  onStartEditMeta: () => void;
  onTogglePicker: () => void;
  onTogglePin: () => void;
  playlist: MusicPlaylistDetailDTO;
  repeatMode: MusicRepeatMode;
}) {
  return (
    <section className="surface-card flex flex-col gap-5 sm:flex-row sm:items-center">
      <MusicArtwork
        alt={playlist.title}
        className="size-32 shrink-0 rounded-2xl sm:size-40"
        iconClassName="size-10"
        mosaicCovers={playlist.previewCovers}
        src={playlist.coverSrc}
      />
      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-border/60 bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
            {playlist.isOfficial ? "Playlist officielle mAI" : "Playlist"}
          </span>
          {playlist.isPublic ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-medium text-success">
              <GlobeIcon className="size-3" />
              Partagée publiquement
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
              <LockIcon className="size-3" />
              Privée
            </span>
          )}
          {isPinned ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning">
              <PinIcon className="size-3" />
              Épinglée
            </span>
          ) : null}
        </div>

        {editingMeta && playlist.isOwner ? (
          <form className="space-y-2" onSubmit={onSaveMeta}>
            <input
              aria-label="Titre de la playlist"
              className="field-input w-full text-base font-semibold"
              maxLength={120}
              onChange={(e) => onEditTitleChange(e.target.value)}
              required
              type="text"
              value={editTitle}
            />
            <textarea
              aria-label="Description de la playlist"
              className="field-input w-full resize-none text-xs"
              maxLength={500}
              onChange={(e) => onEditDescriptionChange(e.target.value)}
              placeholder="Description facultative…"
              rows={2}
              value={editDescription}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy || !editTitle.trim()}
                size="sm"
                type="submit"
              >
                <CheckIcon className="mr-1 size-3.5" />
                Enregistrer
              </Button>
              <Button
                onClick={onCancelEditMeta}
                size="sm"
                type="button"
                variant="outline"
              >
                Annuler
              </Button>
            </div>
          </form>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                {playlist.title}
              </h1>
              {playlist.isOwner ? (
                <Button
                  aria-label="Modifier le titre et la description"
                  onClick={onStartEditMeta}
                  size="icon-sm"
                  title="Modifier le titre ou la description"
                  type="button"
                  variant="ghost"
                >
                  <PencilIcon className="size-3.5" />
                </Button>
              ) : null}
            </div>
            {playlist.description ? (
              <p className="text-sm text-muted-foreground">
                {playlist.description}
              </p>
            ) : null}
          </>
        )}

        <p className="text-xs text-muted-foreground">
          {playlist.trackCount} titre{playlist.trackCount > 1 ? "s" : ""} ·{" "}
          {formatMusicDuration(playlist.totalDurationSeconds)}
        </p>

        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            disabled={playlist.tracks.length === 0}
            onClick={() => onPlayQueue(playlist.tracks, 0)}
            size="sm"
            type="button"
          >
            <PlayIcon className="mr-1.5 size-3.5" />
            Lire
          </Button>
          <Button
            disabled={playlist.tracks.length < 2}
            onClick={() => {
              const shuffled = [...playlist.tracks].sort(
                () => Math.random() - 0.5
              );
              onPlayQueue(shuffled, 0);
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            <ShuffleIcon className="mr-1.5 size-3.5" />
            Aléatoire
          </Button>
          <Button
            disabled={playlist.tracks.length === 0}
            onClick={() => onEnqueueNextTracks(playlist.tracks)}
            size="sm"
            type="button"
            variant="outline"
          >
            <PlayIcon className="mr-1.5 size-3.5" />
            Lire ensuite
          </Button>
          <Button
            disabled={playlist.tracks.length === 0}
            onClick={() => onEnqueueTracks(playlist.tracks)}
            size="sm"
            type="button"
            variant="outline"
          >
            <ListPlusIcon className="mr-1.5 size-3.5" />
            Ajouter à la file
          </Button>
          <Button
            onClick={onCycleRepeatMode}
            size="sm"
            type="button"
            variant="outline"
          >
            <RepeatIcon className="mr-1.5 size-3.5" />
            Boucle :{" "}
            {repeatMode === "one"
              ? "1 titre"
              : repeatMode === "all"
                ? "Playlist"
                : "Non"}
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            onClick={onTogglePin}
            size="sm"
            type="button"
            variant={isPinned ? "secondary" : "outline"}
          >
            <PinIcon
              className={cn("mr-1.5 size-3.5", isPinned && "text-warning")}
            />
            {isPinned ? "Épinglée" : "Épingler"}
          </Button>
          <Button
            disabled={busy}
            onClick={onDuplicatePlaylist}
            size="sm"
            type="button"
            variant="outline"
          >
            <CopyIcon className="mr-1.5 size-3.5" />
            Dupliquer
          </Button>
          <Button
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent<MaiMusicAiPanelEventDetail>(
                  MAI_MUSIC_AI_PANEL_EVENT,
                  {
                    detail: {
                      mentionPlaylist: playlist,
                      open: true,
                    },
                  }
                )
              )
            }
            size="sm"
            type="button"
            variant="outline"
          >
            <SparklesIcon className="mr-1.5 size-3.5" />
            Ouvrir dans mAI (/)
          </Button>

          {playlist.isOwner ? (
            <>
              <Button
                onClick={onTogglePicker}
                size="sm"
                type="button"
                variant="outline"
              >
                <PlusIcon className="mr-1.5 size-3.5" />
                Ajouter des pistes
              </Button>

              {playlist.tracks.length >= 2 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      disabled={busy}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      <ArrowDownUpIcon className="mr-1.5 size-3.5" />
                      Trier l&apos;ordre
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56">
                    <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      Réorganiser définitivement
                    </DropdownMenuLabel>
                    <DropdownMenuItem
                      onSelect={() => onSortPlaylist("title_asc")}
                    >
                      Titre (A → Z)
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => onSortPlaylist("title_desc")}
                    >
                      Titre (Z → A)
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => onSortPlaylist("bpm_asc")}
                    >
                      BPM croissant
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => onSortPlaylist("bpm_desc")}
                    >
                      BPM décroissant
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => onSortPlaylist("duration_asc")}
                    >
                      Durée croissante
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => onSortPlaylist("duration_desc")}
                    >
                      Durée décroissante
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onSortPlaylist("genre")}>
                      Par genre
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => onSortPlaylist("reverse")}
                    >
                      Inverser l&apos;ordre
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => onSortPlaylist("shuffle")}
                    >
                      Mélanger aléatoirement
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}

              <Button
                disabled={busy}
                onClick={() =>
                  onPatchPlaylist(
                    { isPublic: !playlist.isPublic },
                    playlist.isPublic
                      ? "Partage public désactivé."
                      : "Lien de partage public activé."
                  )
                }
                size="sm"
                type="button"
                variant="outline"
              >
                <Share2Icon className="mr-1.5 size-3.5" />
                {playlist.isPublic ? "Rendre privée" : "Partager"}
              </Button>
              {playlist.isPublic && playlist.shareToken ? (
                <>
                  <Button
                    onClick={onCopyShareLink}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {copied ? (
                      <CheckIcon className="mr-1.5 size-3.5 text-success" />
                    ) : (
                      <CopyIcon className="mr-1.5 size-3.5" />
                    )}
                    Copier le lien
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      onPatchPlaylist(
                        { regenerateShareToken: true },
                        "Nouveau lien de partage généré."
                      )
                    }
                    size="sm"
                    title="Révoquer l'ancien lien public et en créer un nouveau"
                    type="button"
                    variant="outline"
                  >
                    <RefreshCwIcon className="size-3.5" />
                  </Button>
                </>
              ) : null}
              {playlist.isOfficial ? null : (
                <Button
                  disabled={busy}
                  onClick={onDeletePlaylist}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <Trash2Icon className="mr-1.5 size-3.5 text-destructive" />
                  Supprimer
                </Button>
              )}
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
