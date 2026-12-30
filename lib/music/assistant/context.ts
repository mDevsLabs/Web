import "server-only";

import {
  getMusicHomeData,
  getMusicTrackDetail,
  getPlaylistDetail,
  listUserFavoriteTracks,
  searchMusicTracks,
} from "../queries";
import {
  MUSIC_MOODS,
  type MusicAssistantPlaylistActionDTO,
  type MusicPlayerCommandDTO,
  type MusicTrackDTO,
} from "../types";

/**
 * État collecté au fil des appels d'outils, construction du contexte et
 * prompt système de l'assistant mAI Music.
 */
export type CollectedAssistantState = {
  actions: string[];
  autoPlayQueue: boolean;
  deletedPlaylistIds: Set<string>;
  favoriteChanges: Map<string, boolean>;
  playerCommands: MusicPlayerCommandDTO[];
  playlists: Map<string, MusicAssistantPlaylistActionDTO>;
  preferencesUpdated: boolean;
  tracks: Map<string, MusicTrackDTO>;
};

const MOOD_IDS_TEXT = MUSIC_MOODS.map((m) => `${m.id} (${m.label})`).join(", ");

export function pushUniqueAction(
  collector: CollectedAssistantState,
  label: string
) {
  if (!collector.actions.includes(label)) {
    collector.actions.push(label);
  }
}

export function addTracksToCollector(
  collector: CollectedAssistantState,
  tracks: readonly MusicTrackDTO[]
) {
  for (const track of tracks) {
    if (!collector.tracks.has(track.id)) {
      collector.tracks.set(track.id, track);
    }
  }
}

export function summarizeTrackForPrompt(track: MusicTrackDTO): string {
  const bpm = track.bpm ? `, ${track.bpm} BPM` : "";
  const tags =
    track.tags.length > 0 ? `, tags: ${track.tags.slice(0, 5).join("/")}` : "";
  return `- [${track.id}] "${track.title}" (${track.genre}, ambiance: ${track.mood}${bpm}${tags})`;
}

export async function buildMusicAssistantContext(params: {
  userId: string;
  currentTrackId?: string;
  activePlaylistId?: string;
  mentionedTrackIds?: readonly string[];
  mentionedPlaylistIds?: readonly string[];
}) {
  const uniqueMentionedTrackIds = [...new Set(params.mentionedTrackIds ?? [])]
    .filter(Boolean)
    .slice(0, 20);
  const uniqueMentionedPlaylistIds = [
    ...new Set(params.mentionedPlaylistIds ?? []),
  ]
    .filter(Boolean)
    .slice(0, 10);

  const [
    home,
    favorites,
    currentTrackDetail,
    activePlaylist,
    catalogForMentions,
    mentionedPlaylistsRaw,
  ] = await Promise.all([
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
    uniqueMentionedTrackIds.length > 0
      ? searchMusicTracks({ limit: 100, userId: params.userId }).catch(() => [])
      : Promise.resolve([]),
    uniqueMentionedPlaylistIds.length > 0
      ? Promise.all(
          uniqueMentionedPlaylistIds.map((pid) =>
            getPlaylistDetail(pid, params.userId).catch(() => null)
          )
        )
      : Promise.resolve([]),
  ]);

  const catalogById = new Map(catalogForMentions.map((t) => [t.id, t]));
  const mentionedTracks = uniqueMentionedTrackIds
    .map((id) => catalogById.get(id))
    .filter((t): t is MusicTrackDTO => Boolean(t));
  const mentionedPlaylists = mentionedPlaylistsRaw.filter(
    (p): p is NonNullable<typeof p> => Boolean(p)
  );

  const sampleTracksMap = new Map<string, MusicTrackDTO>();
  for (const list of [
    mentionedTracks,
    home.featured,
    home.recentAdditions,
    home.topTracks,
    home.recentlyPlayed,
    favorites,
  ]) {
    for (const track of list) {
      if (!sampleTracksMap.has(track.id) && sampleTracksMap.size < 40) {
        sampleTracksMap.set(track.id, track);
      }
    }
  }

  return {
    activePlaylist,
    currentTrack: currentTrackDetail?.track ?? null,
    favoritesCount: favorites.length,
    home,
    mentionedPlaylists,
    mentionedTracks,
    sampleTracks: [...sampleTracksMap.values()],
  };
}

export function buildMusicSystemPrompt(
  context: Awaited<ReturnType<typeof buildMusicAssistantContext>>
): string {
  const {
    activePlaylist,
    currentTrack,
    favoritesCount,
    home,
    mentionedPlaylists,
    mentionedTracks,
    sampleTracks,
  } = context;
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

  const mentionedTracksSection =
    mentionedTracks.length > 0
      ? `\nTitres explicitement mentionnés via @ dans la demande :\n${mentionedTracks.map(summarizeTrackForPrompt).join("\n")}`
      : "";

  const mentionedPlaylistsSection =
    mentionedPlaylists.length > 0
      ? `\nPlaylists explicitement mentionnées via / dans la demande :\n${mentionedPlaylists
          .map(
            (pl) =>
              `- [${pl.id}] "${pl.title}" (${pl.trackCount} titre(s), ${pl.isOwner ? "modifiable par l'utilisateur" : "lecture seule"}, ${pl.isPublic ? "publique" : "privée"})\n` +
              (pl.tracks.length > 0
                ? pl.tracks
                    .slice(0, 15)
                    .map((t) => `  • [${t.id}] "${t.title}" (${t.genre})`)
                    .join("\n")
                : "  • (playlist vide)")
          )
          .join("\n")}`
      : "";

  return [
    "Tu es mAI, intégré dans l'application mAI Music.",
    "Tu aides l'utilisateur en français à composer et gérer ses playlists, piloter le lecteur audio, gérer ses favoris, analyser ses écoutes et découvrir des pistes du catalogue de musiques créées par mAI.",
    "",
    "Règles impératives :",
    "- Tu ne génères jamais de nouveaux fichiers audio : tu travailles exclusivement avec les pistes publiées du catalogue mAI Music.",
    "- Utilise toujours tes outils pour rechercher et exécuter réellement les actions demandées. Ne prétends jamais avoir créé, modifié, supprimé une playlist, modifié un favori ou piloté le lecteur sans avoir appelé l'outil correspondant avec succès.",
    "- N'invente jamais d'identifiant (UUID) ni de titre absent du contexte ou des résultats d'outils.",
    "- Pour une demande de création de playlist depuis les favoris, les écoutes récentes ou les plus écoutés, utilise `createPlaylist` avec `source` (« favorites », « recent » ou « top »).",
    "- Pour une demande de pilotage du lecteur (pause, reprendre, piste suivante/précédente, boucle, aléatoire, vider la file, lancer des pistes ou les ajouter à la file), utilise `controlPlayer`.",
    "- Pour configurer les effets audio (fondu enchaîné 0–12 s, fondus doux, égaliseur 3 bandes ou préréglage `flat|bass_boost|vocal|night|cinema|electro`, normalisation, visualiseur `bars|wave|halo|off`, vitesse de lecture ou minuterie de veille), utilise `configureAudioEffects`.",
    "- Pour composer une session calibrée par durée (5–90 min) et courbe d'énergie (`ramp_up`, `wind_down`, `steady`, `wave`), utilise `buildSmartSession`.",
    "- Pour déplacer ou copier des titres entre deux playlists, utilise `transferTracks`.",
    "- Pour épingler/désépingler une playlist ou réorganiser/masquer une section de l'accueil Music, utilise `manageHomeAndPins`.",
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
    mentionedTracksSection,
    mentionedPlaylistsSection,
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
