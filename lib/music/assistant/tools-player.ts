import "server-only";

import { tool } from "ai";
import { z } from "zod";
import { buildSmartSessionTracks } from "../audio-engine";
import {
  createUserPlaylist,
  getMusicHomeData,
  getPlaylistDetail,
  searchMusicTracks,
} from "../queries";
import {
  clampEqGainDb,
  MUSIC_EQ_PRESET_IDS,
  MUSIC_EQ_PRESETS,
  MUSIC_PLAYBACK_RATES,
  MUSIC_VISUALIZER_MODES,
  type MusicAudioEffectsConfig,
  type MusicPlaybackRate,
  type MusicTrackDTO,
  normalizeMusicMoodInput,
  resolveEqBandsForPreset,
} from "../types";
import {
  addTracksToCollector,
  type CollectedAssistantState,
  pushUniqueAction,
} from "./context";

const REPEAT_MODE_LABELS = {
  all: "Boucle file activée",
  off: "Boucle désactivée",
  one: "Boucle titre activée",
} as const;

/**
 * Outils de pilotage du lecteur audio global, effets/égaliseur et sessions
 * intelligentes calibrées.
 */
export function createMusicPlayerTools(params: {
  collected: CollectedAssistantState;
  userId: string;
}) {
  const { collected, userId } = params;

  return {
    buildSmartSession: tool({
      description:
        "Compose une session d'écoute intelligente calibrée par durée (5 à 90 min) et courbe d'énergie (`ramp_up`, `wind_down`, `steady`, `wave`) depuis le catalogue mAI Music, avec possibilité de régler le fondu enchaîné, lancer l'écoute ou l'enregistrer en playlist.",
      execute: async (input) => {
        const catalog = await searchMusicTracks({ limit: 100, userId });
        const tracks = buildSmartSessionTracks({
          energyCurve: input.energyCurve,
          genre: input.genre,
          mood: input.mood,
          targetMinutes: input.targetMinutes,
          tracks: catalog,
        });
        if (tracks.length === 0) {
          return {
            created: false,
            error: "Aucune piste disponible pour composer cette session.",
          };
        }

        addTracksToCollector(collected, tracks);

        if (typeof input.crossfadeSeconds === "number") {
          collected.playerCommands.push({
            action: "set_audio_effects",
            effects: { crossfadeSeconds: input.crossfadeSeconds },
          });
          pushUniqueAction(
            collected,
            input.crossfadeSeconds > 0
              ? `Fondu enchaîné ${input.crossfadeSeconds} s`
              : "Fondu enchaîné désactivé"
          );
        }

        let savedPlaylistId: string | null = null;
        if (input.saveAsPlaylistTitle) {
          const created = await createUserPlaylist({
            description: `Session ${input.targetMinutes} min (${input.energyCurve}) composée par mAI`,
            isPublic: false,
            title: input.saveAsPlaylistTitle,
            trackIds: tracks.map((t) => t.id),
            userId,
          });
          savedPlaylistId = created.id;
          collected.playlists.set(created.id, {
            kind: "created",
            playlist: created,
          });
          pushUniqueAction(collected, "Playlist créée");
        }

        if (input.autoPlay) {
          collected.autoPlayQueue = true;
          collected.playerCommands.push({
            action: "play_queue",
            startIndex: 0,
            tracks,
          });
          pushUniqueAction(collected, "Session lancée");
        }

        const totalSeconds = tracks.reduce(
          (acc, t) => acc + (t.durationSeconds || 0),
          0
        );

        return {
          created: true,
          energyCurve: input.energyCurve,
          savedPlaylistId,
          totalMinutes: Math.round(totalSeconds / 60),
          trackCount: tracks.length,
          tracks: tracks.slice(0, 12).map((t) => ({
            bpm: t.bpm,
            genre: t.genre,
            id: t.id,
            mood: t.mood,
            title: t.title,
          })),
        };
      },
      inputSchema: z.object({
        autoPlay: z.boolean().default(true),
        crossfadeSeconds: z.number().int().min(0).max(12).optional(),
        energyCurve: z
          .enum(["ramp_up", "wind_down", "steady", "wave"])
          .default("wave"),
        genre: z.string().trim().max(64).optional(),
        mood: z.string().trim().max(64).optional(),
        saveAsPlaylistTitle: z.string().trim().min(1).max(120).optional(),
        targetMinutes: z.number().int().min(5).max(90).default(25),
      }),
    }),

    configureAudioEffects: tool({
      description:
        "Configure les options de mixage et d'effets audio du lecteur mAI Music : fondu enchaîné (0–12 s), fondus doux, préréglage ou bandes d'égaliseur 3 bandes, normalisation audio, visualiseur temps réel, vitesse de lecture ou minuterie de veille.",
      execute: async (input) => {
        const effectsPatch: Partial<MusicAudioEffectsConfig> = {};
        const applied: string[] = [];

        if (typeof input.crossfadeSeconds === "number") {
          effectsPatch.crossfadeSeconds = input.crossfadeSeconds;
          const label =
            input.crossfadeSeconds > 0
              ? `Fondu enchaîné ${input.crossfadeSeconds} s`
              : "Fondu enchaîné désactivé";
          pushUniqueAction(collected, label);
          applied.push(label);
        }

        if (typeof input.softFade === "boolean") {
          effectsPatch.softFade = input.softFade;
          const label = input.softFade
            ? "Fondus doux activés"
            : "Fondus doux désactivés";
          pushUniqueAction(collected, label);
          applied.push(label);
        }

        if (input.eqPreset) {
          effectsPatch.eqPreset = input.eqPreset;
          if (input.eqPreset !== "custom") {
            effectsPatch.eqBands = resolveEqBandsForPreset(input.eqPreset);
            const label = `Égaliseur ${MUSIC_EQ_PRESETS[input.eqPreset].label}`;
            pushUniqueAction(collected, label);
            applied.push(label);
          }
        }

        if (input.eqBands) {
          effectsPatch.eqBands = {
            bass: clampEqGainDb(input.eqBands.bass),
            mid: clampEqGainDb(input.eqBands.mid),
            treble: clampEqGainDb(input.eqBands.treble),
          };
          effectsPatch.eqPreset = "custom";
          pushUniqueAction(collected, "Égaliseur personnalisé");
          applied.push("Égaliseur personnalisé");
        }

        if (typeof input.normalizeVolume === "boolean") {
          effectsPatch.normalizeVolume = input.normalizeVolume;
          const label = input.normalizeVolume
            ? "Normalisation activée"
            : "Normalisation désactivée";
          pushUniqueAction(collected, label);
          applied.push(label);
        }

        if (input.visualizerMode) {
          effectsPatch.visualizerMode = input.visualizerMode;
          const modeLabel =
            input.visualizerMode === "bars"
              ? "Visualiseur Barres"
              : input.visualizerMode === "wave"
                ? "Visualiseur Onde"
                : input.visualizerMode === "halo"
                  ? "Visualiseur Halo"
                  : "Visualiseur désactivé";
          pushUniqueAction(collected, modeLabel);
          applied.push(modeLabel);
        }

        if (Object.keys(effectsPatch).length > 0) {
          collected.playerCommands.push({
            action: "set_audio_effects",
            effects: effectsPatch,
          });
        }

        if (
          typeof input.playbackRate === "number" &&
          (MUSIC_PLAYBACK_RATES as readonly number[]).includes(
            input.playbackRate
          )
        ) {
          const rate = input.playbackRate as MusicPlaybackRate;
          collected.playerCommands.push({
            action: "set_playback_rate",
            rate,
          });
          const label = `Vitesse ${rate}×`;
          pushUniqueAction(collected, label);
          applied.push(label);
        }

        if (input.sleepTimerMode) {
          if (input.sleepTimerMode === "timer") {
            const minutes = input.sleepTimerMinutes ?? 30;
            collected.playerCommands.push({
              action: "set_sleep_timer",
              minutes,
              mode: "timer",
            });
            const label = `Veille ${minutes} min`;
            pushUniqueAction(collected, label);
            applied.push(label);
          } else {
            collected.playerCommands.push({
              action: "set_sleep_timer",
              mode: input.sleepTimerMode,
            });
            const label =
              input.sleepTimerMode === "end_of_track"
                ? "Veille fin de piste"
                : "Minuterie annulée";
            pushUniqueAction(collected, label);
            applied.push(label);
          }
        }

        return { applied, executed: applied.length > 0 };
      },
      inputSchema: z.object({
        crossfadeSeconds: z.number().int().min(0).max(12).optional(),
        eqBands: z
          .object({
            bass: z.number().min(-12).max(12),
            mid: z.number().min(-12).max(12),
            treble: z.number().min(-12).max(12),
          })
          .optional(),
        eqPreset: z.enum(MUSIC_EQ_PRESET_IDS).optional(),
        normalizeVolume: z.boolean().optional(),
        playbackRate: z.number().optional(),
        sleepTimerMinutes: z.number().int().min(1).max(240).optional(),
        sleepTimerMode: z.enum(["off", "end_of_track", "timer"]).optional(),
        softFade: z.boolean().optional(),
        visualizerMode: z.enum(MUSIC_VISUALIZER_MODES).optional(),
      }),
    }),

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
  };
}
