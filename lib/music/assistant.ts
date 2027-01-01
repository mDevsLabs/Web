import "server-only";

import { generateText, type ModelMessage, stepCountIs } from "ai";
import type { ChatModel } from "@/lib/ai/models";
import { getLanguageModel } from "@/lib/ai/providers";
import { getModelCapabilitiesFor } from "@/lib/ai/registry";
import { resolveReasoningEffort } from "@/lib/ai/registry/capabilities";
import { resolveReasoningProviderOptions } from "@/lib/ai/registry/reasoning";
import {
  buildMusicAssistantContext,
  buildMusicSystemPrompt,
  type CollectedAssistantState,
} from "./assistant/context";
import { createMusicDiscoveryTools } from "./assistant/tools-discovery";
import { createMusicPlayerTools } from "./assistant/tools-player";
import { createMusicPlaylistTools } from "./assistant/tools-playlists";
import type {
  MusicAssistantPlaylistActionDTO,
  MusicFavoriteChangeDTO,
  MusicPlayerCommandDTO,
  MusicTrackDTO,
} from "./types";

/**
 * Moteur mAI intégré dans mAI Music : orchestre le contexte, les trois
 * familles d'outils (`./assistant/*`) et le formatage final de la réponse.
 */
export type MusicAssistantTurnInput = {
  role: "user" | "assistant";
  content: string;
};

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
  mentionedPlaylistIds?: readonly string[];
  mentionedTrackIds?: readonly string[];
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
  preferencesUpdated: boolean;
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
    mentionedPlaylistIds: params.mentionedPlaylistIds,
    mentionedTrackIds: params.mentionedTrackIds,
    userId: params.userId,
  });

  const collected: CollectedAssistantState = {
    actions: [],
    autoPlayQueue: false,
    deletedPlaylistIds: new Set<string>(),
    favoriteChanges: new Map<string, boolean>(),
    playerCommands: [],
    playlists: new Map<string, MusicAssistantPlaylistActionDTO>(),
    preferencesUpdated: false,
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

  const tools = {
    ...createMusicPlayerTools({ collected, userId: params.userId }),
    ...createMusicPlaylistTools({ collected, userId: params.userId }),
    ...createMusicDiscoveryTools({ collected, userId: params.userId }),
  };

  const result = await generateText({
    ...(params.abortSignal ? { abortSignal: params.abortSignal } : {}),
    ...(providerOptions ? { providerOptions } : {}),
    messages: modelMessages,
    model,
    stopWhen: stepCountIs(8),
    system: buildMusicSystemPrompt(context),
    tools,
  });

  const playlists = [...collected.playlists.values()];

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
    preferencesUpdated: collected.preferencesUpdated,
    ...(reasoning ? { reasoning } : {}),
    reply,
    tracks: orderedTracks,
    usage: rawUsage,
  };
}
