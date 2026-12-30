import type { InferSelectModel } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Schéma de la sous-application mAI Music :
 * - `MusicTrack` : catalogue des pistes créées par mAI (audio .mp3 en URL HTTPS
 *   ou sentinel local `public/music/`, pochette image ou extraite du MP3),
 *   alimenté prioritairement par `public/music/` puis en base ou via
 *   `scripts/admin.ts`. La colonne historique `artist` est conservée en base
 *   pour compatibilité additive mais n'est plus exposée ni modifiée par l'app.
 * - `MusicPlaylist` & `MusicPlaylistTrack` : playlists officielles mAI et
 *   playlists personnelles avec partage public par jeton (`shareToken`).
 * - `MusicFavorite` & `MusicPlayHistory` : titres aimés et historique d'écoute
 *   servant aux widgets d'accueil et aux mix automatiques.
 */

export const musicTrack = pgTable(
  "MusicTrack",
  {
    album: text("album"),
    artist: text("artist").notNull().default("mAI Studio"),
    audioUrl: text("audioUrl").notNull(),
    bpm: integer("bpm"),
    coverGifUrl: text("coverGifUrl"),
    coverImageUrl: text("coverImageUrl"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    description: text("description"),
    durationSeconds: integer("durationSeconds").notNull().default(0),
    genre: varchar("genre", { length: 64 }).notNull().default("Électro"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isFeatured: boolean("isFeatured").notNull().default(false),
    isPublished: boolean("isPublished").notNull().default(true),
    mood: varchar("mood", { length: 64 }).notNull().default("focus"),
    playCount: integer("playCount").notNull().default(0),
    slug: varchar("slug", { length: 120 }).notNull(),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    title: text("title").notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    featuredIdx: index("MusicTrack_isFeatured_idx").on(table.isFeatured),
    genreMoodIdx: index("MusicTrack_genre_mood_idx").on(
      table.genre,
      table.mood
    ),
    publishedCreatedIdx: index("MusicTrack_isPublished_createdAt_idx").on(
      table.isPublished,
      table.createdAt
    ),
    slugUnique: uniqueIndex("MusicTrack_slug_key").on(table.slug),
  })
);

export type MusicTrackRow = InferSelectModel<typeof musicTrack>;

export const musicPlaylist = pgTable(
  "MusicPlaylist",
  {
    coverImageUrl: text("coverImageUrl"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    description: text("description"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isOfficial: boolean("isOfficial").notNull().default(false),
    isPublic: boolean("isPublic").notNull().default(false),
    shareToken: varchar("shareToken", { length: 48 }),
    title: text("title").notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId"),
  },
  (table) => ({
    officialIdx: index("MusicPlaylist_isOfficial_idx").on(table.isOfficial),
    shareTokenUnique: uniqueIndex("MusicPlaylist_shareToken_key").on(
      table.shareToken
    ),
    userIdIdx: index("MusicPlaylist_userId_idx").on(table.userId),
  })
);

export type MusicPlaylistRow = InferSelectModel<typeof musicPlaylist>;

export const musicPlaylistTrack = pgTable(
  "MusicPlaylistTrack",
  {
    addedAt: timestamp("addedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    addedByUserId: text("addedByUserId"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    playlistId: uuid("playlistId")
      .notNull()
      .references(() => musicPlaylist.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    trackId: uuid("trackId")
      .notNull()
      .references(() => musicTrack.id, { onDelete: "cascade" }),
  },
  (table) => ({
    playlistPositionIdx: index("MusicPlaylistTrack_playlistId_position_idx").on(
      table.playlistId,
      table.position
    ),
    playlistTrackUnique: uniqueIndex(
      "MusicPlaylistTrack_playlistId_trackId_key"
    ).on(table.playlistId, table.trackId),
  })
);

export type MusicPlaylistTrackRow = InferSelectModel<typeof musicPlaylistTrack>;

export const musicFavorite = pgTable(
  "MusicFavorite",
  {
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    trackId: uuid("trackId")
      .notNull()
      .references(() => musicTrack.id, { onDelete: "cascade" }),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userIdx: index("MusicFavorite_userId_idx").on(table.userId),
    userTrackUnique: uniqueIndex("MusicFavorite_userId_trackId_key").on(
      table.userId,
      table.trackId
    ),
  })
);

export type MusicFavoriteRow = InferSelectModel<typeof musicFavorite>;

export const musicPlayHistory = pgTable(
  "MusicPlayHistory",
  {
    completed: boolean("completed").notNull().default(false),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    playedAt: timestamp("playedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    trackId: uuid("trackId")
      .notNull()
      .references(() => musicTrack.id, { onDelete: "cascade" }),
    userId: text("userId").notNull(),
  },
  (table) => ({
    trackIdx: index("MusicPlayHistory_trackId_idx").on(table.trackId),
    userPlayedIdx: index("MusicPlayHistory_userId_playedAt_idx").on(
      table.userId,
      table.playedAt
    ),
  })
);

export type MusicPlayHistoryRow = InferSelectModel<typeof musicPlayHistory>;

export const musicUserPreference = pgTable("MusicUserPreference", {
  homeLayout: jsonb("homeLayout")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  pinnedPlaylistIds: jsonb("pinnedPlaylistIds")
    .$type<string[]>()
    .notNull()
    .default([]),
  updatedAt: timestamp("updatedAt", { withTimezone: true })
    .notNull()
    .defaultNow(),
  userId: text("userId").primaryKey().notNull(),
});

export type MusicUserPreferenceRow = InferSelectModel<
  typeof musicUserPreference
>;
