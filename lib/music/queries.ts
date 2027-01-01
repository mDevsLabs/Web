import "server-only";

import { and, asc, desc, eq, gte, ilike, lte, or, sql } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  type MusicTrackRow,
  musicFavorite,
  musicPlayHistory,
  musicPlaylist,
  musicPlaylistTrack,
  musicTrack,
  musicUserPreference,
} from "@/lib/db/schema";
import {
  mergeLocalAndDbTracks,
  trackMatchesSearchTerms,
} from "./catalog-merge";
import {
  getLocalMusicTrackById,
  getLocalMusicTrackBySlug,
  listLocalMusicTracks,
} from "./local-catalog";
import { buildAutomaticMixes, buildSimilarTrackMix } from "./mix-engine";
import {
  ensureLocalTrackInDb,
  hydratePlaylistsSummaries,
  mapTrackRowToDto,
} from "./queries/shared";
import {
  DEFAULT_MUSIC_HOME_LAYOUT,
  labelForMood,
  MUSIC_MOODS,
  type MusicHomeLayoutConfig,
  type MusicHomePayload,
  type MusicMixDTO,
  type MusicTrackDTO,
  normalizeMusicHomeLayout,
} from "./types";

export {
  cloneSharedPlaylistForUser,
  createUserPlaylist,
  deleteUserPlaylist,
  duplicatePlaylistForUser,
  getPlaylistDetail,
  getSharedPlaylistByToken,
  listVisiblePlaylists,
  transferPlaylistTracks,
  updateUserPlaylist,
} from "./queries/playlists";

export async function getMusicUserPreferences(userId: string): Promise<{
  homeLayout: MusicHomeLayoutConfig;
  pinnedPlaylistIds: string[];
}> {
  try {
    const db = await dbReady();
    const [row] = await db
      .select()
      .from(musicUserPreference)
      .where(eq(musicUserPreference.userId, userId))
      .limit(1);
    if (!row) {
      return {
        homeLayout: DEFAULT_MUSIC_HOME_LAYOUT,
        pinnedPlaylistIds: [],
      };
    }
    const pinnedPlaylistIds = Array.isArray(row.pinnedPlaylistIds)
      ? row.pinnedPlaylistIds.filter(
          (id): id is string => typeof id === "string" && id.trim().length > 0
        )
      : [];
    return {
      homeLayout: normalizeMusicHomeLayout(row.homeLayout),
      pinnedPlaylistIds: [...new Set(pinnedPlaylistIds)].slice(0, 24),
    };
  } catch (error) {
    console.error(
      "[mAI Music] Lecture MusicUserPreference impossible (repli défaut) :",
      error
    );
    return {
      homeLayout: DEFAULT_MUSIC_HOME_LAYOUT,
      pinnedPlaylistIds: [],
    };
  }
}

export async function upsertMusicUserPreferences(params: {
  userId: string;
  homeLayout?: MusicHomeLayoutConfig;
  pinnedPlaylistIds?: string[];
}): Promise<{
  homeLayout: MusicHomeLayoutConfig;
  pinnedPlaylistIds: string[];
}> {
  const current = await getMusicUserPreferences(params.userId);
  const nextHomeLayout =
    params.homeLayout === undefined
      ? current.homeLayout
      : normalizeMusicHomeLayout(params.homeLayout);
  const nextPinned =
    params.pinnedPlaylistIds === undefined
      ? current.pinnedPlaylistIds
      : [...new Set(params.pinnedPlaylistIds)].slice(0, 24);

  const db = await dbReady();
  const now = new Date();
  await db
    .insert(musicUserPreference)
    .values({
      homeLayout: nextHomeLayout as unknown as Record<string, unknown>,
      pinnedPlaylistIds: nextPinned,
      updatedAt: now,
      userId: params.userId,
    })
    .onConflictDoUpdate({
      set: {
        homeLayout: nextHomeLayout as unknown as Record<string, unknown>,
        pinnedPlaylistIds: nextPinned,
        updatedAt: now,
      },
      target: musicUserPreference.userId,
    });

  return {
    homeLayout: nextHomeLayout,
    pinnedPlaylistIds: nextPinned,
  };
}

export async function getMusicHomeData(
  userId: string
): Promise<MusicHomePayload> {
  const localTracks = listLocalMusicTracks();
  const db = await dbReady();
  const [tracksRows, favRows, historyRows, playlistRows, userPrefs] =
    await Promise.all([
      db
        .select()
        .from(musicTrack)
        .where(eq(musicTrack.isPublished, true))
        .orderBy(desc(musicTrack.createdAt))
        .limit(200)
        .catch((error) => {
          console.error("[mAI Music] Lecture MusicTrack impossible :", error);
          return [] as MusicTrackRow[];
        }),
      db
        .select({ trackId: musicFavorite.trackId })
        .from(musicFavorite)
        .where(eq(musicFavorite.userId, userId)),
      db
        .select({
          playedAt: musicPlayHistory.playedAt,
          trackId: musicPlayHistory.trackId,
        })
        .from(musicPlayHistory)
        .where(eq(musicPlayHistory.userId, userId))
        .orderBy(desc(musicPlayHistory.playedAt))
        .limit(120),
      db
        .select()
        .from(musicPlaylist)
        .where(
          or(
            eq(musicPlaylist.isOfficial, true),
            eq(musicPlaylist.userId, userId)
          )
        )
        .orderBy(desc(musicPlaylist.updatedAt))
        .limit(80),
      getMusicUserPreferences(userId),
    ]);

  const favSet = new Set(favRows.map((f) => f.trackId));
  const catalog = mergeLocalAndDbTracks({
    dbRows: tracksRows,
    favoriteIds: favSet,
    localTracks,
  });
  const trackById = new Map(catalog.map((t) => [t.id, t]));

  const playCountByTrackId = new Map<string, number>();
  const recentlyPlayed: MusicTrackDTO[] = [];
  const seenRecent = new Set<string>();
  for (const h of historyRows) {
    playCountByTrackId.set(
      h.trackId,
      (playCountByTrackId.get(h.trackId) ?? 0) + 1
    );
    if (!seenRecent.has(h.trackId) && recentlyPlayed.length < 12) {
      const found = trackById.get(h.trackId);
      if (found) {
        seenRecent.add(h.trackId);
        recentlyPlayed.push(found);
      }
    }
  }

  const featured = catalog.filter((t) => t.isFeatured).slice(0, 6);
  const recentAdditions = catalog.slice(0, 24);
  const topTracks = [...catalog]
    .sort((a, b) => b.playCount - a.playCount)
    .slice(0, 12);

  const genreCounts = new Map<string, number>();
  const moodCounts = new Map<string, number>();
  for (const t of catalog) {
    genreCounts.set(t.genre, (genreCounts.get(t.genre) ?? 0) + 1);
    const mKey = t.mood.toLowerCase();
    moodCounts.set(mKey, (moodCounts.get(mKey) ?? 0) + 1);
  }
  const genres = [...genreCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"))
    .map(([g]) => g);

  const moods = MUSIC_MOODS.map((m) => ({
    count: moodCounts.get(m.id) ?? 0,
    id: m.id,
    label: labelForMood(m.id),
  })).filter((m) => m.count > 0);

  const summaries = await hydratePlaylistsSummaries(playlistRows, userId);
  const officialPlaylists = summaries.filter((p) => p.isOfficial);
  const userPlaylists = summaries.filter((p) => p.isOwner && !p.isOfficial);

  const mixes = buildAutomaticMixes({
    catalog,
    favoriteTrackIds: favSet,
    playCountByTrackId,
  });

  return {
    featured: featured.length > 0 ? featured : recentAdditions.slice(0, 4),
    genres,
    homeLayout: userPrefs.homeLayout,
    mixes,
    moods,
    officialPlaylists,
    pinnedPlaylistIds: userPrefs.pinnedPlaylistIds,
    recentAdditions,
    recentlyPlayed,
    topTracks,
    totalTracks: catalog.length,
    userPlaylists,
  };
}

export async function searchMusicTracks(params: {
  userId: string;
  query?: string;
  genre?: string;
  mood?: string;
  minBpm?: number;
  maxBpm?: number;
  sort?: "recent" | "popular" | "title" | "bpm";
  limit?: number;
}): Promise<MusicTrackDTO[]> {
  const localTracks = listLocalMusicTracks();
  const db = await dbReady();
  const limit = Math.min(100, Math.max(1, params.limit ?? 50));

  const queryTerms = (params.query ?? "").trim().split(/\s+/).filter(Boolean);
  const genreFilter = (params.genre ?? "").trim();
  const moodFilter = (params.mood ?? "").trim();

  const whereParts = [eq(musicTrack.isPublished, true)];
  if (genreFilter) {
    whereParts.push(ilike(musicTrack.genre, genreFilter));
  }
  if (moodFilter) {
    whereParts.push(ilike(musicTrack.mood, moodFilter));
  }
  if (params.minBpm !== undefined) {
    whereParts.push(gte(musicTrack.bpm, params.minBpm));
  }
  if (params.maxBpm !== undefined) {
    whereParts.push(lte(musicTrack.bpm, params.maxBpm));
  }
  for (const term of queryTerms.slice(0, 6)) {
    const pat = `%${term}%`;
    const termCondition = or(
      ilike(musicTrack.title, pat),
      ilike(musicTrack.description, pat),
      ilike(musicTrack.genre, pat),
      ilike(musicTrack.mood, pat),
      ilike(musicTrack.album, pat)
    );
    if (termCondition) {
      whereParts.push(termCondition);
    }
  }

  const orderByClause =
    params.sort === "popular"
      ? desc(musicTrack.playCount)
      : params.sort === "title"
        ? asc(musicTrack.title)
        : params.sort === "bpm"
          ? desc(musicTrack.bpm)
          : desc(musicTrack.createdAt);

  const [rows, favRows] = await Promise.all([
    db
      .select()
      .from(musicTrack)
      .where(and(...whereParts))
      .orderBy(orderByClause)
      .limit(limit)
      .catch((error) => {
        console.error("[mAI Music] Recherche MusicTrack impossible :", error);
        return [] as MusicTrackRow[];
      }),
    db
      .select({ trackId: musicFavorite.trackId })
      .from(musicFavorite)
      .where(eq(musicFavorite.userId, params.userId)),
  ]);
  const favSet = new Set(favRows.map((f) => f.trackId));
  const genreFilterLower = genreFilter.toLowerCase();
  const moodFilterLower = moodFilter.toLowerCase();

  const matchingLocalTracks = localTracks.filter((track) => {
    if (genreFilterLower && track.genre.toLowerCase() !== genreFilterLower) {
      return false;
    }
    if (moodFilterLower && track.mood.toLowerCase() !== moodFilterLower) {
      return false;
    }
    if (
      params.minBpm !== undefined &&
      (track.bpm === null || track.bpm < params.minBpm)
    ) {
      return false;
    }
    if (
      params.maxBpm !== undefined &&
      (track.bpm === null || track.bpm > params.maxBpm)
    ) {
      return false;
    }
    return trackMatchesSearchTerms(track, queryTerms);
  });

  let filtered = mergeLocalAndDbTracks({
    dbRows: rows,
    favoriteIds: favSet,
    localTracks: matchingLocalTracks,
  });

  if (params.sort === "popular") {
    filtered = filtered.sort((a, b) => b.playCount - a.playCount);
  } else if (params.sort === "title") {
    filtered = filtered.sort((a, b) => a.title.localeCompare(b.title, "fr"));
  } else if (params.sort === "bpm") {
    filtered = filtered.sort((a, b) => (b.bpm ?? 0) - (a.bpm ?? 0));
  }

  return filtered.slice(0, limit);
}

export async function getMusicTrackDetail(
  trackId: string,
  userId: string
): Promise<{ track: MusicTrackDTO; similarMix: MusicMixDTO } | null> {
  const localTracks = listLocalMusicTracks();
  const db = await dbReady();
  const [rows, favRows] = await Promise.all([
    db
      .select()
      .from(musicTrack)
      .where(eq(musicTrack.isPublished, true))
      .orderBy(desc(musicTrack.playCount))
      .limit(200)
      .catch((error) => {
        console.error(
          "[mAI Music] Lecture détail MusicTrack impossible :",
          error
        );
        return [] as MusicTrackRow[];
      }),
    db
      .select({ trackId: musicFavorite.trackId })
      .from(musicFavorite)
      .where(eq(musicFavorite.userId, userId)),
  ]);
  const favSet = new Set(favRows.map((f) => f.trackId));
  const catalog = mergeLocalAndDbTracks({
    dbRows: rows,
    favoriteIds: favSet,
    localTracks,
  });
  const target = catalog.find((t) => t.id === trackId || t.slug === trackId);
  if (!target) {
    return null;
  }
  return {
    similarMix: buildSimilarTrackMix(target, catalog, 12),
    track: target,
  };
}

export async function recordMusicTrackPlay(params: {
  userId: string;
  trackId: string;
  completed?: boolean;
}): Promise<boolean> {
  const db = await dbReady();
  const effectiveTrackId = await ensureLocalTrackInDb(params.trackId);
  const [found] = await db
    .select({ id: musicTrack.id })
    .from(musicTrack)
    .where(
      and(eq(musicTrack.id, effectiveTrackId), eq(musicTrack.isPublished, true))
    )
    .limit(1);
  if (!found) {
    return false;
  }
  await Promise.all([
    db.insert(musicPlayHistory).values({
      completed: Boolean(params.completed),
      trackId: effectiveTrackId,
      userId: params.userId,
    }),
    db
      .update(musicTrack)
      .set({ playCount: sql`${musicTrack.playCount} + 1` })
      .where(eq(musicTrack.id, effectiveTrackId)),
  ]);
  return true;
}

export async function listUserFavoriteTracks(
  userId: string
): Promise<MusicTrackDTO[]> {
  const db = await dbReady();
  const rows = await db
    .select({ track: musicTrack })
    .from(musicFavorite)
    .innerJoin(musicTrack, eq(musicFavorite.trackId, musicTrack.id))
    .where(
      and(eq(musicFavorite.userId, userId), eq(musicTrack.isPublished, true))
    )
    .orderBy(desc(musicFavorite.createdAt))
    .limit(200);
  return rows.map((r) => mapTrackRowToDto(r.track, { isFavorite: true }));
}

export async function setMusicTrackFavorite(params: {
  userId: string;
  trackId: string;
  favorite: boolean;
}): Promise<boolean> {
  const db = await dbReady();
  if (params.favorite) {
    const effectiveTrackId = await ensureLocalTrackInDb(params.trackId);
    const [exists] = await db
      .select({ id: musicTrack.id })
      .from(musicTrack)
      .where(
        and(
          eq(musicTrack.id, effectiveTrackId),
          eq(musicTrack.isPublished, true)
        )
      )
      .limit(1);
    if (!exists) return false;
    await db
      .insert(musicFavorite)
      .values({ trackId: effectiveTrackId, userId: params.userId })
      .onConflictDoNothing({
        target: [musicFavorite.userId, musicFavorite.trackId],
      });
    return true;
  }
  const effectiveTrackId = await ensureLocalTrackInDb(params.trackId);
  await db
    .delete(musicFavorite)
    .where(
      and(
        eq(musicFavorite.userId, params.userId),
        eq(musicFavorite.trackId, effectiveTrackId)
      )
    );
  return true;
}

export async function getMusicTrackMediaSources(params: {
  trackId: string;
  shareToken?: string | null;
  isAuthenticated: boolean;
}): Promise<{
  audioUrl: string;
  coverGifUrl: string | null;
  coverImageUrl: string | null;
} | null> {
  const directLocal = getLocalMusicTrackById(params.trackId);
  const db = await dbReady();
  const [row] = await db
    .select({
      audioUrl: musicTrack.audioUrl,
      coverGifUrl: musicTrack.coverGifUrl,
      coverImageUrl: musicTrack.coverImageUrl,
      id: musicTrack.id,
      isPublished: musicTrack.isPublished,
      slug: musicTrack.slug,
    })
    .from(musicTrack)
    .where(eq(musicTrack.id, params.trackId))
    .limit(1)
    .catch((error) => {
      console.error("[mAI Music] Lecture média MusicTrack impossible :", error);
      return [] as Array<{
        audioUrl: string;
        coverGifUrl: string | null;
        coverImageUrl: string | null;
        id: string;
        isPublished: boolean;
        slug: string;
      }>;
    });

  const matchedLocal =
    directLocal ?? (row ? getLocalMusicTrackBySlug(row.slug) : null);

  if (row && !row.isPublished && !matchedLocal) {
    return null;
  }
  if (!row && !matchedLocal) {
    return null;
  }

  const prioritizedSources = matchedLocal
    ? {
        audioUrl: matchedLocal.audioUrl,
        coverGifUrl: row?.coverGifUrl ?? null,
        coverImageUrl: matchedLocal.coverImageUrl,
      }
    : row
      ? {
          audioUrl: row.audioUrl,
          coverGifUrl: row.coverGifUrl,
          coverImageUrl: row.coverImageUrl,
        }
      : null;

  if (!prioritizedSources) {
    return null;
  }

  if (params.isAuthenticated) {
    return prioritizedSources;
  }

  if (!params.shareToken || !row) {
    return null;
  }
  const [membership] = await db
    .select({ id: musicPlaylistTrack.id })
    .from(musicPlaylistTrack)
    .innerJoin(
      musicPlaylist,
      eq(musicPlaylistTrack.playlistId, musicPlaylist.id)
    )
    .where(
      and(
        eq(musicPlaylistTrack.trackId, row.id),
        eq(musicPlaylist.shareToken, params.shareToken),
        eq(musicPlaylist.isPublic, true)
      )
    )
    .limit(1);

  if (!membership) {
    return null;
  }
  return prioritizedSources;
}
