"use client";

import type React from "react";
import { useCallback, useMemo, useState } from "react";
import {
  filterMentionPlaylists,
  filterMentionTracks,
  filterSlashActions,
  type MusicMentionMode,
  type MusicSlashAction,
  type MusicSlashTab,
} from "@/components/music/music-ai-mention-menu";
import type { MusicPlaylistDTO, MusicTrackDTO } from "@/lib/music/types";

/**
 * Gestion des mentions `@piste` et commandes `/playlist` dans le composeur mAI Music.
 */
export function useMusicMentions({
  allCatalogTracks,
  allVisiblePlaylists,
  input,
  sendMessage,
  setInput,
  setMentionedPlaylists,
  setMentionedTracks,
  textareaRef,
}: {
  allCatalogTracks: MusicTrackDTO[];
  allVisiblePlaylists: MusicPlaylistDTO[];
  input: string;
  sendMessage: (rawText: string) => Promise<void>;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  setMentionedPlaylists: React.Dispatch<
    React.SetStateAction<MusicPlaylistDTO[]>
  >;
  setMentionedTracks: React.Dispatch<React.SetStateAction<MusicTrackDTO[]>>;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const [mentionMenu, setMentionMenu] = useState<{
    mode: MusicMentionMode;
    query: string;
    triggerStart: number | null;
  } | null>(null);
  const [slashTab, setSlashTab] = useState<MusicSlashTab>("playlists");
  const [mentionIndex, setMentionIndex] = useState(0);

  const detectMentionTrigger = useCallback(
    (value: string, cursorPos: number) => {
      const beforeCursor = value.slice(0, cursorPos);
      const match = /(?:^|[\s(])([@/])([^\n@/]*)$/.exec(beforeCursor);
      if (!match) {
        setMentionMenu((prev) => (prev?.triggerStart === null ? prev : null));
        return;
      }
      const symbol = match[1];
      const queryText = match[2] ?? "";
      if (queryText.includes("»") || queryText.length > 48) {
        setMentionMenu(null);
        return;
      }
      const triggerStart = beforeCursor.length - queryText.length - 1;
      const mode: MusicMentionMode = symbol === "@" ? "tracks" : "playlists";
      setMentionMenu({ mode, query: queryText, triggerStart });
      setMentionIndex(0);
    },
    []
  );

  const insertTokenReplacingTrigger = useCallback(
    (tokenText: string) => {
      const textarea = textareaRef.current;
      const triggerStart = mentionMenu?.triggerStart ?? null;
      if (triggerStart !== null && textarea) {
        const cursor = textarea.selectionStart ?? input.length;
        const before = input.slice(0, triggerStart);
        const after = input.slice(cursor);
        const nextValue = `${before}${tokenText} ${after.trimStart()}`;
        setInput(nextValue);
        const nextCaret = before.length + tokenText.length + 1;
        requestAnimationFrame(() => {
          textarea.focus();
          textarea.setSelectionRange(nextCaret, nextCaret);
        });
      } else {
        setInput((prev) => {
          const trimmed = prev.trimEnd();
          return trimmed ? `${trimmed} ${tokenText} ` : `${tokenText} `;
        });
        requestAnimationFrame(() => textareaRef.current?.focus());
      }
      setMentionMenu(null);
      setMentionIndex(0);
    },
    [input, mentionMenu?.triggerStart, setInput, textareaRef]
  );

  const handleSelectMentionTrack = useCallback(
    (track: MusicTrackDTO) => {
      setMentionedTracks((prev) =>
        prev.some((t) => t.id === track.id) ? prev : [...prev, track]
      );
      insertTokenReplacingTrigger(`@« ${track.title} »`);
    },
    [insertTokenReplacingTrigger, setMentionedTracks]
  );

  const handleSelectMentionPlaylist = useCallback(
    (playlist: MusicPlaylistDTO) => {
      setMentionedPlaylists((prev) =>
        prev.some((p) => p.id === playlist.id) ? prev : [...prev, playlist]
      );
      insertTokenReplacingTrigger(`/« ${playlist.title} »`);
    },
    [insertTokenReplacingTrigger, setMentionedPlaylists]
  );

  const handleSelectSlashAction = useCallback(
    (action: MusicSlashAction) => {
      setMentionMenu(null);
      setMentionIndex(0);
      if (action.autoSend) {
        void sendMessage(action.prompt);
        return;
      }
      const triggerStart = mentionMenu?.triggerStart ?? null;
      if (triggerStart === null) {
        setInput(action.prompt);
      } else {
        const before = input.slice(0, triggerStart).trimEnd();
        setInput(before ? `${before} ${action.prompt}` : action.prompt);
      }
      requestAnimationFrame(() => textareaRef.current?.focus());
    },
    [input, mentionMenu?.triggerStart, sendMessage, setInput, textareaRef]
  );

  const activeMentionCount = useMemo(() => {
    if (!mentionMenu) return 0;
    if (mentionMenu.mode === "tracks") {
      return filterMentionTracks(allCatalogTracks, mentionMenu.query).length;
    }
    if (slashTab === "playlists") {
      return filterMentionPlaylists(allVisiblePlaylists, mentionMenu.query)
        .length;
    }
    return filterSlashActions(mentionMenu.query).length;
  }, [allCatalogTracks, allVisiblePlaylists, mentionMenu, slashTab]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionMenu) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMentionMenu(null);
        return;
      }
      if (event.key === "ArrowDown" && activeMentionCount > 0) {
        event.preventDefault();
        setMentionIndex((i) => (i + 1) % activeMentionCount);
        return;
      }
      if (event.key === "ArrowUp" && activeMentionCount > 0) {
        event.preventDefault();
        setMentionIndex(
          (i) => (i - 1 + activeMentionCount) % activeMentionCount
        );
        return;
      }
      if (
        (event.key === "Enter" || event.key === "Tab") &&
        !event.shiftKey &&
        activeMentionCount > 0
      ) {
        event.preventDefault();
        if (mentionMenu.mode === "tracks") {
          const items = filterMentionTracks(
            allCatalogTracks,
            mentionMenu.query
          );
          if (items[mentionIndex]) {
            handleSelectMentionTrack(items[mentionIndex]);
          }
        } else if (slashTab === "playlists") {
          const items = filterMentionPlaylists(
            allVisiblePlaylists,
            mentionMenu.query
          );
          if (items[mentionIndex]) {
            handleSelectMentionPlaylist(items[mentionIndex]);
          }
        } else {
          const items = filterSlashActions(mentionMenu.query);
          if (items[mentionIndex]) {
            handleSelectSlashAction(items[mentionIndex]);
          }
        }
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage(input);
    }
  };

  return {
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
  };
}
