import "server-only";

import { randomBytes } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  type MusicPlaylistRow,
  type MusicTrackRow,
  musicPlaylistTrack,
  musicTrack,
} from "@/lib/db/schema";
import { mapDbTrackToDto, mapLocalTrackToDto } from "../catalog-merge";
import {
  getLocalMusicTrackById,
  getLocalMusicTrackBySlug,
} from "../local-catalog";
import {
  type MusicPlaylistDTO,
  type MusicTrackDTO,
  musicCoverProxyUrl,
} from "../types";

/**
 * Helpers internes partagés entre les modules de requêtes mAI Music
 * (`queries.ts` et `queries/playlists.ts`).
 */
export function mapTrackRowToDto(
  row: MusicTrackRow,
  options: { isFavorite?: boolean; shareToken?: string } = {}
): MusicTrackDTO {
  const local = getLocalMusicTrackBySlug(row.slug);
  if (local) {
    return mapLocalTrackToDto(local, {
      dbRow: row,
      isFavorite: options.isFavorite,
      shareToken: options.shareToken,
    });
  }
  return mapDbTrackToDto(row, options);
}

/**
 * S'assure qu'une piste issue de `public/music/` dispose d'une ligne `MusicTrack`
 * en base afin de satisfaire les clés étrangères.
 */
export async function ensureLocalTrackInDb(trackId: string): Promise<string> {
  const local = getLocalMusicTrackById(trackId);
  if (!local) {
    return trackId;
  }

  const db = await dbReady();
  const [existingBySlug] = await db
    .select({ id: musicTrack.id })
    .from(musicTrack)
    .where(eq(musicTrack.slug, local.slug))
    .limit(1);
  if (existingBySlug) {
    return existingBySlug.id;
  }

  await db
    .insert(musicTrack)
    .values({
      album: local.album,
      audioUrl: local.audioUrl,
      bpm: local.bpm,
      coverImageUrl: local.coverImageUrl,
      description: local.description,
      durationSeconds: local.durationSeconds,
      genre: local.genre,
      id: local.id,
      isFeatured: local.isFeatured,
      isPublished: true,
      mood: local.mood,
      slug: local.slug,
      tags: local.tags,
      title: local.title,
    })
    .onConflictDoNothing();

  const [resolved] = await db
    .select({ id: musicTrack.id })
    .from(musicTrack)
    .where(eq(musicTrack.slug, local.slug))
    .limit(1);
  return resolved?.id ?? local.id;
}

export async function resolveTrackIdsForDb(
  trackIds: readonly string[]
): Promise<string[]> {
  const resolved: string[] = [];
  for (const rawId of trackIds) {
    resolved.push(await ensureLocalTrackInDb(rawId));
  }
  return [...new Set(resolved)];
}

export function generateMusicShareToken(): string {
  return randomBytes(18).toString("base64url");
}

export async function hydratePlaylistsSummaries(
  rows: MusicPlaylistRow[],
  currentUserId: string | null
): Promise<MusicPlaylistDTO[]> {
  if (rows.length === 0) {
    return [];
  }
  const db = await dbReady();
  const ids = rows.map((r) => r.id);
  const aggRows = await db
    .select({
      coverTrackIds: sql<string[]>`COALESCE(
        (ARRAY_AGG(${musicTrack.id}::text ORDER BY ${musicPlaylistTrack.position} ASC)
          FILTER (WHERE ${musicTrack.coverImageUrl} IS NOT NULL))[1:4],
        ARRAY[]::text[]
      )`,
      playlistId: musicPlaylistTrack.playlistId,
      totalDurationSeconds: sql<number>`COALESCE(SUM(${musicTrack.durationSeconds}), 0)::int`,
      trackCount: sql<number>`COUNT(*)::int`,
    })
    .from(musicPlaylistTrack)
    .innerJoin(musicTrack, eq(musicPlaylistTrack.trackId, musicTrack.id))
    .where(
      and(
        inArray(musicPlaylistTrack.playlistId, ids),
        eq(musicTrack.isPublished, true)
      )
    )
    .groupBy(musicPlaylistTrack.playlistId);

  const statsByPlaylist = new Map<
    string,
    { count: number; duration: number; covers: string[] }
  >();
  for (const agg of aggRows) {
    const coverIds = Array.isArray(agg.coverTrackIds)
      ? agg.coverTrackIds.slice(0, 4)
      : [];
    statsByPlaylist.set(agg.playlistId, {
      count: Number(agg.trackCount ?? 0),
      covers: coverIds.map((id) => musicCoverProxyUrl(String(id))),
      duration: Number(agg.totalDurationSeconds ?? 0),
    });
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
