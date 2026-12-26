import "server-only";

import { generateText, type ModelMessage, stepCountIs, tool } from "ai";
import { z } from "zod";
import type { ChatModel } from "@/lib/ai/models";
import { getLanguageModel } from "@/lib/ai/providers";
import { getModelCapabilitiesFor } from "@/lib/ai/registry";
import { resolveReasoningEffort } from "@/lib/ai/registry/capabilities";
import { resolveReasoningProviderOptions } from "@/lib/ai/registry/reasoning";
import {
  createUserPlaylist,
  deleteUserPlaylist,
  getMusicHomeData,
  getMusicTrackDetail,
  getPlaylistDetail,
  listUserFavoriteTracks,
  listVisiblePlaylists,
  searchMusicTracks,
  setMusicTrackFavorite,
  updateUserPlaylist,
} from "./queries";
import {
  labelForMood,
  MUSIC_MOODS,
  type MusicAssistantPlaylistActionDTO,
  type MusicFavoriteChangeDTO,
  type MusicPlayerCommandDTO,
  type MusicTrackDTO,
  normalizeMusicMoodInput,
} from "./types";

/**
 * Moteur mAI intégré dans la sous-application mAI Music.
 *
 * Permet à l'utilisateur de demander en langage naturel la création,
 * l'enrichissement, la duplication, la réorganisation ou la suppression de
 * playlists, la gestion des favoris, des statistiques d'écoute, des mix et le
 * pilotage direct du lecteur audio persistant — strictement depuis les pistes
 * publiées dans le catalogue mAI Music (aucune génération audio).
 */

export type MusicAssistantTurnInput = {
  role: "user" | "assistant";
  content: string;
};

type CollectedAssistantState = {
  actions: string[];
  autoPlayQueue: boolean;
  deletedPlaylistIds: Set<string>;
  favoriteChanges: Map<string, boolean>;
  playerCommands: MusicPlayerCommandDTO[];
  playlists: Map<string, MusicAssistantPlaylistActionDTO>;
  tracks: Map<string, MusicTrackDTO>;
};

const MOOD_IDS_TEXT = MUSIC_MOODS.map((m) => `${m.id} (${m.label})`).join(", ");

const REPEAT_MODE_LABELS = {
  all: "Boucle file activée",
  off: "Boucle désactivée",
  one: "Boucle titre activée",
} as const;

function pushUniqueAction(collector: CollectedAssistantState, label: string) {
  if (!collector.actions.includes(label)) {
    collector.actions.push(label);
  }
}

function addTracksToCollector(
  collector: CollectedAssistantState,
  tracks: readonly MusicTrackDTO[]
) {
  for (const track of tracks) {
    if (!collector.tracks.has(track.id)) {
      collector.tracks.set(track.id, track);
    }
  }
}

function summarizeTrackForPrompt(track: MusicTrackDTO): string {
  const bpm = track.bpm ? `, ${track.bpm} BPM` : "";
  const tags =
    track.tags.length > 0 ? `, tags: ${track.tags.slice(0, 5).join("/")}` : "";
  return `- [${track.id}] "${track.title}" par ${track.artist} (${track.genre}, ambiance: ${track.mood}${bpm}${tags})`;
}

async function buildMusicAssistantContext(params: {
  userId: string;
  currentTrackId?: string;
  activePlaylistId?: string;
}) {
  const [home, favorites, currentTrackDetail, activePlaylist] =
    await Promise.all([
      getMusicHomeData(params.userId),
      listUserFavoriteTracks(params.userId).catch(() => []),
      params.currentTrackId
        ? getMusicTrackDetail(params.currentTrackId, params.userId).catch(
            () => null
          )
        : Promise.resolve(null),
      params.activePlaylistId
        ? getPlaylistDetail(params.activePlaylistId, params.userId).catch(
            () => null
          )
        : Promise.resolve(null),
    ]);

  const sampleTracksMap = new Map<string, MusicTrackDTO>();
  for (const list of [
    home.featured,
    home.recentAdditions,
    home.topTracks,
    home.recentlyPlayed,
    favorites,
  ]) {
    for (const track of list) {
      if (!sampleTracksMap.has(track.id) && sampleTracksMap.size < 36) {
        sampleTracksMap.set(track.id, track);
      }
    }
  }

  return {
    activePlaylist,
    currentTrack: currentTrackDetail?.track ?? null,
    favoritesCount: favorites.length,
    home,
    sampleTracks: [...sampleTracksMap.values()],
  };
}

function buildMusicSystemPrompt(
  context: Awaited<ReturnType<typeof buildMusicAssistantContext>>
): string {
  const { activePlaylist, currentTrack, favoritesCount, home, sampleTracks } =
    context;
  const genresLine =
    home.genres.length > 0 ? home.genres.slice(0, 20).join(", ") : "aucun";
  const moodsLine =
    home.moods.length > 0
      ? home.moods.map((m) => `${m.id} (${m.label}: ${m.count})`).join(", ")
      : "aucune";
  const playlistsLines =
    home.userPlaylists.length > 0
      ? home.userPlaylists
          .slice(0, 25)
          .map(
            (p) =>
              `- [${p.id}] "${p.title}" (${p.trackCount} titre(s), ${p.isPublic ? "publique" : "privée"})`
          )
          .join("\n")
      : "- Aucune playlist personnelle pour le moment.";

  const officialLines =
    home.officialPlaylists.length > 0
      ? home.officialPlaylists
          .slice(0, 10)
          .map((p) => `- [${p.id}] "${p.title}" (${p.trackCount} titre(s))`)
          .join("\n")
      : "- Aucune playlist officielle.";

  const sampleTracksLines =
    sampleTracks.length > 0
      ? sampleTracks.map(summarizeTrackForPrompt).join("\n")
      : "- Le catalogue ne contient encore aucune piste publiée.";

  const currentTrackSection = currentTrack
    ? `\nPiste en cours d'écoute :\n${summarizeTrackForPrompt(currentTrack)}`
    : "";

  const activePlaylistSection = activePlaylist
    ? `\nPlaylist actuellement ouverte à l'écran :\n- [${activePlaylist.id}] "${activePlaylist.title}" (${activePlaylist.trackCount} titre(s), ${activePlaylist.isOwner ? "appartient à l'utilisateur" : "lecture seule"}, ${activePlaylist.isPublic ? "publique" : "privée"})`
    : "";

  return [
    "Tu es mAI, intégré dans l'application mAI Music.",
    "Tu aides l'utilisateur en français à composer et gérer ses playlists, piloter le lecteur audio, gérer ses favoris, analyser ses écoutes et découvrir des pistes du catalogue de musiques créées par mAI.",
    "",
    "Règles impératives :",
    "- Tu ne génères jamais de nouveaux fichiers audio : tu travailles exclusivement avec les pistes publiées du catalogue mAI Music.",
    "- Utilise toujours tes outils pour rechercher et exécuter réellement les actions demandées. Ne prétends jamais avoir créé, modifié, supprimé une playlist, modifié un favori ou piloté le lecteur sans avoir appelé l'outil correspondant avec succès.",
    "- N'invente jamais d'identifiant (UUID), de titre ou d'artiste absent du contexte ou des résultats d'outils.",
    "- Pour une demande de création de playlist depuis les favoris, les écoutes récentes ou les plus écoutés, utilise `createPlaylist` avec `source` (« favorites », « recent » ou « top »).",
    "- Pour une demande de pilotage du lecteur (pause, reprendre, piste suivante/précédente, boucle, aléatoire, vider la file, lancer des pistes ou les ajouter à la file), utilise `controlPlayer`.",
    "- Pour trier/réorganiser une playlist (par BPM croissant/décroissant, titre, ordre inversé ou aléatoire), utilise `reorderPlaylist`.",
    "- Pour supprimer une playlist, n'appelle `deletePlaylist` que si l'utilisateur le demande explicitement.",
    "- Active `isPublic: true` uniquement si l'utilisateur demande une playlist partageable/publique.",
    "- Réponds de façon concise, claire et structurée en français (Markdown léger), sans citer les noms techniques de tes outils ni aucun identifiant UUID brut.",
    "",
    `Ambiances officielles connues : ${MOOD_IDS_TEXT}.`,
    "",
    "État actuel de mAI Music :",
    `- Pistes publiées dans le catalogue : ${home.totalTracks}`,
    `- Favoris de l'utilisateur : ${favoritesCount}`,
    `- Genres disponibles : ${genresLine}`,
    `- Ambiances disponibles : ${moodsLine}`,
    currentTrackSection,
    activePlaylistSection,
    "",
    "Playlists personnelles de l'utilisateur :",
    playlistsLines,
    "",
    "Playlists officielles mAI :",
    officialLines,
    "",
    "Aperçu des pistes disponibles dans le catalogue :",
    sampleTracksLines,
  ]
    .filter((line) => line !== undefined)
    .join("\n");
}

function createMusicAssistantTools(params: {
  userId: string;
  collected: CollectedAssistantState;
}) {
  const { collected, userId } = params;

  return {
    controlPlayer: tool({
      description:
        "Pilote le lecteur audio global mAI Music : lire des pistes, mettre en pause, reprendre, passer à la piste suivante/précédente, activer/désactiver la boucle ou la lecture aléatoire, ajouter des pistes à la file ou vider la file.",
      execute: async (input) => {
        if (input.command === "pause") {
          collected.playerCommands.push({ action: "pause" });
          pushUniqueAction(collected, "Lecture en pause");
          return { executed: true, command: "pause" };
        }
        if (input.command === "resume") {
          collected.playerCommands.push({ action: "resume" });
          pushUniqueAction(collected, "Lecture reprise");
          return { executed: true, command: "resume" };
        }
        if (input.command === "next") {
          collected.playerCommands.push({ action: "next" });
          pushUniqueAction(collected, "Piste suivante");
          return { executed: true, command: "next" };
        }
        if (input.command === "previous") {
          collected.playerCommands.push({ action: "previous" });
          pushUniqueAction(collected, "Piste précédente");
          return { executed: true, command: "previous" };
        }
        if (input.command === "clear_queue") {
          collected.playerCommands.push({ action: "clear_queue" });
          pushUniqueAction(collected, "File vidée");
          return { executed: true, command: "clear_queue" };
        }
        if (input.command === "set_repeat") {
          const mode = input.repeatMode ?? "all";
          collected.playerCommands.push({ action: "set_repeat", mode });
          pushUniqueAction(collected, REPEAT_MODE_LABELS[mode]);
          return { executed: true, command: "set_repeat", mode };
        }
        if (input.command === "set_shuffle") {
          const enabled = input.shuffleEnabled ?? true;
          collected.playerCommands.push({ action: "set_shuffle", enabled });
          pushUniqueAction(
            collected,
            enabled ? "Aléatoire activé" : "Aléatoire désactivé"
          );
          return { executed: true, command: "set_shuffle", enabled };
        }

        // `play_tracks` ou `enqueue_tracks` : résolution fiable des pistes
        let resolvedTracks: MusicTrackDTO[] = [];
        if (input.playlistId) {
          const detail = await getPlaylistDetail(input.playlistId, userId);
          if (!detail || detail.tracks.length === 0) {
            return {
              error: "Playlist introuvable ou vide.",
              executed: false,
            };
          }
          resolvedTracks = detail.tracks;
        } else if (input.trackIds && input.trackIds.length > 0) {
          const candidates = await searchMusicTracks({ limit: 100, userId });
          const byId = new Map(candidates.map((t) => [t.id, t]));
          resolvedTracks = input.trackIds
            .map((id) => byId.get(id))
            .filter((t): t is MusicTrackDTO => Boolean(t));
        } else if (input.query || input.mood || input.genre) {
          resolvedTracks = await searchMusicTracks({
            genre: input.genre,
            limit: input.limit,
            mood: normalizeMusicMoodInput(input.mood),
            query: input.query,
            userId,
          });
        } else {
          const home = await getMusicHomeData(userId);
          resolvedTracks = home.recentAdditions.slice(0, input.limit);
        }

        if (resolvedTracks.length === 0) {
          return {
            error: "Aucune piste correspondante trouvée.",
            executed: false,
          };
        }

        addTracksToCollector(collected, resolvedTracks);

        if (input.command === "enqueue_tracks") {
          collected.playerCommands.push({
            action: "enqueue_tracks",
            tracks: resolvedTracks,
          });
          pushUniqueAction(
            collected,
            `${resolvedTracks.length} piste${resolvedTracks.length > 1 ? "s" : ""} ajoutée${resolvedTracks.length > 1 ? "s" : ""} à la file`
          );
        } else {
          collected.playerCommands.push({
            action: "play_queue",
            startIndex: 0,
            tracks: resolvedTracks,
          });
          pushUniqueAction(collected, "Lecture lancée");
        }

        return {
          command: input.command,
          count: resolvedTracks.length,
          executed: true,
          tracks: resolvedTracks.slice(0, 8).map((t) => ({
            artist: t.artist,
            id: t.id,
            title: t.title,
          })),
        };
      },
      inputSchema: z.object({
        command: z.enum([
          "play_tracks",
          "enqueue_tracks",
          "pause",
          "resume",
          "next",
          "previous",
          "set_repeat",
          "set_shuffle",
          "clear_queue",
        ]),
        genre: z.string().trim().max(64).optional(),
        limit: z.number().int().min(1).max(30).default(10),
        mood: z.string().trim().max(64).optional(),
        playlistId: z.string().uuid().optional(),
        query: z.string().trim().max(120).optional(),
        repeatMode: z.enum(["off", "all", "one"]).optional(),
        shuffleEnabled: z.boolean().optional(),
        trackIds: z.array(z.string().uuid()).max(50).optional(),
      }),
    }),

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
            artist: t.artist,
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
            artist: t.artist,
            genre: t.genre,
            id: t.id,
            title: t.title,
          })),
          topGenres,
          topMoods,
          topTracks: home.topTracks.slice(0, 6).map((t) => ({
            artist: t.artist,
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
            artist: t.artist,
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
              artist: t.artist,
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
                artist: t.artist,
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
            artist: t.artist,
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
            artist: t.artist,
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

function buildFallbackReply(collected: CollectedAssistantState): string {
  const playlists = [...collected.playlists.values()];
  if (playlists.length > 0) {
    const first = playlists[0];
    const verb =
      first.kind === "created"
        ? "créée"
        : first.kind === "duplicated"
          ? "dupliquée"
          : "mise à jour";
    return `La playlist **${first.playlist.title}** a été ${verb} avec ${first.playlist.trackCount} titre${first.playlist.trackCount > 1 ? "s" : ""}.`;
  }
  if (collected.deletedPlaylistIds.size > 0) {
    return "La playlist sélectionnée a été supprimée.";
  }
  if (collected.actions.length > 0) {
    return `Actions effectuées : ${collected.actions.join(", ")}.`;
  }
  if (collected.tracks.size > 0) {
    return `Voici ${collected.tracks.size} piste${collected.tracks.size > 1 ? "s" : ""} sélectionnée${collected.tracks.size > 1 ? "s" : ""} depuis le catalogue mAI Music.`;
  }
  return "Je n'ai pas trouvé de piste correspondante pour le moment. Essayez une autre ambiance ou un autre genre.";
}

function extractReasoningText(result: unknown): string | undefined {
  if (!result || typeof result !== "object") return undefined;
  const candidate = (result as { reasoningText?: unknown }).reasoningText;
  if (typeof candidate === "string" && candidate.trim()) {
    return candidate.trim().slice(0, 6000);
  }
  return undefined;
}

export async function runMusicAssistant(params: {
  abortSignal?: AbortSignal;
  activePlaylistId?: string;
  catalogue?: ChatModel[];
  currentTrackId?: string;
  messages: MusicAssistantTurnInput[];
  modelId: string;
  reasoningLevel?: string | null;
  sessionToken: string | null;
  userId: string;
}): Promise<{
  actions: string[];
  autoPlayQueue: boolean;
  deletedPlaylistIds: string[];
  favoriteChanges: MusicFavoriteChangeDTO[];
  modelId: string;
  playerCommands: MusicPlayerCommandDTO[];
  playlists: MusicAssistantPlaylistActionDTO[];
  reasoning?: string;
  reply: string;
  tracks: MusicTrackDTO[];
  usage: {
    completionTokens?: number;
    inputTokens?: number;
    outputTokens?: number;
    promptTokens?: number;
    totalTokens?: number;
  };
}> {
  const context = await buildMusicAssistantContext({
    activePlaylistId: params.activePlaylistId,
    currentTrackId: params.currentTrackId,
    userId: params.userId,
  });

  const collected: CollectedAssistantState = {
    actions: [],
    autoPlayQueue: false,
    deletedPlaylistIds: new Set<string>(),
    favoriteChanges: new Map<string, boolean>(),
    playerCommands: [],
    playlists: new Map<string, MusicAssistantPlaylistActionDTO>(),
    tracks: new Map<string, MusicTrackDTO>(),
  };

  const capabilities = getModelCapabilitiesFor(
    params.modelId,
    params.catalogue && params.catalogue.length > 0
      ? params.catalogue
      : undefined
  );
  const effort = resolveReasoningEffort({
    capabilities,
    preferred: params.reasoningLevel ?? undefined,
  });
  const providerOptions = effort.effort
    ? resolveReasoningProviderOptions(effort.effort)
    : undefined;

  const model = getLanguageModel(params.modelId, {
    sessionToken: params.sessionToken,
    userId: params.userId,
  });

  const modelMessages: ModelMessage[] = params.messages.map((message) => ({
    content: message.content,
    role: message.role,
  }));

  const result = await generateText({
    ...(params.abortSignal ? { abortSignal: params.abortSignal } : {}),
    ...(providerOptions ? { providerOptions } : {}),
    messages: modelMessages,
    model,
    stopWhen: stepCountIs(8),
    system: buildMusicSystemPrompt(context),
    tools: createMusicAssistantTools({ collected, userId: params.userId }),
  });

  const playlists = [...collected.playlists.values()];

  // Priorise les pistes des playlists créées/modifiées, puis les pistes collectées
  const orderedTracks: MusicTrackDTO[] = [];
  const seen = new Set<string>();
  for (const item of playlists) {
    for (const track of item.playlist.tracks) {
      if (!seen.has(track.id)) {
        seen.add(track.id);
        orderedTracks.push(track);
      }
    }
  }
  for (const track of collected.tracks.values()) {
    if (!seen.has(track.id) && orderedTracks.length < 24) {
      seen.add(track.id);
      orderedTracks.push(track);
    }
  }

  const rawUsage = ((result as { totalUsage?: unknown; usage?: unknown })
    .totalUsage ??
    result.usage ??
    {}) as {
    completionTokens?: number;
    inputTokens?: number;
    outputTokens?: number;
    promptTokens?: number;
    totalTokens?: number;
  };

  const reply = result.text.trim() || buildFallbackReply(collected);
  const reasoning = extractReasoningText(result);
  const favoriteChanges: MusicFavoriteChangeDTO[] = [
    ...collected.favoriteChanges.entries(),
  ].map(([trackId, favorite]) => ({ favorite, trackId }));

  return {
    actions: collected.actions,
    autoPlayQueue: collected.autoPlayQueue,
    deletedPlaylistIds: [...collected.deletedPlaylistIds],
    favoriteChanges,
    modelId: params.modelId,
    playerCommands: collected.playerCommands,
    playlists,
    ...(reasoning ? { reasoning } : {}),
    reply,
    tracks: orderedTracks,
    usage: rawUsage,
  };
}
