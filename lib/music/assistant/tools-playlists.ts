import "server-only";

import { tool } from "ai";
import { z } from "zod";
import {
  createUserPlaylist,
  deleteUserPlaylist,
  getMusicHomeData,
  getPlaylistDetail,
  listUserFavoriteTracks,
  listVisiblePlaylists,
  searchMusicTracks,
  transferPlaylistTracks,
  updateUserPlaylist,
} from "../queries";
import { normalizeMusicMoodInput } from "../types";
import {
  addTracksToCollector,
  type CollectedAssistantState,
  pushUniqueAction,
} from "./context";

/**
 * Outils de gestion complète des playlists personnelles et de consultation des
 * playlists officielles de mAI Music.
 */
export function createMusicPlaylistTools(params: {
  collected: CollectedAssistantState;
  userId: string;
}) {
  const { collected, userId } = params;

  return {
    createPlaylist: tool({
      description:
        "Crée une nouvelle playlist personnelle dans mAI Music avec une sélection de pistes réelles du catalogue, ou depuis `source` (« favorites », « recent », « top »).",
      execute: async (input) => {
        const normalizedMood = normalizeMusicMoodInput(input.mood);
        let trackIds = [...(input.trackIds ?? [])];

        if (trackIds.length === 0 && input.source === "favorites") {
          const favs = await listUserFavoriteTracks(userId);
          trackIds = favs.slice(0, input.limit).map((t) => t.id);
        } else if (
          trackIds.length === 0 &&
          (input.source === "recent" || input.source === "top")
        ) {
          const home = await getMusicHomeData(userId);
          const list =
            input.source === "recent"
              ? home.recentlyPlayed.length > 0
                ? home.recentlyPlayed
                : home.recentAdditions
              : home.topTracks;
          trackIds = list.slice(0, input.limit).map((t) => t.id);
        } else if (
          trackIds.length === 0 &&
          (input.query ||
            normalizedMood ||
            input.genre ||
            input.minBpm !== undefined ||
            input.maxBpm !== undefined)
        ) {
          const matched = await searchMusicTracks({
            genre: input.genre,
            limit: input.limit,
            maxBpm: input.maxBpm,
            minBpm: input.minBpm,
            mood: normalizedMood,
            query: input.query,
            userId,
          });
          trackIds = matched.map((t) => t.id);
        }

        const created = await createUserPlaylist({
          description: input.description ?? null,
          isPublic: Boolean(input.isPublic),
          title: input.title,
          trackIds,
          userId,
        });
        collected.playlists.set(created.id, {
          kind: "created",
          playlist: created,
        });
        addTracksToCollector(collected, created.tracks);
        pushUniqueAction(collected, "Playlist créée");
        if (input.autoPlay && created.tracks.length > 0) {
          collected.autoPlayQueue = true;
          collected.playerCommands.push({
            action: "play_queue",
            startIndex: 0,
            tracks: created.tracks,
          });
          pushUniqueAction(collected, "Lecture lancée");
        }
        return {
          created: true,
          isPublic: created.isPublic,
          playlistId: created.id,
          sharePath: created.shareToken
            ? `/music/share/${created.shareToken}`
            : null,
          title: created.title,
          trackCount: created.trackCount,
          tracks: created.tracks.map((t) => ({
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
            "Mettre à true si l'utilisateur demande aussi de lancer l'écoute immédiatement."
          ),
        description: z.string().trim().max(400).optional(),
        genre: z.string().trim().max(64).optional(),
        isPublic: z
          .boolean()
          .optional()
          .describe(
            "Mettre à true uniquement si l'utilisateur souhaite un lien de partage public."
          ),
        limit: z.number().int().min(1).max(30).default(10),
        maxBpm: z.number().int().min(40).max(260).optional(),
        minBpm: z.number().int().min(40).max(260).optional(),
        mood: z.string().trim().max(64).optional(),
        query: z.string().trim().max(120).optional(),
        source: z.enum(["favorites", "recent", "top"]).optional(),
        title: z.string().trim().min(1).max(120),
        trackIds: z.array(z.string().uuid()).max(50).optional(),
      }),
    }),

    deletePlaylist: tool({
      description:
        "Supprime définitivement une playlist personnelle appartenant à l'utilisateur (refuse les playlists officielles). N'utiliser que sur demande explicite.",
      execute: async ({ playlistId }) => {
        const deleted = await deleteUserPlaylist(playlistId, userId);
        if (!deleted) {
          return {
            deleted: false,
            error:
              "Impossible de supprimer cette playlist (introuvable, officielle ou appartenant à un autre compte).",
          };
        }
        collected.deletedPlaylistIds.add(playlistId);
        collected.playlists.delete(playlistId);
        pushUniqueAction(collected, "Playlist supprimée");
        return { deleted: true, playlistId };
      },
      inputSchema: z.object({
        playlistId: z.string().uuid(),
      }),
    }),

    duplicatePlaylist: tool({
      description:
        "Duplique une playlist visible (officielle ou personnelle) dans la bibliothèque personnelle de l'utilisateur.",
      execute: async ({ isPublic, newTitle, playlistId }) => {
        const source = await getPlaylistDetail(playlistId, userId);
        if (!source) {
          return {
            duplicated: false,
            error: "Playlist source introuvable ou inaccessible.",
          };
        }
        const created = await createUserPlaylist({
          description: source.description,
          isPublic: Boolean(isPublic),
          title: (newTitle?.trim() || `${source.title} (copie)`).slice(0, 120),
          trackIds: source.tracks.map((t) => t.id),
          userId,
        });
        collected.playlists.set(created.id, {
          kind: "duplicated",
          playlist: created,
        });
        addTracksToCollector(collected, created.tracks);
        pushUniqueAction(collected, "Playlist dupliquée");
        return {
          duplicated: true,
          isPublic: created.isPublic,
          playlistId: created.id,
          sharePath: created.shareToken
            ? `/music/share/${created.shareToken}`
            : null,
          title: created.title,
          trackCount: created.trackCount,
        };
      },
      inputSchema: z.object({
        isPublic: z.boolean().optional(),
        newTitle: z.string().trim().max(120).optional(),
        playlistId: z.string().uuid(),
      }),
    }),

    getPlaylist: tool({
      description:
        "Consulte le détail et les pistes d'une playlist (personnelle ou officielle).",
      execute: async ({ playlistId }) => {
        const detail = await getPlaylistDetail(playlistId, userId);
        if (!detail) {
          return {
            error: "Playlist introuvable ou inaccessible.",
            found: false,
          };
        }
        addTracksToCollector(collected, detail.tracks);
        return {
          description: detail.description,
          found: true,
          id: detail.id,
          isOwner: detail.isOwner,
          isPublic: detail.isPublic,
          title: detail.title,
          trackCount: detail.trackCount,
          tracks: detail.tracks.map((t) => ({
            bpm: t.bpm,
            genre: t.genre,
            id: t.id,
            mood: t.mood,
            title: t.title,
          })),
        };
      },
      inputSchema: z.object({
        playlistId: z.string().uuid(),
      }),
    }),

    listPlaylists: tool({
      description:
        "Liste toutes les playlists visibles par l'utilisateur (ses playlists personnelles et les playlists officielles mAI).",
      execute: async () => {
        const playlists = await listVisiblePlaylists(userId);
        return {
          count: playlists.length,
          playlists: playlists.slice(0, 40).map((p) => ({
            description: p.description,
            id: p.id,
            isOfficial: p.isOfficial,
            isOwner: p.isOwner,
            isPublic: p.isPublic,
            title: p.title,
            trackCount: p.trackCount,
          })),
        };
      },
      inputSchema: z.object({}),
    }),

    reorderPlaylist: tool({
      description:
        "Réorganise automatiquement les pistes d'une playlist personnelle (par BPM croissant/décroissant, ordre alphabétique, inversé ou aléatoire).",
      execute: async ({ playlistId, strategy }) => {
        const detail = await getPlaylistDetail(playlistId, userId);
        if (!detail?.isOwner) {
          return {
            error: "Playlist introuvable ou vous n'en êtes pas propriétaire.",
            reordered: false,
          };
        }
        const sorted = [...detail.tracks];
        switch (strategy) {
          case "bpm_asc":
            sorted.sort((a, b) => (a.bpm ?? 999) - (b.bpm ?? 999));
            break;
          case "bpm_desc":
            sorted.sort((a, b) => (b.bpm ?? 0) - (a.bpm ?? 0));
            break;
          case "title":
            sorted.sort((a, b) => a.title.localeCompare(b.title, "fr"));
            break;
          case "reverse":
            sorted.reverse();
            break;
          case "shuffle":
            for (let i = sorted.length - 1; i > 0; i -= 1) {
              const j = Math.floor(Math.random() * (i + 1));
              [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
            }
            break;
        }
        const updated = await updateUserPlaylist({
          orderedTrackIds: sorted.map((t) => t.id),
          playlistId,
          userId,
        });
        if (!updated) {
          return { error: "Impossible de réorganiser.", reordered: false };
        }
        const existingAction = collected.playlists.get(updated.id);
        collected.playlists.set(updated.id, {
          kind: existingAction?.kind ?? "updated",
          playlist: updated,
        });
        addTracksToCollector(collected, updated.tracks);
        pushUniqueAction(collected, "Playlist réorganisée");
        return {
          playlistId: updated.id,
          reordered: true,
          strategy,
          title: updated.title,
          trackCount: updated.trackCount,
        };
      },
      inputSchema: z.object({
        playlistId: z.string().uuid(),
        strategy: z.enum([
          "bpm_asc",
          "bpm_desc",
          "title",
          "reverse",
          "shuffle",
        ]),
      }),
    }),

    transferTracks: tool({
      description:
        "Déplace (`move`) ou copie (`copy`) une ou plusieurs pistes d'une playlist source vers une playlist personnelle cible.",
      execute: async (input) => {
        const result = await transferPlaylistTracks({
          mode: input.mode,
          sourcePlaylistId: input.sourcePlaylistId,
          targetPlaylistId: input.targetPlaylistId,
          trackIds: input.trackIds,
          userId,
        });
        if (!result) {
          return {
            error:
              "Transfert impossible (vérifiez les playlists source/cible, vos droits et les pistes indiquées).",
            transferred: false,
          };
        }
        collected.playlists.set(result.targetPlaylist.id, {
          kind: "updated",
          playlist: result.targetPlaylist,
        });
        if (result.sourcePlaylist && input.mode === "move") {
          collected.playlists.set(result.sourcePlaylist.id, {
            kind: "updated",
            playlist: result.sourcePlaylist,
          });
        }
        addTracksToCollector(collected, result.targetPlaylist.tracks);
        pushUniqueAction(
          collected,
          input.mode === "move" ? "Pistes déplacées" : "Pistes copiées"
        );
        return {
          mode: input.mode,
          targetPlaylistId: result.targetPlaylist.id,
          targetTitle: result.targetPlaylist.title,
          targetTrackCount: result.targetPlaylist.trackCount,
          transferred: true,
        };
      },
      inputSchema: z.object({
        mode: z.enum(["copy", "move"]),
        sourcePlaylistId: z.string().uuid(),
        targetPlaylistId: z.string().uuid(),
        trackIds: z.array(z.string().uuid()).min(1).max(50),
      }),
    }),

    updatePlaylist: tool({
      description:
        "Modifie une playlist appartenant à l'utilisateur : ajout/retrait de pistes, changement de titre, description ou activation du partage public.",
      execute: async (input) => {
        const updated = await updateUserPlaylist({
          addTrackIds: input.addTrackIds,
          description: input.description,
          isPublic: input.isPublic,
          playlistId: input.playlistId,
          regenerateShareToken: input.regenerateShareToken,
          removeTrackIds: input.removeTrackIds,
          title: input.title,
          userId,
        });
        if (!updated) {
          return {
            error:
              "Impossible de modifier cette playlist (introuvable ou vous n'en êtes pas propriétaire).",
            updated: false,
          };
        }
        const existingAction = collected.playlists.get(updated.id);
        collected.playlists.set(updated.id, {
          kind: existingAction?.kind ?? "updated",
          playlist: updated,
        });
        addTracksToCollector(collected, updated.tracks);
        pushUniqueAction(collected, "Playlist mise à jour");
        return {
          isPublic: updated.isPublic,
          playlistId: updated.id,
          sharePath: updated.shareToken
            ? `/music/share/${updated.shareToken}`
            : null,
          title: updated.title,
          trackCount: updated.trackCount,
          updated: true,
        };
      },
      inputSchema: z.object({
        addTrackIds: z.array(z.string().uuid()).max(50).optional(),
        description: z.string().trim().max(400).nullable().optional(),
        isPublic: z.boolean().optional(),
        playlistId: z.string().uuid(),
        regenerateShareToken: z.boolean().optional(),
        removeTrackIds: z.array(z.string().uuid()).max(50).optional(),
        title: z.string().trim().min(1).max(120).optional(),
      }),
    }),
  };
}
