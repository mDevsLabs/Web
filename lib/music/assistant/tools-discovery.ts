import "server-only";

import { tool } from "ai";
import { z } from "zod";
import {
  getMusicHomeData,
  getMusicTrackDetail,
  getMusicUserPreferences,
  getPlaylistDetail,
  listUserFavoriteTracks,
  searchMusicTracks,
  setMusicTrackFavorite,
  upsertMusicUserPreferences,
} from "../queries";
import {
  labelForMood,
  MUSIC_HOME_SECTION_IDS,
  normalizeMusicMoodInput,
} from "../types";
import {
  addTracksToCollector,
  type CollectedAssistantState,
  pushUniqueAction,
} from "./context";

/**
 * Outils de découverte, favoris, statistiques d'écoute et personnalisation de
 * l'accueil mAI Music.
 */
export function createMusicDiscoveryTools(params: {
  collected: CollectedAssistantState;
  userId: string;
}) {
  const { collected, userId } = params;

  return {
    getListeningInsights: tool({
      description:
        "Renvoie les statistiques et habitudes d'écoute de l'utilisateur : titres favoris, genres et ambiances dominants, pistes les plus écoutées, écoutes récentes et nombre de playlists.",
      execute: async () => {
        const [home, favorites] = await Promise.all([
          getMusicHomeData(userId),
          listUserFavoriteTracks(userId),
        ]);
        const genreCounts = new Map<string, number>();
        const moodCounts = new Map<string, number>();
        const sample = [...home.recentlyPlayed, ...favorites];
        for (const track of sample) {
          genreCounts.set(track.genre, (genreCounts.get(track.genre) ?? 0) + 1);
          const moodKey = track.mood.toLowerCase();
          moodCounts.set(moodKey, (moodCounts.get(moodKey) ?? 0) + 1);
        }
        const topGenres = [...genreCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([genre, count]) => ({ count, genre }));
        const topMoods = [...moodCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([mood, count]) => ({
            count,
            label: labelForMood(mood),
            mood,
          }));
        addTracksToCollector(collected, [
          ...home.recentlyPlayed.slice(0, 4),
          ...favorites.slice(0, 4),
        ]);
        return {
          catalogTotalTracks: home.totalTracks,
          favoritesCount: favorites.length,
          officialPlaylistsCount: home.officialPlaylists.length,
          recentlyPlayed: home.recentlyPlayed.slice(0, 6).map((t) => ({
            genre: t.genre,
            id: t.id,
            title: t.title,
          })),
          topGenres,
          topMoods,
          topTracks: home.topTracks.slice(0, 6).map((t) => ({
            genre: t.genre,
            id: t.id,
            playCount: t.playCount,
            title: t.title,
          })),
          userPlaylistsCount: home.userPlaylists.length,
        };
      },
      inputSchema: z.object({}),
    }),

    manageFavorites: tool({
      description:
        "Liste les titres favoris (aimés) de l'utilisateur, ou ajoute/retire des pistes des favoris.",
      execute: async (input) => {
        if (input.action === "list") {
          const favs = await listUserFavoriteTracks(userId);
          addTracksToCollector(collected, favs.slice(0, 20));
          return {
            count: favs.length,
            tracks: favs.slice(0, 30).map((t) => ({
              bpm: t.bpm,
              genre: t.genre,
              id: t.id,
              mood: t.mood,
              title: t.title,
            })),
          };
        }

        const ids = [...new Set(input.trackIds ?? [])].slice(0, 20);
        if (ids.length === 0) {
          return { error: "Aucune piste fournie.", updated: 0 };
        }
        const favorite = input.action === "add";
        let updatedCount = 0;
        for (const trackId of ids) {
          const ok = await setMusicTrackFavorite({ favorite, trackId, userId });
          if (ok) {
            updatedCount += 1;
            collected.favoriteChanges.set(trackId, favorite);
          }
        }
        if (updatedCount > 0) {
          pushUniqueAction(
            collected,
            favorite
              ? `${updatedCount} favori${updatedCount > 1 ? "s" : ""} ajouté${updatedCount > 1 ? "s" : ""}`
              : `${updatedCount} favori${updatedCount > 1 ? "s" : ""} retiré${updatedCount > 1 ? "s" : ""}`
          );
        }
        return { favorite, updated: updatedCount };
      },
      inputSchema: z.object({
        action: z.enum(["list", "add", "remove"]),
        trackIds: z.array(z.string().uuid()).max(20).optional(),
      }),
    }),

    manageHomeAndPins: tool({
      description:
        "Personnalise l'accueil mAI Music et les playlists épinglées : épingler ou désépingler une playlist, afficher/masquer ou déplacer une section de l'accueil, ou modifier le tri par défaut du catalogue.",
      execute: async (input) => {
        const current = await getMusicUserPreferences(userId);
        let nextPinned = [...current.pinnedPlaylistIds];
        const nextSections = current.homeLayout.sections.map((s) => ({ ...s }));
        let nextSort = current.homeLayout.defaultCatalogSort;
        let changed = false;

        if (input.pinPlaylistId) {
          const detail = await getPlaylistDetail(input.pinPlaylistId, userId);
          if (!detail) {
            return {
              error: "Playlist introuvable ou inaccessible.",
              updated: false,
            };
          }
          if (!nextPinned.includes(input.pinPlaylistId)) {
            nextPinned = [input.pinPlaylistId, ...nextPinned].slice(0, 24);
          }
          changed = true;
          pushUniqueAction(collected, "Playlist épinglée");
        }

        if (input.unpinPlaylistId) {
          nextPinned = nextPinned.filter((id) => id !== input.unpinPlaylistId);
          changed = true;
          pushUniqueAction(collected, "Playlist désépinglée");
        }

        if (input.sectionId) {
          const idx = nextSections.findIndex((s) => s.id === input.sectionId);
          if (idx >= 0) {
            if (typeof input.sectionVisible === "boolean") {
              nextSections[idx].visible = input.sectionVisible;
              changed = true;
            }
            if (typeof input.sectionPosition === "number") {
              const [moved] = nextSections.splice(idx, 1);
              const targetIdx = Math.max(
                0,
                Math.min(nextSections.length, input.sectionPosition)
              );
              nextSections.splice(targetIdx, 0, moved);
              changed = true;
            }
            if (changed) {
              pushUniqueAction(collected, "Accueil organisé");
            }
          }
        }

        if (input.defaultCatalogSort) {
          nextSort = input.defaultCatalogSort;
          changed = true;
          pushUniqueAction(collected, "Tri catalogue mis à jour");
        }

        if (!changed) {
          return {
            error: "Aucune modification d'accueil ou d'épingle fournie.",
            updated: false,
          };
        }

        const saved = await upsertMusicUserPreferences({
          homeLayout: {
            defaultCatalogSort: nextSort,
            sections: nextSections,
          },
          pinnedPlaylistIds: nextPinned,
          userId,
        });
        collected.preferencesUpdated = true;

        return {
          defaultCatalogSort: saved.homeLayout.defaultCatalogSort,
          pinnedCount: saved.pinnedPlaylistIds.length,
          sections: saved.homeLayout.sections,
          updated: true,
        };
      },
      inputSchema: z.object({
        defaultCatalogSort: z
          .enum(["recent", "popular", "duration", "bpm"])
          .optional(),
        pinPlaylistId: z.string().uuid().optional(),
        sectionId: z.enum(MUSIC_HOME_SECTION_IDS).optional(),
        sectionPosition: z.number().int().min(0).max(10).optional(),
        sectionVisible: z.boolean().optional(),
        unpinPlaylistId: z.string().uuid().optional(),
      }),
    }),

    recommendMix: tool({
      description:
        "Construit une recommandation ou un mix d'écoute depuis une ambiance, un genre, une piste de référence ou l'historique d'écoute.",
      execute: async (input) => {
        if (input.seedTrackId) {
          const detail = await getMusicTrackDetail(input.seedTrackId, userId);
          if (detail) {
            const tracks = detail.similarMix.tracks.slice(0, input.limit);
            addTracksToCollector(collected, tracks);
            if (input.autoPlay && tracks.length > 0) {
              collected.autoPlayQueue = true;
              collected.playerCommands.push({
                action: "play_queue",
                startIndex: 0,
                tracks,
              });
              pushUniqueAction(collected, "Lecture lancée");
            }
            return {
              mixTitle: detail.similarMix.title,
              subtitle: detail.similarMix.subtitle,
              tracks: tracks.map((t) => ({
                bpm: t.bpm,
                genre: t.genre,
                id: t.id,
                mood: t.mood,
                title: t.title,
              })),
            };
          }
        }
        const home = await getMusicHomeData(userId);
        const normalizedMood = normalizeMusicMoodInput(input.mood);
        const matchingMix =
          (normalizedMood
            ? home.mixes.find((m) => m.mood?.toLowerCase() === normalizedMood)
            : undefined) ??
          (input.genre
            ? home.mixes.find(
                (m) => m.genre?.toLowerCase() === input.genre?.toLowerCase()
              )
            : undefined) ??
          home.mixes[0];

        const tracks = (matchingMix?.tracks ?? home.recentAdditions).slice(
          0,
          input.limit
        );
        addTracksToCollector(collected, tracks);
        if (input.autoPlay && tracks.length > 0) {
          collected.autoPlayQueue = true;
          collected.playerCommands.push({
            action: "play_queue",
            startIndex: 0,
            tracks,
          });
          pushUniqueAction(collected, "Lecture lancée");
        }
        return {
          mixTitle: matchingMix?.title ?? "Sélection mAI Music",
          subtitle: matchingMix?.subtitle ?? "Pistes recommandées pour vous",
          tracks: tracks.map((t) => ({
            bpm: t.bpm,
            genre: t.genre,
            id: t.id,
            mood: t.mood,
            title: t.title,
          })),
        };
      },
      inputSchema: z.object({
        autoPlay: z
          .boolean()
          .optional()
          .describe(
            "Mettre à true si l'utilisateur demande de lancer ou jouer ce mix tout de suite."
          ),
        genre: z.string().trim().max(64).optional(),
        limit: z.number().int().min(1).max(20).default(10),
        mood: z.string().trim().max(64).optional(),
        seedTrackId: z.string().uuid().optional(),
      }),
    }),

    searchCatalog: tool({
      description:
        "Recherche des pistes publiées dans le catalogue mAI Music par mots-clés, genre, ambiance, BPM ou tri.",
      execute: async (input) => {
        const normalizedMood = normalizeMusicMoodInput(input.mood);
        const tracks = await searchMusicTracks({
          genre: input.genre,
          limit: input.limit,
          maxBpm: input.maxBpm,
          minBpm: input.minBpm,
          mood: normalizedMood,
          query: input.query,
          sort: input.sort,
          userId,
        });
        addTracksToCollector(collected, tracks);
        return {
          count: tracks.length,
          tracks: tracks.map((t) => ({
            bpm: t.bpm,
            description: t.description,
            durationSeconds: t.durationSeconds,
            genre: t.genre,
            id: t.id,
            mood: t.mood,
            moodLabel: labelForMood(t.mood),
            playCount: t.playCount,
            tags: t.tags,
            title: t.title,
          })),
        };
      },
      inputSchema: z.object({
        genre: z.string().trim().max(64).optional(),
        limit: z.number().int().min(1).max(30).default(12),
        maxBpm: z.number().int().min(40).max(260).optional(),
        minBpm: z.number().int().min(40).max(260).optional(),
        mood: z.string().trim().max(64).optional(),
        query: z.string().trim().max(120).optional(),
        sort: z.enum(["recent", "popular", "title", "bpm"]).optional(),
      }),
    }),
  };
}
