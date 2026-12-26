-- Migration 0155 : Tables de la sous-application mAI Music
-- (pistes audio .mp3 + pochettes en base, playlists officielles et personnelles,
-- partages publics par jeton, favoris et historique d'écoutes).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MusicTrack" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" varchar(120) NOT NULL,
  "title" text NOT NULL,
  "artist" text DEFAULT 'mAI Studio' NOT NULL,
  "album" text,
  "genre" varchar(64) DEFAULT 'Électro' NOT NULL,
  "mood" varchar(64) DEFAULT 'focus' NOT NULL,
  "bpm" integer,
  "durationSeconds" integer DEFAULT 0 NOT NULL,
  "audioUrl" text NOT NULL,
  "coverImageUrl" text,
  "description" text,
  "tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "isFeatured" boolean DEFAULT false NOT NULL,
  "isPublished" boolean DEFAULT true NOT NULL,
  "playCount" integer DEFAULT 0 NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MusicTrack_slug_key" ON "MusicTrack" ("slug");
CREATE INDEX IF NOT EXISTS "MusicTrack_isPublished_createdAt_idx" ON "MusicTrack" ("isPublished", "createdAt");
CREATE INDEX IF NOT EXISTS "MusicTrack_genre_mood_idx" ON "MusicTrack" ("genre", "mood");
CREATE INDEX IF NOT EXISTS "MusicTrack_isFeatured_idx" ON "MusicTrack" ("isFeatured");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MusicPlaylist" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text,
  "title" text NOT NULL,
  "description" text,
  "coverImageUrl" text,
  "isOfficial" boolean DEFAULT false NOT NULL,
  "isPublic" boolean DEFAULT false NOT NULL,
  "shareToken" varchar(48),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MusicPlaylist_shareToken_key" ON "MusicPlaylist" ("shareToken");
CREATE INDEX IF NOT EXISTS "MusicPlaylist_userId_idx" ON "MusicPlaylist" ("userId");
CREATE INDEX IF NOT EXISTS "MusicPlaylist_isOfficial_idx" ON "MusicPlaylist" ("isOfficial");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MusicPlaylistTrack" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "playlistId" uuid NOT NULL REFERENCES "MusicPlaylist"("id") ON DELETE CASCADE,
  "trackId" uuid NOT NULL REFERENCES "MusicTrack"("id") ON DELETE CASCADE,
  "position" integer DEFAULT 0 NOT NULL,
  "addedByUserId" text,
  "addedAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MusicPlaylistTrack_playlistId_trackId_key" ON "MusicPlaylistTrack" ("playlistId", "trackId");
CREATE INDEX IF NOT EXISTS "MusicPlaylistTrack_playlistId_position_idx" ON "MusicPlaylistTrack" ("playlistId", "position");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MusicFavorite" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "trackId" uuid NOT NULL REFERENCES "MusicTrack"("id") ON DELETE CASCADE,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "MusicFavorite_userId_trackId_key" ON "MusicFavorite" ("userId", "trackId");
CREATE INDEX IF NOT EXISTS "MusicFavorite_userId_idx" ON "MusicFavorite" ("userId");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MusicPlayHistory" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "userId" text NOT NULL,
  "trackId" uuid NOT NULL REFERENCES "MusicTrack"("id") ON DELETE CASCADE,
  "playedAt" timestamp with time zone DEFAULT now() NOT NULL,
  "completed" boolean DEFAULT false NOT NULL
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MusicPlayHistory_userId_playedAt_idx" ON "MusicPlayHistory" ("userId", "playedAt");
CREATE INDEX IF NOT EXISTS "MusicPlayHistory_trackId_idx" ON "MusicPlayHistory" ("trackId");
