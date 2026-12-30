"use client";

import {
  AtSignIcon,
  ListMusicIcon,
  MusicIcon,
  SquareSlashIcon,
  XIcon,
} from "@mdevs/icons";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { VoiceRecorderButton } from "@/components/chat/input/voice-recorder-button";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import { AiSendIcon, AiStopIcon } from "@/components/common/ai-action-icons";
import {
  MusicAiMentionMenu,
  type MusicMentionMode,
  type MusicSlashAction,
  type MusicSlashTab,
} from "@/components/music/music-ai-mention-menu";
import { Button } from "@/components/ui/button";
import { chatModels } from "@/lib/ai/models";
import type { MusicPlaylistDTO, MusicTrackDTO } from "@/lib/music/types";
import { cn } from "@/lib/utils";

/**
 * Compositeur du panneau mAI Music avec mentions `@` (titres) / `/` (playlists
 * et commandes), sélecteur de modèle unifié et dictée vocale.
 */
export function MusicAiComposer({
  activePlaylistId,
  allCatalogTracks,
  allVisiblePlaylists,
  currentTrackId,
  input,
  mentionedPlaylists,
  mentionedTracks,
  mentionIndex,
  mentionMenu,
  onChangeInput,
  onCloseMentionMenu,
  onKeyDown,
  onModelChange,
  onPlayPreview,
  onRemoveMentionPlaylist,
  onRemoveMentionTrack,
  onSelectSlashAction,
  onSelectMentionPlaylist,
  onSelectMentionTrack,
  onStop,
  onSubmit,
  onTabChange,
  onTogglePlaylistsMenu,
  onToggleTracksMenu,
  onUpdateMentionQuery,
  selectedModelId,
  sending,
  setInput,
  slashTab,
  textareaRef,
}: {
  activePlaylistId?: string;
  allCatalogTracks: MusicTrackDTO[];
  allVisiblePlaylists: MusicPlaylistDTO[];
  currentTrackId?: string;
  input: string;
  mentionedPlaylists: MusicPlaylistDTO[];
  mentionedTracks: MusicTrackDTO[];
  mentionIndex: number;
  mentionMenu: {
    mode: MusicMentionMode;
    query: string;
    triggerStart: number | null;
  } | null;
  onChangeInput: (value: string, cursorPos: number) => void;
  onCloseMentionMenu: () => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onModelChange: (modelId: string) => void;
  onPlayPreview: (track: MusicTrackDTO) => void;
  onRemoveMentionPlaylist: (id: string) => void;
  onRemoveMentionTrack: (id: string) => void;
  onSelectSlashAction: (action: MusicSlashAction) => void;
  onSelectMentionPlaylist: (playlist: MusicPlaylistDTO) => void;
  onSelectMentionTrack: (track: MusicTrackDTO) => void;
  onStop: () => void;
  onSubmit: (event: React.FormEvent) => void;
  onTabChange: (tab: MusicSlashTab) => void;
  onTogglePlaylistsMenu: () => void;
  onToggleTracksMenu: () => void;
  onUpdateMentionQuery: (query: string) => void;
  selectedModelId: string;
  sending: boolean;
  setInput: Dispatch<SetStateAction<string>>;
  slashTab: MusicSlashTab;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  return (
    <form
      className="relative space-y-2 border-t border-border/50 bg-background/60 p-3"
      onSubmit={onSubmit}
    >
      {mentionMenu ? (
        <MusicAiMentionMenu
          activePlaylistId={activePlaylistId}
          activeTab={slashTab}
          currentTrackId={currentTrackId}
          mode={mentionMenu.mode}
          onClose={onCloseMentionMenu}
          onPlayPreview={onPlayPreview}
          onQueryChange={onUpdateMentionQuery}
          onSelectAction={onSelectSlashAction}
          onSelectPlaylist={onSelectMentionPlaylist}
          onSelectTrack={onSelectMentionTrack}
          onTabChange={onTabChange}
          playlists={allVisiblePlaylists}
          query={mentionMenu.query}
          selectedIndex={mentionIndex}
          tracks={allCatalogTracks}
        />
      ) : null}

      {mentionedTracks.length > 0 || mentionedPlaylists.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {mentionedTracks.map((track) => (
            <span
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-info/30 bg-info/10 px-2 py-0.5 text-[10.5px] font-medium text-info"
              key={`ref-track-${track.id}`}
            >
              <MusicIcon className="size-2.5 shrink-0" />
              <span className="max-w-36 truncate">@{track.title}</span>
              <button
                aria-label={`Retirer la mention ${track.title}`}
                className="ml-0.5 cursor-pointer rounded-full p-0.5 hover:bg-info/20"
                onClick={() => onRemoveMentionTrack(track.id)}
                type="button"
              >
                <XIcon className="size-2.5" />
              </button>
            </span>
          ))}
          {mentionedPlaylists.map((playlist) => (
            <span
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[10.5px] font-medium text-success"
              key={`ref-playlist-${playlist.id}`}
            >
              <ListMusicIcon className="size-2.5 shrink-0" />
              <span className="max-w-36 truncate">/{playlist.title}</span>
              <button
                aria-label={`Retirer la mention ${playlist.title}`}
                className="ml-0.5 cursor-pointer rounded-full p-0.5 hover:bg-success/20"
                onClick={() => onRemoveMentionPlaylist(playlist.id)}
                type="button"
              >
                <XIcon className="size-2.5" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <textarea
        aria-label="Demander à mAI"
        className="field-input max-h-28 min-h-[46px] w-full resize-none py-2 text-xs leading-relaxed"
        disabled={sending}
        maxLength={2000}
        onChange={(e) => {
          const nextVal = e.target.value;
          onChangeInput(nextVal, e.target.selectionStart ?? nextVal.length);
        }}
        onKeyDown={onKeyDown}
        placeholder="Tapez @ pour un titre, / pour une playlist ou une action…"
        ref={textareaRef}
        rows={2}
        value={input}
      />

      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1">
          <Button
            aria-label="Mentionner un titre (@)"
            className={cn(
              "h-7 px-1.5 text-[11px]",
              mentionMenu?.mode === "tracks" && "bg-muted text-foreground"
            )}
            disabled={sending}
            onClick={onToggleTracksMenu}
            size="sm"
            title="Mentionner un titre (@)"
            type="button"
            variant="ghost"
          >
            <AtSignIcon className="size-3.5" />
          </Button>
          <Button
            aria-label="Mentionner une playlist ou commande (/)"
            className={cn(
              "h-7 px-1.5 text-[11px]",
              mentionMenu?.mode === "playlists" && "bg-muted text-foreground"
            )}
            disabled={sending}
            onClick={onTogglePlaylistsMenu}
            size="sm"
            title="Mentionner une playlist ou action (/)"
            type="button"
            variant="ghost"
          >
            <SquareSlashIcon className="size-3.5" />
          </Button>
          <ModelSelectorCompact
            fallbackModels={chatModels}
            onModelChange={onModelChange}
            placeholder="Modèle IA"
            selectedModelId={selectedModelId}
            side="top"
            source="chat"
            triggerClassName="h-7 max-w-[155px] sm:max-w-[175px]"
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
              className="size-8 rounded-full bg-foreground text-background hover:opacity-85"
              onClick={onStop}
              size="icon-sm"
              title="Arrêter"
              type="button"
            >
              <AiStopIcon className="size-3.5" />
            </Button>
          ) : (
            <Button
              aria-label="Envoyer à mAI"
              className="size-8 rounded-full"
              disabled={!input.trim()}
              size="icon-sm"
              type="submit"
            >
              <AiSendIcon className="size-4" />
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
