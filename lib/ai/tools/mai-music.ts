import { tool } from "ai";
import { z } from "zod";
import {
  createUserPlaylist,
  getMusicHomeData,
  listVisiblePlaylists,
  searchMusicTracks,
} from "@/lib/music/queries";
import type { MusicTrackDTO } from "@/lib/music/types";

export const maiMusicInputSchema = z.object({
  action: z.enum([
    "search",
    "recommend",
    "list_playlists",
    "create_playlist",
    "play",
  ]),
  description: z.string().trim().max(400).optional(),
  genre: z.string().trim().max(64).optional(),
  isPublic: z.boolean().optional(),
  limit: z.number().int().min(1).max(20).default(8),
  mood: z.string().trim().max(64).optional(),
  playlistTitle: z.string().trim().max(120).optional(),
  query: z.string().trim().max(120).optional(),
  trackIds: z.array(z.string().uuid()).max(50).optional(),
});

export type MaiMusicToolInput = z.infer<typeof maiMusicInputSchema>;

export async function executeMaiMusicAction(
  input: MaiMusicToolInput,
  userId: string
): Promise<{
  action: MaiMusicToolInput["action"];
  message: string;
  playlist?: {
    id: string;
    isPublic: boolean;
    sharePath: string | null;
    title: string;
    trackCount: number;
  };
  playlists?: Array<{
    id: string;
    isOfficial: boolean;
    title: string;
    trackCount: number;
  }>;
  tracks?: MusicTrackDTO[];
}> {
  if (input.action === "list_playlists") {
    const playlists = await listVisiblePlaylists(userId);
    return {
      action: "list_playlists",
      message:
        playlists.length > 0
          ? `${playlists.length} playlist(s) trouvée(s) dans mAI Music.`
          : "Aucune playlist disponible pour le moment.",
      playlists: playlists.slice(0, input.limit).map((p) => ({
        id: p.id,
        isOfficial: p.isOfficial,
        title: p.title,
        trackCount: p.trackCount,
      })),
    };
  }

  if (input.action === "create_playlist") {
    const title = input.playlistTitle?.trim();
    if (!title) {
      return {
        action: "create_playlist",
        message: "Un titre de playlist (`playlistTitle`) est requis.",
      };
    }
    let trackIds = input.trackIds ?? [];
    if (trackIds.length === 0 && (input.query || input.mood || input.genre)) {
      const matched = await searchMusicTracks({
        genre: input.genre,
        limit: input.limit,
        mood: input.mood,
        query: input.query,
        userId,
      });
      trackIds = matched.map((t) => t.id);
    }
    const created = await createUserPlaylist({
      description: input.description ?? null,
      isPublic: Boolean(input.isPublic),
      title,
      trackIds,
      userId,
    });
    return {
      action: "create_playlist",
      message: `Playlist « ${created.title} » créée avec ${created.trackCount} titre(s).`,
      playlist: {
        id: created.id,
        isPublic: created.isPublic,
        sharePath: created.shareToken
          ? `/music/share/${created.shareToken}`
          : null,
        title: created.title,
        trackCount: created.trackCount,
      },
      tracks: created.tracks,
    };
  }

  if (input.action === "recommend") {
    const home = await getMusicHomeData(userId);
    const matchingMix =
      (input.mood
        ? home.mixes.find(
            (m) => m.mood?.toLowerCase() === input.mood?.toLowerCase()
          )
        : undefined) ?? home.mixes[0];
    const tracks = (matchingMix?.tracks ?? home.recentAdditions).slice(
      0,
      input.limit
    );
    return {
      action: "recommend",
      message:
        tracks.length > 0
          ? `Sélection recommandée : ${matchingMix?.title ?? "Nouveautés mAI"} (${tracks.length} titre(s)).`
          : "Le catalogue mAI Music est encore vide.",
      tracks,
    };
  }

  // `search` ou `play`
  const tracks = await searchMusicTracks({
    genre: input.genre,
    limit: input.limit,
    mood: input.mood,
    query: input.query,
    sort: input.action === "play" ? "popular" : "recent",
    userId,
  });

  return {
    action: input.action,
    message:
      tracks.length > 0
        ? input.action === "play"
          ? `Prêt à écouter « ${tracks[0].title} » (${tracks.length} titre(s) dans la sélection).`
          : `${tracks.length} piste(s) trouvée(s) dans mAI Music.`
        : "Aucune piste correspondante trouvée dans le catalogue mAI Music.",
    tracks,
  };
}

/**
 * Outil natif mAI Music : permet à l'IA de rechercher, recommander, lancer une
 * écoute dans le lecteur global persistant ou composer une playlist à partir
 * des musiques conçues par mAI (sans générer de musique).
 */
export function maiMusicTool({ userId }: { userId: string }) {
  return tool({
    description:
      "Interagit avec la sous-application mAI Music : rechercher des musiques mAI par titre, genre ou ambiance, proposer un mix, lister ou créer une playlist, ou lancer la lecture dans le lecteur persistant en parallèle du chat (aucune génération audio).",
    execute: async (input) => executeMaiMusicAction(input, userId),
    inputSchema: maiMusicInputSchema,
  });
}
