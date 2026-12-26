import "server-only";

import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  type MusicPlaylistRow,
  type MusicTrackRow,
  musicFavorite,
  musicPlayHistory,
  musicPlaylist,
  musicPlaylistTrack,
  musicTrack,
} from "@/lib/db/schema";
import { buildAutomaticMixes, buildSimilarTrackMix } from "./mix-engine";
import {
  labelForMood,
  MUSIC_MOODS,
  type MusicHomePayload,
  type MusicMixDTO,
  type MusicPlaylistDetailDTO,
  type MusicPlaylistDTO,
  type MusicTrackDTO,
  musicAudioProxyUrl,
  musicCoverProxyUrl,
  musicGifProxyUrl,
} from "./types";

function mapTrackRowToDto(
  row: MusicTrackRow,
  options: { isFavorite?: boolean; shareToken?: string } = {}
): MusicTrackDTO {
  return {
    album: row.album ?? null,
    artist: row.artist,
    audioSrc: musicAudioProxyUrl(row.id, options.shareToken),
    bpm: row.bpm ?? null,
    coverGifSrc: row.coverGifUrl
      ? musicGifProxyUrl(row.id, options.shareToken)
      : null,
    coverSrc: row.coverImageUrl
      ? musicCoverProxyUrl(row.id, options.shareToken)
      : null,
    createdAt: row.createdAt.toISOString(),
    description: row.description ?? null,
    durationSeconds: row.durationSeconds,
    genre: row.genre,
    id: row.id,
    isFavorite: options.isFavorite,
    isFeatured: row.isFeatured,
    mood: row.mood,
    playCount: row.playCount,
    slug: row.slug,
    tags: Array.isArray(row.tags) ? row.tags : [],
    title: row.title,
  };
}

function generateMusicShareToken(): string {
  return randomBytes(18).toString("base64url");
}

async function hydratePlaylistsSummaries(
  rows: MusicPlaylistRow[],
  currentUserId: string | null
): Promise<MusicPlaylistDTO[]> {
  if (rows.length === 0) {
    return [];
  }
  const db = await dbReady();
  const ids = rows.map((r) => r.id);
  const items = await db
    .select({
      coverImageUrl: musicTrack.coverImageUrl,
      durationSeconds: musicTrack.durationSeconds,
      playlistId: musicPlaylistTrack.playlistId,
      position: musicPlaylistTrack.position,
      trackId: musicTrack.id,
    })
    .from(musicPlaylistTrack)
    .innerJoin(musicTrack, eq(musicPlaylistTrack.trackId, musicTrack.id))
    .where(
      and(
        inArray(musicPlaylistTrack.playlistId, ids),
        eq(musicTrack.isPublished, true)
      )
    )
    .orderBy(asc(musicPlaylistTrack.position));

  const statsByPlaylist = new Map<
    string,
    { count: number; duration: number; covers: string[] }
  >();
  for (const item of items) {
    const entry = statsByPlaylist.get(item.playlistId) ?? {
      count: 0,
      covers: [],
      duration: 0,
    };
    entry.count += 1;
    entry.duration += item.durationSeconds ?? 0;
    if (item.coverImageUrl && entry.covers.length < 4) {
      entry.covers.push(musicCoverProxyUrl(item.trackId));
    }
    statsByPlaylist.set(item.playlistId, entry);
  }

  return rows.map((row) => {
    const stats = statsByPlaylist.get(row.id) ?? {
      count: 0,
      covers: [],
      duration: 0,
    };
    const isOwner = Boolean(currentUserId && row.userId === currentUserId);
    return {
      coverSrc: stats.covers[0] ?? null,
      createdAt: row.createdAt.toISOString(),
      description: row.description ?? null,
      id: row.id,
      isOfficial: row.isOfficial,
      isOwner,
      isPublic: row.isPublic,
      previewCovers: stats.covers,
      shareToken: isOwner || row.isPublic ? (row.shareToken ?? null) : null,
      title: row.title,
      totalDurationSeconds: stats.duration,
      trackCount: stats.count,
      updatedAt: row.updatedAt.toISOString(),
    };
  });
}

export async function getMusicHomeData(
  userId: string
): Promise<MusicHomePayload> {
  const db = await dbReady();
  const [tracksRows, favRows, historyRows, playlistRows] = await Promise.all([
    db
      .select()
      .from(musicTrack)
      .where(eq(musicTrack.isPublished, true))
      .orderBy(desc(musicTrack.createdAt))
      .limit(200),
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
        or(eq(musicPlaylist.isOfficial, true), eq(musicPlaylist.userId, userId))
      )
      .orderBy(desc(musicPlaylist.updatedAt))
      .limit(80),
  ]);

  const favSet = new Set(favRows.map((f) => f.trackId));
  const catalog = tracksRows.map((row) =>
    mapTrackRowToDto(row, { isFavorite: favSet.has(row.id) })
  );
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
  const recentAdditions = catalog.slice(0, 12);
  const topTracks = [...catalog]
    .sort((a, b) => b.playCount - a.playCount)
    .slice(0, 10);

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
    mixes,
    moods,
    officialPlaylists,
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
  const db = await dbReady();
  const limit = Math.min(100, Math.max(1, params.limit ?? 50));
  const [rows, favRows] = await Promise.all([
    db
      .select()
      .from(musicTrack)
      .where(eq(musicTrack.isPublished, true))
      .orderBy(desc(musicTrack.createdAt))
      .limit(300),
    db
      .select({ trackId: musicFavorite.trackId })
      .from(musicFavorite)
      .where(eq(musicFavorite.userId, params.userId)),
  ]);
  const favSet = new Set(favRows.map((f) => f.trackId));
  const q = (params.query ?? "").trim().toLowerCase();
  const genreFilter = (params.genre ?? "").trim().toLowerCase();
  const moodFilter = (params.mood ?? "").trim().toLowerCase();

  let filtered = rows.filter((row) => {
    if (genreFilter && row.genre.toLowerCase() !== genreFilter) {
      return false;
    }
    if (moodFilter && row.mood.toLowerCase() !== moodFilter) {
      return false;
    }
    if (
      params.minBpm !== undefined &&
      (row.bpm === null || row.bpm < params.minBpm)
    ) {
      return false;
    }
    if (
      params.maxBpm !== undefined &&
      (row.bpm === null || row.bpm > params.maxBpm)
    ) {
      return false;
    }
    if (!q) {
      return true;
    }
    const tagsStr = Array.isArray(row.tags) ? row.tags.join(" ") : "";
    const haystack = [
      row.title,
      row.artist,
      row.album ?? "",
      row.genre,
      row.mood,
      row.description ?? "",
      tagsStr,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });

  if (params.sort === "popular") {
    filtered = filtered.sort((a, b) => b.playCount - a.playCount);
  } else if (params.sort === "title") {
    filtered = filtered.sort((a, b) => a.title.localeCompare(b.title, "fr"));
  } else if (params.sort === "bpm") {
    filtered = filtered.sort((a, b) => (b.bpm ?? 0) - (a.bpm ?? 0));
  }

  return filtered
    .slice(0, limit)
    .map((row) => mapTrackRowToDto(row, { isFavorite: favSet.has(row.id) }));
}

export async function getMusicTrackDetail(
  trackId: string,
  userId: string
): Promise<{ track: MusicTrackDTO; similarMix: MusicMixDTO } | null> {
  const db = await dbReady();
  const [rows, favRows] = await Promise.all([
    db
      .select()
      .from(musicTrack)
      .where(eq(musicTrack.isPublished, true))
      .orderBy(desc(musicTrack.playCount))
      .limit(200),
    db
      .select({ trackId: musicFavorite.trackId })
      .from(musicFavorite)
      .where(eq(musicFavorite.userId, userId)),
  ]);
  const favSet = new Set(favRows.map((f) => f.trackId));
  const catalog = rows.map((row) =>
    mapTrackRowToDto(row, { isFavorite: favSet.has(row.id) })
  );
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
  const [found] = await db
    .select({ id: musicTrack.id })
    .from(musicTrack)
    .where(
      and(eq(musicTrack.id, params.trackId), eq(musicTrack.isPublished, true))
    )
    .limit(1);
  if (!found) {
    return false;
  }
  await Promise.all([
    db.insert(musicPlayHistory).values({
      completed: Boolean(params.completed),
      trackId: params.trackId,
      userId: params.userId,
    }),
    db
      .update(musicTrack)
      .set({ playCount: sql`${musicTrack.playCount} + 1` })
      .where(eq(musicTrack.id, params.trackId)),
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
    const [exists] = await db
      .select({ id: musicTrack.id })
      .from(musicTrack)
      .where(
        and(eq(musicTrack.id, params.trackId), eq(musicTrack.isPublished, true))
      )
      .limit(1);
    if (!exists) return false;
    await db
      .insert(musicFavorite)
      .values({ trackId: params.trackId, userId: params.userId })
      .onConflictDoNothing({
        target: [musicFavorite.userId, musicFavorite.trackId],
      });
    return true;
  }
  await db
    .delete(musicFavorite)
    .where(
      and(
        eq(musicFavorite.userId, params.userId),
        eq(musicFavorite.trackId, params.trackId)
      )
    );
  return true;
}

export async function listVisiblePlaylists(
  userId: string
): Promise<MusicPlaylistDTO[]> {
  const db = await dbReady();
  const rows = await db
    .select()
    .from(musicPlaylist)
    .where(
      or(eq(musicPlaylist.userId, userId), eq(musicPlaylist.isOfficial, true))
    )
    .orderBy(desc(musicPlaylist.updatedAt))
    .limit(100);
  return hydratePlaylistsSummaries(rows, userId);
}

export async function createUserPlaylist(params: {
  userId: string;
  title: string;
  description?: string | null;
  isPublic?: boolean;
  trackIds?: string[];
}): Promise<MusicPlaylistDetailDTO> {
  const db = await dbReady();
  const isPublic = Boolean(params.isPublic);
  const [created] = await db
    .insert(musicPlaylist)
    .values({
      description: params.description?.trim() || null,
      isOfficial: false,
      isPublic,
      shareToken: isPublic ? generateMusicShareToken() : null,
      title: params.title.trim().slice(0, 120),
      userId: params.userId,
    })
    .returning();

  if (params.trackIds && params.trackIds.length > 0) {
    const validTracks = await db
      .select({ id: musicTrack.id })
      .from(musicTrack)
      .where(
        and(
          inArray(musicTrack.id, params.trackIds.slice(0, 100)),
          eq(musicTrack.isPublished, true)
        )
      );
    const validIds = new Set(validTracks.map((t) => t.id));
    const ordered = params.trackIds.filter((id) => validIds.has(id));
    if (ordered.length > 0) {
      await db
        .insert(musicPlaylistTrack)
        .values(
          ordered.map((trackId, index) => ({
            addedByUserId: params.userId,
            playlistId: created.id,
            position: index,
            trackId,
          }))
        )
        .onConflictDoNothing({
          target: [musicPlaylistTrack.playlistId, musicPlaylistTrack.trackId],
        });
    }
  }

  const detail = await getPlaylistDetail(created.id, params.userId);
  if (!detail) {
    throw new Error("Playlist créée introuvable.");
  }
  return detail;
}

export async function getPlaylistDetail(
  playlistId: string,
  userId: string
): Promise<MusicPlaylistDetailDTO | null> {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(musicPlaylist)
    .where(eq(musicPlaylist.id, playlistId))
    .limit(1);
  if (!row) {
    return null;
  }
  const canRead = row.userId === userId || row.isOfficial || row.isPublic;
  if (!canRead) {
    return null;
  }

  const [summaryList, trackRows, favRows] = await Promise.all([
    hydratePlaylistsSummaries([row], userId),
    db
      .select({
        position: musicPlaylistTrack.position,
        track: musicTrack,
      })
      .from(musicPlaylistTrack)
      .innerJoin(musicTrack, eq(musicPlaylistTrack.trackId, musicTrack.id))
      .where(
        and(
          eq(musicPlaylistTrack.playlistId, row.id),
          eq(musicTrack.isPublished, true)
        )
      )
      .orderBy(asc(musicPlaylistTrack.position)),
    db
      .select({ trackId: musicFavorite.trackId })
      .from(musicFavorite)
      .where(eq(musicFavorite.userId, userId)),
  ]);
  const favSet = new Set(favRows.map((f) => f.trackId));
  return {
    ...summaryList[0],
    tracks: trackRows.map((item) =>
      mapTrackRowToDto(item.track, { isFavorite: favSet.has(item.track.id) })
    ),
  };
}

export async function updateUserPlaylist(params: {
  userId: string;
  playlistId: string;
  title?: string;
  description?: string | null;
  isPublic?: boolean;
  regenerateShareToken?: boolean;
  addTrackId?: string;
  addTrackIds?: string[];
  removeTrackId?: string;
  removeTrackIds?: string[];
  orderedTrackIds?: string[];
}): Promise<MusicPlaylistDetailDTO | null> {
  const db = await dbReady();
  const [existing] = await db
    .select()
    .from(musicPlaylist)
    .where(
      and(
        eq(musicPlaylist.id, params.playlistId),
        eq(musicPlaylist.userId, params.userId)
      )
    )
    .limit(1);
  if (!existing) {
    return null;
  }

  const nextIsPublic =
    params.isPublic === undefined ? existing.isPublic : params.isPublic;
  let nextShareToken = existing.shareToken;
  if (!nextIsPublic) {
    nextShareToken = null;
  } else if (params.regenerateShareToken || !nextShareToken) {
    nextShareToken = generateMusicShareToken();
  }

  await db
    .update(musicPlaylist)
    .set({
      description:
        params.description === undefined
          ? existing.description
          : params.description?.trim() || null,
      isPublic: nextIsPublic,
      shareToken: nextShareToken,
      title:
        params.title === undefined
          ? existing.title
          : params.title.trim().slice(0, 120) || existing.title,
      updatedAt: new Date(),
    })
    .where(eq(musicPlaylist.id, existing.id));

  const idsToAdd = [
    ...(params.addTrackId ? [params.addTrackId] : []),
    ...(params.addTrackIds ?? []),
  ].filter((id, idx, arr) => Boolean(id) && arr.indexOf(id) === idx);

  if (idsToAdd.length > 0) {
    const validTracks = await db
      .select({ id: musicTrack.id })
      .from(musicTrack)
      .where(
        and(
          inArray(musicTrack.id, idsToAdd.slice(0, 100)),
          eq(musicTrack.isPublished, true)
        )
      );
    const validSet = new Set(validTracks.map((t) => t.id));
    const orderedAdds = idsToAdd.filter((id) => validSet.has(id));
    if (orderedAdds.length > 0) {
      const existingTracks = await db
        .select({ position: musicPlaylistTrack.position })
        .from(musicPlaylistTrack)
        .where(eq(musicPlaylistTrack.playlistId, existing.id));
      const maxPos = existingTracks.reduce(
        (max, row) => Math.max(max, row.position),
        -1
      );
      await db
        .insert(musicPlaylistTrack)
        .values(
          orderedAdds.map((trackId, index) => ({
            addedByUserId: params.userId,
            playlistId: existing.id,
            position: maxPos + 1 + index,
            trackId,
          }))
        )
        .onConflictDoNothing({
          target: [musicPlaylistTrack.playlistId, musicPlaylistTrack.trackId],
        });
    }
  }

  const idsToRemove = [
    ...(params.removeTrackId ? [params.removeTrackId] : []),
    ...(params.removeTrackIds ?? []),
  ].filter((id, idx, arr) => Boolean(id) && arr.indexOf(id) === idx);

  if (idsToRemove.length > 0) {
    await db
      .delete(musicPlaylistTrack)
      .where(
        and(
          eq(musicPlaylistTrack.playlistId, existing.id),
          inArray(musicPlaylistTrack.trackId, idsToRemove.slice(0, 100))
        )
      );
  }

  if (params.orderedTrackIds && params.orderedTrackIds.length > 0) {
    await Promise.all(
      params.orderedTrackIds.map((trackId, index) =>
        db
          .update(musicPlaylistTrack)
          .set({ position: index })
          .where(
            and(
              eq(musicPlaylistTrack.playlistId, existing.id),
              eq(musicPlaylistTrack.trackId, trackId)
            )
          )
      )
    );
  }

  return getPlaylistDetail(existing.id, params.userId);
}

export async function deleteUserPlaylist(
  playlistId: string,
  userId: string
): Promise<boolean> {
  const db = await dbReady();
  const deleted = await db
    .delete(musicPlaylist)
    .where(
      and(
        eq(musicPlaylist.id, playlistId),
        eq(musicPlaylist.userId, userId),
        eq(musicPlaylist.isOfficial, false)
      )
    )
    .returning({ id: musicPlaylist.id });
  return deleted.length > 0;
}

export async function getSharedPlaylistByToken(
  shareToken: string
): Promise<MusicPlaylistDetailDTO | null> {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(musicPlaylist)
    .where(
      and(
        eq(musicPlaylist.shareToken, shareToken),
        eq(musicPlaylist.isPublic, true)
      )
    )
    .limit(1);
  if (!row) {
    return null;
  }

  const [summaryList, trackRows] = await Promise.all([
    hydratePlaylistsSummaries([row], null),
    db
      .select({
        position: musicPlaylistTrack.position,
        track: musicTrack,
      })
      .from(musicPlaylistTrack)
      .innerJoin(musicTrack, eq(musicPlaylistTrack.trackId, musicTrack.id))
      .where(
        and(
          eq(musicPlaylistTrack.playlistId, row.id),
          eq(musicTrack.isPublished, true)
        )
      )
      .orderBy(asc(musicPlaylistTrack.position)),
  ]);

  return {
    ...summaryList[0],
    shareToken,
    tracks: trackRows.map((item) =>
      mapTrackRowToDto(item.track, { shareToken })
    ),
  };
}

export async function cloneSharedPlaylistForUser(params: {
  shareToken: string;
  userId: string;
}): Promise<MusicPlaylistDetailDTO | null> {
  const shared = await getSharedPlaylistByToken(params.shareToken);
  if (!shared) {
    return null;
  }
  return createUserPlaylist({
    description: shared.description,
    isPublic: false,
    title: `${shared.title} (copie)`.slice(0, 120),
    trackIds: shared.tracks.map((t) => t.id),
    userId: params.userId,
  });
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
  const db = await dbReady();
  const [row] = await db
    .select({
      audioUrl: musicTrack.audioUrl,
      coverGifUrl: musicTrack.coverGifUrl,
      coverImageUrl: musicTrack.coverImageUrl,
      id: musicTrack.id,
      isPublished: musicTrack.isPublished,
    })
    .from(musicTrack)
    .where(eq(musicTrack.id, params.trackId))
    .limit(1);

  if (!row?.isPublished) {
    return null;
  }

  if (params.isAuthenticated) {
    return {
      audioUrl: row.audioUrl,
      coverGifUrl: row.coverGifUrl,
      coverImageUrl: row.coverImageUrl,
    };
  }

  // Visiteur non connecté : autorisé uniquement via un jeton de partage public
  // valide contenant effectivement cette piste.
  if (!params.shareToken) {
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
  return {
    audioUrl: row.audioUrl,
    coverGifUrl: row.coverGifUrl,
    coverImageUrl: row.coverImageUrl,
  };
}
