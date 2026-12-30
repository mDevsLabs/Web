import "server-only";

import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import {
  mprojectsImageGenerations,
  mprojectsSpeechGenerations,
  musicPlaylist,
  musicTrack,
  usageEvent,
} from "@/lib/db/schema";
import { trackMatchesSearchTerms } from "@/lib/music/catalog-merge";
import { listLocalMusicTracks } from "@/lib/music/local-catalog";
import { formatMusicDuration, labelForMood } from "@/lib/music/types";
import {
  excerpt,
  matchAllTerms,
  relevance,
  type SourceResolver,
  toDate,
  toNumber,
  totalColumn,
} from "../helpers";
import { getSearchReadDb } from "./read-db";

// ── Modèles utilisés (statistiques) ─────────────────────────────────────────

export const statsSource: SourceResolver = {
  key: "stats",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    // Agrégat : un modèle est un HIT, pas une ligne. `count(*) OVER ()` est donc
    // posé APRÈS le regroupement — il compte les groupes, c'est-à-dire les
    // modèles distincts qui correspondent.
    const rows = await database
      .select({
        model: usageEvent.model,
        tokens: sql<string>`sum(${usageEvent.totalTokens})::text`,
        total: totalColumn(),
      })
      .from(usageEvent)
      .where(
        and(
          inArray(usageEvent.userId, ctx.userIds),
          eq(usageEvent.isGhostMode, false),
          matchAllTerms(terms, (term) => [
            sql`${usageEvent.model} ILIKE ${term.like}`,
          ])
        )
      )
      .groupBy(usageEvent.model)
      .orderBy(sql`sum(${usageEvent.totalTokens}) DESC`)
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: "/settings/statistiques",
        id: row.model ?? "inconnu",
        meta: `${toNumber(row.tokens).toLocaleString("fr-FR")} tokens`,
        source: "stats" as const,
        subtitle: "Consommation cumulée",
        title: row.model ?? "inconnu",
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Générations d'images ───────────────────────────────────────────────────

export const imageSource: SourceResolver = {
  key: "image",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        createdAt: mprojectsImageGenerations.createdAt,
        id: mprojectsImageGenerations.id,
        model: mprojectsImageGenerations.model,
        prompt:
          sql<string>`left(COALESCE(${mprojectsImageGenerations.prompt}, ''), 240)`.as(
            "prompt"
          ),
        title: mprojectsImageGenerations.title,
        total: totalColumn(),
      })
      .from(mprojectsImageGenerations)
      .where(
        and(
          inArray(mprojectsImageGenerations.userId, ctx.userIds),
          matchAllTerms(terms, (term) => [
            sql`${mprojectsImageGenerations.prompt} ILIKE ${term.like}`,
            sql`${mprojectsImageGenerations.title} ILIKE ${term.like}`,
            sql`${mprojectsImageGenerations.model} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(desc(mprojectsImageGenerations.createdAt))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: "/images",
        id: row.id,
        meta: toDate(row.createdAt),
        source: "image" as const,
        subtitle: row.model,
        title: row.title || excerpt(row.prompt, 80),
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── Générations audio ──────────────────────────────────────────────────────

export const audioSource: SourceResolver = {
  key: "audio",
  search: async (ctx, terms) => {
    const database = getSearchReadDb();
    const rows = await database
      .select({
        createdAt: mprojectsSpeechGenerations.createdAt,
        id: mprojectsSpeechGenerations.id,
        inputText:
          sql<string>`left(COALESCE(${mprojectsSpeechGenerations.inputText}, ''), 240)`.as(
            "input_text"
          ),
        model: mprojectsSpeechGenerations.model,
        title: mprojectsSpeechGenerations.title,
        total: totalColumn(),
        voice: mprojectsSpeechGenerations.voice,
      })
      .from(mprojectsSpeechGenerations)
      .where(
        and(
          inArray(mprojectsSpeechGenerations.userId, ctx.userIds),
          matchAllTerms(terms, (term) => [
            sql`${mprojectsSpeechGenerations.inputText} ILIKE ${term.like}`,
            sql`${mprojectsSpeechGenerations.title} ILIKE ${term.like}`,
            sql`${mprojectsSpeechGenerations.model} ILIKE ${term.like}`,
          ])
        )
      )
      .orderBy(desc(mprojectsSpeechGenerations.createdAt))
      .limit(ctx.limit)
      .offset(ctx.offset);

    return {
      capped: rows.length === ctx.limit,
      hits: rows.map((row) => ({
        href: "/audio",
        id: String(row.id),
        meta: toDate(row.createdAt),
        source: "audio" as const,
        subtitle: [row.model, row.voice].filter(Boolean).join(" · "),
        title: row.title || excerpt(row.inputText, 80),
      })),
      total: toNumber(rows[0]?.total),
    };
  },
};

// ── mAI Music (pistes publiées & playlists accessibles) ────────────────────

export const musicSource: SourceResolver = {
  key: "music",
  search: async (ctx, terms) => {
    const rawTerms = terms.map((term) => term.raw);
    const localTracks = listLocalMusicTracks();
    const database = getSearchReadDb();

    const [dbTracks, playlists] = await Promise.all([
      database
        .select({
          album: musicTrack.album,
          description: musicTrack.description,
          durationSeconds: musicTrack.durationSeconds,
          genre: musicTrack.genre,
          id: musicTrack.id,
          mood: musicTrack.mood,
          slug: musicTrack.slug,
          tags: musicTrack.tags,
          title: musicTrack.title,
        })
        .from(musicTrack)
        .where(
          and(
            eq(musicTrack.isPublished, true),
            matchAllTerms(terms, (term) => [
              sql`${musicTrack.title} ILIKE ${term.like}`,
              sql`${musicTrack.album} ILIKE ${term.like}`,
              sql`${musicTrack.genre} ILIKE ${term.like}`,
              sql`${musicTrack.mood} ILIKE ${term.like}`,
              sql`${musicTrack.description} ILIKE ${term.like}`,
              sql`${musicTrack.tags}::text ILIKE ${term.like}`,
            ])
          )
        )
        .orderBy(...relevance(sql`${musicTrack.title}`, terms))
        .limit(Math.min(100, ctx.offset + ctx.limit + 20))
        .catch((error) => {
          console.error(
            "[mAI] Recherche interne : lecture MusicTrack impossible :",
            error instanceof Error ? error.message : error
          );
          return [] as Array<{
            album: string | null;
            description: string | null;
            durationSeconds: number;
            genre: string;
            id: string;
            mood: string;
            slug: string;
            tags: unknown;
            title: string;
          }>;
        }),
      database
        .select({
          description: musicPlaylist.description,
          id: musicPlaylist.id,
          isOfficial: musicPlaylist.isOfficial,
          title: musicPlaylist.title,
        })
        .from(musicPlaylist)
        .where(
          and(
            or(
              eq(musicPlaylist.isOfficial, true),
              inArray(musicPlaylist.userId, ctx.userIds)
            ),
            matchAllTerms(terms, (term) => [
              sql`${musicPlaylist.title} ILIKE ${term.like}`,
              sql`${musicPlaylist.description} ILIKE ${term.like}`,
            ])
          )
        )
        .orderBy(...relevance(sql`${musicPlaylist.title}`, terms))
        .limit(50)
        .catch((error) => {
          console.error(
            "[mAI] Recherche interne : lecture MusicPlaylist impossible :",
            error instanceof Error ? error.message : error
          );
          return [] as Array<{
            description: string | null;
            id: string;
            isOfficial: boolean;
            title: string;
          }>;
        }),
    ]);

    const dbBySlug = new Map<string, (typeof dbTracks)[number]>();
    for (const row of dbTracks) {
      dbBySlug.set(row.slug, row);
    }

    const localSlugs = new Set<string>();
    const trackHits: Array<{
      href: string;
      id: string;
      meta: string;
      source: "music";
      subtitle: string;
      title: string;
    }> = [];

    for (const local of localTracks) {
      localSlugs.add(local.slug);
      if (!trackMatchesSearchTerms(local, rawTerms)) {
        continue;
      }
      const existingDb = dbBySlug.get(local.slug);
      const effectiveId = existingDb?.id ?? local.id;
      trackHits.push({
        href: `/music/search?q=${encodeURIComponent(local.title)}`,
        id: `track:${effectiveId}`,
        meta: `${local.genre} · ${formatMusicDuration(local.durationSeconds)}`,
        source: "music" as const,
        subtitle: excerpt(local.description, 100),
        title: local.title,
      });
    }

    for (const row of dbTracks) {
      if (localSlugs.has(row.slug)) {
        continue;
      }
      trackHits.push({
        href: `/music/search?q=${encodeURIComponent(row.title)}`,
        id: `track:${row.id}`,
        meta: `${row.genre} · ${formatMusicDuration(row.durationSeconds)}`,
        source: "music" as const,
        subtitle: row.description
          ? excerpt(row.description, 100)
          : [row.album, labelForMood(row.mood)].filter(Boolean).join(" · "),
        title: row.title,
      });
    }

    const playlistHits = playlists.map((row) => ({
      href: `/music/playlists/${row.id}`,
      id: `playlist:${row.id}`,
      meta: row.isOfficial ? "Playlist officielle" : "Playlist",
      source: "music" as const,
      subtitle: row.description
        ? excerpt(row.description, 100)
        : "Playlist mAI Music",
      title: row.title,
    }));

    const allHits = [...trackHits, ...playlistHits];
    const total = allHits.length;
    const hits = allHits.slice(ctx.offset, ctx.offset + ctx.limit);
    return {
      capped: total > ctx.offset + hits.length,
      hits,
      total,
    };
  },
};
