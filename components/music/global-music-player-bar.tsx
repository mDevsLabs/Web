"use client";

import {
  ChevronDownIcon,
  ChevronUpIcon,
  ClockIcon,
  HeartIcon,
  ListMusicIcon,
  Loader2Icon,
  Maximize2Icon,
  PauseIcon,
  PlayIcon,
  Repeat1Icon,
  RepeatIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  Trash2Icon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MusicArtwork } from "@/components/music/music-artwork";
import { MusicBrandLogo } from "@/components/music/music-brand-logo";
import { useMusicPlayer } from "@/components/music/music-player-provider";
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
  labelForMood,
  MUSIC_PLAYBACK_RATES,
} from "@/lib/music/types";
import { cn } from "@/lib/utils";

/**
 * Lecteur audio global persistant :
 * - Sur `/music*` : barre complète dockée en bas de l'écran ;
 * - Partout ailleurs dans la suite mAI (Chat, Agent, Vibe, Quizzly, Site) :
 *   mini-lecteur flottant compact et repliable en pilule discrète afin de
 *   pouvoir écouter de la musique en parallèle d'mAI sans jamais masquer le
 *   compositeur de chat.
 */
export function GlobalMusicPlayerBar() {
  const pathname = usePathname();
  const {
    animatedCovers,
    cancelSleepTimer,
    clearQueue,
    closePlayer,
    currentTime,
    currentTrack,
    cycleRepeatMode,
    duration,
    favoriteIds,
    isBuffering,
    isMinimized,
    isMuted,
    isPlaying,
    isShuffle,
    nextTrack,
    nowPlayingOpen,
    playbackRate,
    playQueue,
    previousTrack,
    queue,
    queueIndex,
    queueOpen,
    removeFromQueue,
    repeatMode,
    seek,
    setAnimatedCovers,
    setIsMinimized,
    setNowPlayingOpen,
    setPlaybackRate,
    setQueueOpen,
    setSleepEndOfTrack,
    setSleepTimerMinutes,
    setVolume,
    sleepTimerMode,
    sleepTimerRemainingSec,
    toggleFavorite,
    toggleMute,
    togglePlay,
    toggleShuffle,
    volume,
  } = useMusicPlayer();

  if (!currentTrack) {
    return null;
  }

  const isMusicRoute = Boolean(pathname?.startsWith("/music"));
  const isFavorite = favoriteIds.has(currentTrack.id);
  const progressPct =
    duration > 0
      ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
      : 0;

  const repeatLabel =
    repeatMode === "one"
      ? "Boucle sur la piste active"
      : repeatMode === "all"
        ? "Boucle sur la file active"
        : "Boucle désactivée";

  // Mode réduit en pilule flottante (particulièrement pratique en parallèle du Chat)
  if (!isMusicRoute && isMinimized) {
    return (
      <div
        aria-label="Mini-lecteur mAI Music"
        className="fixed right-4 bottom-4 z-50 flex items-center gap-2 rounded-full border border-border/70 bg-card/95 py-1.5 pr-2 pl-1.5 shadow-lg backdrop-blur-md"
      >
        <button
          aria-label={isPlaying ? "Mettre en pause" : "Reprendre la lecture"}
          className="relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform hover:scale-105"
          onClick={togglePlay}
          type="button"
        >
          {isBuffering ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : isPlaying ? (
            <PauseIcon className="size-3.5" />
          ) : (
            <PlayIcon className="size-3.5 translate-x-0.5" />
          )}
        </button>
        <button
          className="flex max-w-36 cursor-pointer flex-col text-left"
          onClick={() => setIsMinimized(false)}
          title="Déplier le lecteur"
          type="button"
        >
          <span className="truncate text-xs font-semibold text-foreground">
            {currentTrack.title}
          </span>
          <span className="truncate text-[10px] text-muted-foreground">
            {currentTrack.artist}
          </span>
        </button>
        <Button
          aria-label="Déplier le lecteur"
          onClick={() => setIsMinimized(false)}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <ChevronUpIcon className="size-3.5" />
        </Button>
      </div>
    );
  }

  // Panneau de file d'attente réutilisable
  const queuePopover = queueOpen ? (
    <div className="mb-2 max-h-72 overflow-hidden rounded-2xl border border-border/70 bg-card/95 shadow-xl backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-border/50 px-3 py-2 text-xs">
        <span className="font-semibold text-foreground">
          File d&apos;attente ({queue.length})
        </span>
        <div className="flex items-center gap-1.5">
          {queue.length > 1 ? (
            <button
              className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
              onClick={clearQueue}
              type="button"
            >
              Vider
            </button>
          ) : null}
          <Button
            aria-label="Fermer la file d'attente"
            onClick={() => setQueueOpen(false)}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      </div>
      <ul className="max-h-56 divide-y divide-border/40 overflow-y-auto p-1.5 text-xs">
        {queue.map((item, idx) => {
          const isCurrent = idx === queueIndex;
          return (
            <li
              className={cn(
                "flex items-center justify-between gap-2 rounded-lg px-2 py-1.5",
                isCurrent ? "bg-muted/80 font-medium" : "hover:bg-muted/40"
              )}
              key={`${item.id}-${idx}`}
            >
              <button
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                onClick={() => playQueue(queue, idx)}
                type="button"
              >
                <MusicArtwork
                  alt={item.title}
                  className="size-7 shrink-0 rounded-md"
                  iconClassName="size-3.5"
                  src={item.coverSrc}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-foreground">{item.title}</p>
                  <p className="truncate text-[10.5px] text-muted-foreground">
                    {item.artist}
                  </p>
                </div>
              </button>
              <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
                {formatMusicDuration(item.durationSeconds)}
              </span>
              {isCurrent ? null : (
                <button
                  aria-label="Retirer de la file"
                  className="cursor-pointer p-1 text-muted-foreground hover:text-destructive"
                  onClick={() => removeFromQueue(idx)}
                  type="button"
                >
                  <Trash2Icon className="size-3" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  ) : null;

  // Hors `/music` : carte flottante compacte en bas à droite
  if (!isMusicRoute) {
    return (
      <div
        aria-label="Lecteur mAI Music"
        className="fixed right-4 bottom-4 z-50 w-[330px] max-w-[calc(100vw-2rem)]"
      >
        {queuePopover}
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card/95 shadow-xl backdrop-blur-md">
          <div className="h-1 w-full bg-muted">
            <div
              className="h-full bg-primary transition-[width] duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="space-y-2 p-3">
            <div className="flex items-center gap-2.5">
              <MusicArtwork
                alt={currentTrack.title}
                animate={animatedCovers}
                className="size-10 shrink-0 rounded-lg"
                gifSrc={currentTrack.coverGifSrc}
                src={currentTrack.coverSrc}
              />
              <div className="min-w-0 flex-1">
                <Link
                  className="block truncate text-xs font-semibold text-foreground hover:underline"
                  href="/music"
                >
                  {currentTrack.title}
                </Link>
                <p className="truncate text-[11px] text-muted-foreground">
                  {currentTrack.artist} · {currentTrack.genre}
                </p>
              </div>
              <Button
                aria-label="Réduire le lecteur"
                onClick={() => setIsMinimized(true)}
                size="icon-sm"
                title="Réduire en pilule"
                type="button"
                variant="ghost"
              >
                <ChevronDownIcon className="size-3.5" />
              </Button>
              <Button
                aria-label="Arrêter et fermer le lecteur"
                onClick={closePlayer}
                size="icon-sm"
                title="Fermer le lecteur"
                type="button"
                variant="ghost"
              >
                <XIcon className="size-3.5" />
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <span className="w-8 font-mono text-[10px] text-muted-foreground">
                {formatMusicDuration(currentTime)}
              </span>
              <input
                aria-label="Position de lecture"
                className="h-1 flex-1 cursor-pointer accent-primary"
                max={duration || 1}
                min={0}
                onChange={(e) => seek(Number(e.target.value))}
                step={0.5}
                type="range"
                value={Math.min(currentTime, duration || 1)}
              />
              <span className="w-8 text-right font-mono text-[10px] text-muted-foreground">
                {formatMusicDuration(duration)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-0.5">
                <Button
                  aria-label="Lecture aléatoire"
                  className={cn(isShuffle && "text-info")}
                  onClick={toggleShuffle}
                  size="icon-sm"
                  title="Aléatoire"
                  type="button"
                  variant="ghost"
                >
                  <ShuffleIcon className="size-3.5" />
                </Button>
                <Button
                  aria-label={repeatLabel}
                  className={cn(repeatMode !== "off" && "text-info")}
                  onClick={cycleRepeatMode}
                  size="icon-sm"
                  title={repeatLabel}
                  type="button"
                  variant="ghost"
                >
                  {repeatMode === "one" ? (
                    <Repeat1Icon className="size-3.5" />
                  ) : (
                    <RepeatIcon className="size-3.5" />
                  )}
                </Button>
              </div>

              <div className="flex items-center gap-1">
                <Button
                  aria-label="Piste précédente"
                  onClick={previousTrack}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <SkipBackIcon className="size-3.5" />
                </Button>
                <button
                  aria-label={isPlaying ? "Pause" : "Lecture"}
                  className="flex size-8 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform hover:scale-105"
                  onClick={togglePlay}
                  type="button"
                >
                  {isBuffering ? (
                    <Loader2Icon className="size-4 animate-spin" />
                  ) : isPlaying ? (
                    <PauseIcon className="size-4" />
                  ) : (
                    <PlayIcon className="size-4 translate-x-0.5" />
                  )}
                </button>
                <Button
                  aria-label="Piste suivante"
                  onClick={nextTrack}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <SkipForwardIcon className="size-3.5" />
                </Button>
              </div>

              <div className="flex items-center gap-0.5">
                <Button
                  aria-label={
                    isFavorite ? "Retirer des favoris" : "Ajouter aux favoris"
                  }
                  className={cn(isFavorite && "text-destructive")}
                  onClick={() => void toggleFavorite(currentTrack.id)}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <HeartIcon
                    className={cn("size-3.5", isFavorite && "fill-current")}
                  />
                </Button>
                <Button
                  aria-label="Afficher la file d'attente"
                  className={cn(queueOpen && "text-info")}
                  onClick={() => setQueueOpen(!queueOpen)}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <ListMusicIcon className="size-3.5" />
                </Button>
                <Link
                  aria-label="Ouvrir mAI Music"
                  className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                  href="/music"
                  title="Ouvrir mAI Music"
                >
                  <MusicBrandLogo
                    className="size-4 rounded-sm"
                    iconClassName="size-3"
                  />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Sur `/music*` : barre complète dockée en bas
  return (
    <div
      aria-label="Lecteur principal mAI Music"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border/60 bg-card/95 px-3 py-2.5 pb-[calc(env(safe-area-inset-bottom)+0.625rem)] shadow-lg backdrop-blur-md md:px-6"
    >
      {nowPlayingOpen ? (
        <div className="mx-auto mb-3 max-w-2xl overflow-hidden rounded-2xl border border-border/70 bg-card/98 p-4 shadow-2xl backdrop-blur-md">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <MusicArtwork
              alt={currentTrack.title}
              animate={animatedCovers}
              className="size-44 shrink-0 self-center rounded-2xl shadow-lg sm:size-48"
              gifSrc={currentTrack.coverGifSrc}
              iconClassName="size-12"
              priority
              showGifBadge
              src={currentTrack.coverSrc}
            />
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    En cours de lecture
                  </p>
                  <h3 className="truncate text-lg font-bold text-foreground">
                    {currentTrack.title}
                  </h3>
                  <p className="truncate text-xs text-muted-foreground">
                    {currentTrack.artist}
                    {currentTrack.album ? ` · ${currentTrack.album}` : ""}
                  </p>
                </div>
                <Button
                  aria-label="Fermer la vue en cours de lecture"
                  onClick={() => setNowPlayingOpen(false)}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <XIcon className="size-4" />
                </Button>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="chip" data-static="true">
                  {currentTrack.genre}
                </span>
                <span className="chip" data-static="true">
                  {labelForMood(currentTrack.mood)}
                </span>
                {currentTrack.bpm ? (
                  <span className="chip" data-static="true">
                    {currentTrack.bpm} BPM
                  </span>
                ) : null}
                {currentTrack.coverGifSrc ? (
                  <span className="chip text-info" data-static="true">
                    <SparklesIcon className="size-3" />
                    Pochette GIF
                  </span>
                ) : null}
              </div>
              {currentTrack.description ? (
                <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                  {currentTrack.description}
                </p>
              ) : null}
              {currentTrack.tags.length > 0 ? (
                <div className="flex flex-wrap gap-1 text-[10.5px] text-muted-foreground">
                  {currentTrack.tags.slice(0, 8).map((tag) => (
                    <span
                      className="rounded-md bg-muted/60 px-1.5 py-0.5"
                      key={tag}
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              ) : null}
              <p className="text-[10.5px] text-muted-foreground">
                Raccourcis : Espace lecture/pause · ←/→ ±10 s · M muet · S
                aléatoire · R boucle
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {queueOpen ? (
        <div className="mx-auto mb-2 max-w-md md:mr-0">{queuePopover}</div>
      ) : null}

      <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-3 md:grid-cols-[1fr_1.5fr_1fr]">
        {/* Piste en cours */}
        <div className="flex min-w-0 items-center gap-3">
          <button
            aria-label="Afficher la pochette et les détails"
            className="shrink-0 cursor-pointer rounded-lg transition-transform hover:scale-105"
            onClick={() => setNowPlayingOpen(!nowPlayingOpen)}
            title="Vue détaillée (pochette GIF & infos)"
            type="button"
          >
            <MusicArtwork
              alt={currentTrack.title}
              animate={animatedCovers}
              className="size-11 rounded-lg"
              gifSrc={currentTrack.coverGifSrc}
              src={currentTrack.coverSrc}
            />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-foreground">
              {currentTrack.title}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {currentTrack.artist} · {currentTrack.genre}
            </p>
          </div>
          <Button
            aria-label={
              isFavorite ? "Retirer des favoris" : "Ajouter aux favoris"
            }
            className={cn(isFavorite && "text-destructive")}
            onClick={() => void toggleFavorite(currentTrack.id)}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <HeartIcon className={cn("size-4", isFavorite && "fill-current")} />
          </Button>
        </div>

        {/* Contrôles centraux + barre de temps */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-2">
            <Button
              aria-label="Lecture aléatoire"
              className={cn(isShuffle && "text-info")}
              onClick={toggleShuffle}
              size="icon-sm"
              title="Aléatoire"
              type="button"
              variant="ghost"
            >
              <ShuffleIcon className="size-4" />
            </Button>
            <Button
              aria-label="Piste précédente"
              onClick={previousTrack}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <SkipBackIcon className="size-4" />
            </Button>
            <button
              aria-label={isPlaying ? "Pause" : "Lecture"}
              className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform hover:scale-105"
              onClick={togglePlay}
              type="button"
            >
              {isBuffering ? (
                <Loader2Icon className="size-4 animate-spin" />
              ) : isPlaying ? (
                <PauseIcon className="size-4" />
              ) : (
                <PlayIcon className="size-4 translate-x-0.5" />
              )}
            </button>
            <Button
              aria-label="Piste suivante"
              onClick={nextTrack}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <SkipForwardIcon className="size-4" />
            </Button>
            <Button
              aria-label={repeatLabel}
              className={cn(repeatMode !== "off" && "text-info")}
              onClick={cycleRepeatMode}
              size="icon-sm"
              title={repeatLabel}
              type="button"
              variant="ghost"
            >
              {repeatMode === "one" ? (
                <Repeat1Icon className="size-4" />
              ) : (
                <RepeatIcon className="size-4" />
              )}
            </Button>
          </div>
          <div className="flex w-full max-w-lg items-center gap-2">
            <span className="w-10 text-right font-mono text-[11px] text-muted-foreground">
              {formatMusicDuration(currentTime)}
            </span>
            <input
              aria-label="Progression de la piste"
              className="h-1 flex-1 cursor-pointer accent-primary"
              max={duration || 1}
              min={0}
              onChange={(e) => seek(Number(e.target.value))}
              step={0.5}
              type="range"
              value={Math.min(currentTime, duration || 1)}
            />
            <span className="w-10 font-mono text-[11px] text-muted-foreground">
              {formatMusicDuration(duration)}
            </span>
          </div>
        </div>

        {/* Options, volume & file */}
        <div className="hidden items-center justify-end gap-1.5 md:flex">
          {sleepTimerMode === "off" ? null : (
            <button
              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-info/15 px-2 py-0.5 font-mono text-[10.5px] font-medium text-info hover:bg-info/25"
              onClick={cancelSleepTimer}
              title="Cliquer pour annuler la minuterie de veille"
              type="button"
            >
              <ClockIcon className="size-3" />
              {sleepTimerMode === "end_of_track"
                ? "Fin piste"
                : formatMusicDuration(sleepTimerRemainingSec)}
            </button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                aria-label="Options de lecture (vitesse, veille, GIF)"
                className={cn(
                  (playbackRate !== 1 || sleepTimerMode !== "off") &&
                    "text-info"
                )}
                size="icon-sm"
                title="Options de lecture"
                type="button"
                variant="ghost"
              >
                <SlidersHorizontalIcon className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Vitesse de lecture ({playbackRate}×)
              </DropdownMenuLabel>
              <div className="grid grid-cols-4 gap-1 px-2 pb-1.5">
                {MUSIC_PLAYBACK_RATES.map((rate) => (
                  <button
                    className={cn(
                      "cursor-pointer rounded-md py-1 text-center font-mono text-xs transition-colors",
                      playbackRate === rate
                        ? "bg-primary font-semibold text-primary-foreground"
                        : "bg-muted/60 text-foreground hover:bg-muted"
                    )}
                    key={rate}
                    onClick={() => setPlaybackRate(rate)}
                    type="button"
                  >
                    {rate}×
                  </button>
                ))}
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Minuterie de veille
              </DropdownMenuLabel>
              {[15, 30, 45, 60].map((min) => (
                <DropdownMenuItem
                  key={min}
                  onSelect={() => setSleepTimerMinutes(min)}
                >
                  <ClockIcon className="mr-2 size-3.5" />
                  Arrêter dans {min} min
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={setSleepEndOfTrack}>
                <ClockIcon className="mr-2 size-3.5" />
                Arrêter à la fin de la piste
              </DropdownMenuItem>
              {sleepTimerMode === "off" ? null : (
                <DropdownMenuItem
                  className="text-destructive"
                  onSelect={cancelSleepTimer}
                >
                  <XIcon className="mr-2 size-3.5" />
                  Annuler la minuterie
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => setAnimatedCovers(!animatedCovers)}
              >
                <SparklesIcon className="mr-2 size-3.5" />
                Pochettes GIF : {animatedCovers ? "Activées" : "Désactivées"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            aria-label="Vue en cours de lecture"
            className={cn(nowPlayingOpen && "text-info")}
            onClick={() => setNowPlayingOpen(!nowPlayingOpen)}
            size="icon-sm"
            title="Vue détaillée"
            type="button"
            variant="ghost"
          >
            <Maximize2Icon className="size-4" />
          </Button>
          <Button
            aria-label="Afficher la file d'attente"
            className={cn(queueOpen && "text-info")}
            onClick={() => setQueueOpen(!queueOpen)}
            size="icon-sm"
            title="File d'attente"
            type="button"
            variant="ghost"
          >
            <ListMusicIcon className="size-4" />
          </Button>
          <Button
            aria-label={isMuted ? "Réactiver le son" : "Couper le son"}
            onClick={toggleMute}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            {isMuted || volume === 0 ? (
              <VolumeXIcon className="size-4" />
            ) : (
              <Volume2Icon className="size-4" />
            )}
          </Button>
          <input
            aria-label="Volume"
            className="h-1 w-24 cursor-pointer accent-primary"
            max={1}
            min={0}
            onChange={(e) => setVolume(Number(e.target.value))}
            step={0.02}
            type="range"
            value={isMuted ? 0 : volume}
          />
        </div>
      </div>
    </div>
  );
}
