import "server-only";

import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  musicFavorite,
  musicPlaylist,
  musicPlaylistTrack,
  musicTrack,
} from "@/lib/db/schema";
import type { MusicPlaylistDetailDTO, MusicPlaylistDTO } from "../types";
import {
  generateMusicShareToken,
  hydratePlaylistsSummaries,
  mapTrackRowToDto,
  resolveTrackIdsForDb,
} from "./shared";

/**
 * Requêtes SQL liées au cycle de vie des playlists mAI Music (CRUD, ordre,
 * duplication, transfert de pistes et liens publics partagés).
 */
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
    const normalizedIds = await resolveTrackIdsForDb(
      params.trackIds.slice(0, 100)
    );
    const validTracks = await db
      .select({ id: musicTrack.id })
      .from(musicTrack)
      .where(
        and(
          inArray(musicTrack.id, normalizedIds),
          eq(musicTrack.isPublished, true)
        )
      );
    const validIds = new Set(validTracks.map((t) => t.id));
    const ordered = normalizedIds.filter((id) => validIds.has(id));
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
    const normalizedAdds = await resolveTrackIdsForDb(idsToAdd.slice(0, 100));
    const validTracks = await db
      .select({ id: musicTrack.id })
      .from(musicTrack)
      .where(
        and(
          inArray(musicTrack.id, normalizedAdds),
          eq(musicTrack.isPublished, true)
        )
      );
    const validSet = new Set(validTracks.map((t) => t.id));
    const orderedAdds = normalizedAdds.filter((id) => validSet.has(id));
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

export async function duplicatePlaylistForUser(params: {
  playlistId: string;
  userId: string;
  title?: string;
}): Promise<MusicPlaylistDetailDTO | null> {
  const source = await getPlaylistDetail(params.playlistId, params.userId);
  if (!source) {
    return null;
  }
  return createUserPlaylist({
    description: source.description,
    isPublic: false,
    title: (params.title?.trim() || `${source.title} (copie)`).slice(0, 120),
    trackIds: source.tracks.map((t) => t.id),
    userId: params.userId,
  });
}

export async function transferPlaylistTracks(params: {
  mode: "copy" | "move";
  sourcePlaylistId: string;
  targetPlaylistId: string;
  trackIds: string[];
  userId: string;
}): Promise<{
  sourcePlaylist: MusicPlaylistDetailDTO | null;
  targetPlaylist: MusicPlaylistDetailDTO;
} | null> {
  if (
    params.trackIds.length === 0 ||
    params.sourcePlaylistId === params.targetPlaylistId
  ) {
    return null;
  }

  const db = await dbReady();
  const [source, target] = await Promise.all([
    getPlaylistDetail(params.sourcePlaylistId, params.userId),
    db
      .select()
      .from(musicPlaylist)
      .where(
        and(
          eq(musicPlaylist.id, params.targetPlaylistId),
          eq(musicPlaylist.userId, params.userId)
        )
      )
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  if (!source || !target) {
    return null;
  }
  if (params.mode === "move" && !source.isOwner) {
    return null;
  }

  const sourceTrackIds = new Set(source.tracks.map((t) => t.id));
  const validRequested = [...new Set(params.trackIds)].filter((id) =>
    sourceTrackIds.has(id)
  );
  if (validRequested.length === 0) {
    return null;
  }

  const updatedTarget = await updateUserPlaylist({
    addTrackIds: validRequested,
    playlistId: target.id,
    userId: params.userId,
  });
  if (!updatedTarget) {
    return null;
  }

  let updatedSource: MusicPlaylistDetailDTO | null = source;
  if (params.mode === "move") {
    updatedSource = await updateUserPlaylist({
      playlistId: source.id,
      removeTrackIds: validRequested,
      userId: params.userId,
    });
  }

  return {
    sourcePlaylist: updatedSource,
    targetPlaylist: updatedTarget,
  };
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
