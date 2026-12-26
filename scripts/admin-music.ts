import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type * as readline from "node:readline/promises";
import { z } from "zod";
import { listLocalMusicTracks } from "../lib/music/local-catalog";
import {
  formatMusicDuration,
  MUSIC_MOODS,
  slugifyMusicTitle,
} from "../lib/music/types";
import { isBackOrCancel, isYes, sql, waitEnter } from "./admin-shared";
import { tui } from "./admin-tui";

/**
 * Module CLI d'administration de mAI Music (`scripts/admin.ts`).
 *
 * Permet d'ajouter, modifier, publier, supprimer, synchroniser le catalogue
 * local (`public/music/*.mp3`) et importer en masse des pistes audio (URL HTTPS
 * `.mp3` + URL pochette image) ainsi que des playlists officielles mAI en base.
 */

const httpsUrlSchema = z
  .string()
  .trim()
  .url("URL invalide.")
  .refine((u) => u.startsWith("https://"), {
    message: "L'URL doit commencer par https://",
  });

export const adminMusicTrackInputSchema = z.object({
  album: z.string().trim().max(160).nullable().optional(),
  audioUrl: httpsUrlSchema,
  bpm: z.number().int().min(30).max(300).nullable().optional(),
  coverGifUrl: httpsUrlSchema.nullable().optional(),
  coverImageUrl: httpsUrlSchema.nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  durationSeconds: z.number().int().min(0).max(7200).default(0),
  genre: z.string().trim().min(1).max(64).default("Électro"),
  isFeatured: z.boolean().default(false),
  isPublished: z.boolean().default(true),
  mood: z.string().trim().min(1).max(64).default("focus"),
  slug: z.string().trim().min(1).max(120).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  title: z.string().trim().min(1, "Titre requis.").max(180),
});

export type AdminMusicTrackInput = z.infer<typeof adminMusicTrackInputSchema>;

/** Convertit `"3:42"`, `"01:02:10"` ou `"222"` en nombre entier de secondes. */
export function parseDurationInput(raw: string | number | undefined): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw);
  }
  const cleaned = String(raw ?? "").trim();
  if (!cleaned) {
    return 0;
  }
  if (/^\d+$/.test(cleaned)) {
    return Number.parseInt(cleaned, 10);
  }
  const parts = cleaned.split(":").map((p) => Number.parseInt(p.trim(), 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return 0;
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

export function parseTagsInput(raw: string | string[] | undefined): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((t) => String(t).trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  return String(raw ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 20);
}

function parseCliFlags(params: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < params.length; i += 1) {
    const token = params[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const eqIdx = key.indexOf("=");
    if (eqIdx !== -1) {
      out[key.slice(0, eqIdx)] = key.slice(eqIdx + 1);
    } else if (i + 1 < params.length && !params[i + 1].startsWith("--")) {
      out[key] = params[i + 1];
      i += 1;
    } else {
      out[key] = "true";
    }
  }
  return out;
}

type DbTrackSummary = {
  bpm: number | null;
  coverGifUrl: string | null;
  durationSeconds: number;
  genre: string;
  id: string;
  isFeatured: boolean;
  isPublished: boolean;
  mood: string;
  playCount: number;
  slug: string;
  title: string;
};

export async function upsertMusicTrack(raw: unknown): Promise<{
  id: string;
  slug: string;
  title: string;
}> {
  const parsed = adminMusicTrackInputSchema.parse(raw);
  const slug = parsed.slug?.trim() || slugifyMusicTitle(parsed.title);

  const rows = (await sql`
    INSERT INTO "MusicTrack" (
      "slug", "title", "album", "genre", "mood", "bpm",
      "durationSeconds", "audioUrl", "coverImageUrl", "coverGifUrl",
      "description", "tags", "isFeatured", "isPublished", "updatedAt"
    )
    VALUES (
      ${slug},
      ${parsed.title},
      ${parsed.album ?? null},
      ${parsed.genre},
      ${parsed.mood.toLowerCase()},
      ${parsed.bpm ?? null},
      ${parsed.durationSeconds},
      ${parsed.audioUrl},
      ${parsed.coverImageUrl ?? null},
      ${parsed.coverGifUrl ?? null},
      ${parsed.description ?? null},
      ${JSON.stringify(parsed.tags)}::jsonb,
      ${parsed.isFeatured},
      ${parsed.isPublished},
      now()
    )
    ON CONFLICT ("slug") DO UPDATE SET
      "title" = EXCLUDED."title",
      "album" = EXCLUDED."album",
      "genre" = EXCLUDED."genre",
      "mood" = EXCLUDED."mood",
      "bpm" = EXCLUDED."bpm",
      "durationSeconds" = EXCLUDED."durationSeconds",
      "audioUrl" = EXCLUDED."audioUrl",
      "coverImageUrl" = EXCLUDED."coverImageUrl",
      "coverGifUrl" = EXCLUDED."coverGifUrl",
      "description" = EXCLUDED."description",
      "tags" = EXCLUDED."tags",
      "isFeatured" = EXCLUDED."isFeatured",
      "isPublished" = EXCLUDED."isPublished",
      "updatedAt" = now()
    RETURNING "id", "slug", "title"
  `) as Array<{ id: string; slug: string; title: string }>;

  return rows[0];
}

export async function syncLocalMusicTracksToDb(): Promise<{
  synced: number;
}> {
  const locals = listLocalMusicTracks();
  if (locals.length === 0) {
    console.log(tui.dim("Aucun fichier .mp3 détecté dans public/music/."));
    return { synced: 0 };
  }

  for (const track of locals) {
    await sql`
      INSERT INTO "MusicTrack" (
        "id", "slug", "title", "album", "genre", "mood", "bpm",
        "durationSeconds", "audioUrl", "coverImageUrl",
        "description", "tags", "isFeatured", "isPublished", "updatedAt"
      )
      VALUES (
        ${track.id},
        ${track.slug},
        ${track.title},
        ${track.album},
        ${track.genre},
        ${track.mood.toLowerCase()},
        ${track.bpm},
        ${track.durationSeconds},
        ${track.audioUrl},
        ${track.coverImageUrl},
        ${track.description},
        ${JSON.stringify(track.tags)}::jsonb,
        ${track.isFeatured},
        true,
        now()
      )
      ON CONFLICT ("slug") DO UPDATE SET
        "title" = EXCLUDED."title",
        "album" = EXCLUDED."album",
        "genre" = EXCLUDED."genre",
        "mood" = EXCLUDED."mood",
        "bpm" = COALESCE(EXCLUDED."bpm", "MusicTrack"."bpm"),
        "durationSeconds" = EXCLUDED."durationSeconds",
        "audioUrl" = EXCLUDED."audioUrl",
        "coverImageUrl" = EXCLUDED."coverImageUrl",
        "description" = EXCLUDED."description",
        "tags" = EXCLUDED."tags",
        "isFeatured" = EXCLUDED."isFeatured" OR "MusicTrack"."isFeatured",
        "isPublished" = true,
        "updatedAt" = now()
    `;
    console.log(
      tui.ok(
        `  ✓ ${track.title} (${formatMusicDuration(track.durationSeconds)}${track.hasCover ? " · pochette MP3" : " · sans pochette"})`
      )
    );
  }
  console.log(
    tui.bold(
      `\nSynchronisation terminée : ${locals.length} piste(s) locale(s) alignée(s) en base.`
    )
  );
  return { synced: locals.length };
}

async function listTracksCli(): Promise<DbTrackSummary[]> {
  const locals = listLocalMusicTracks();
  if (locals.length > 0) {
    console.log(
      tui.bold(
        `\nCatalogue local prioritaire public/music (${locals.length}) :`
      )
    );
    for (const [idx, row] of locals.entries()) {
      const flags = [
        row.isFeatured ? "vedette" : null,
        row.hasCover ? "pochette MP3" : "sans pochette",
      ]
        .filter(Boolean)
        .join(", ");
      console.log(
        `  ${String(idx + 1).padStart(2)}. ${tui.bold(row.title)} [${row.genre}/${row.mood}] ${formatMusicDuration(row.durationSeconds)} (${flags})`
      );
      console.log(
        tui.dim(`      slug: ${row.slug} · fichier: ${row.fileName}`)
      );
    }
  }

  const rows = (await sql`
    SELECT "id", "slug", "title", "genre", "mood", "bpm",
           "coverGifUrl", "durationSeconds", "isFeatured", "isPublished",
           "playCount"
    FROM "MusicTrack"
    ORDER BY "createdAt" DESC
    LIMIT 100
  `) as DbTrackSummary[];

  if (rows.length === 0) {
    console.log(tui.dim("\nAucune piste musicale en base pour le moment."));
    return rows;
  }

  console.log(
    tui.bold(`\nCatalogue en base PostgreSQL (${rows.length} piste(s)) :`)
  );
  for (const [idx, row] of rows.entries()) {
    const flags = [
      row.isPublished ? "publiée" : "brouillon",
      row.isFeatured ? "vedette" : null,
      row.coverGifUrl ? "GIF" : null,
    ]
      .filter(Boolean)
      .join(", ");
    console.log(
      `  ${String(idx + 1).padStart(2)}. ${tui.bold(row.title)} [${row.genre}/${row.mood}] ${formatMusicDuration(row.durationSeconds)} · ${row.playCount} écoutes (${flags})`
    );
    console.log(tui.dim(`      slug: ${row.slug} · id: ${row.id}`));
  }
  return rows;
}

async function deleteTrackByIdOrSlug(identifier: string): Promise<boolean> {
  const rows = (await sql`
    DELETE FROM "MusicTrack"
    WHERE "id"::text = ${identifier} OR "slug" = ${identifier}
    RETURNING "id", "title"
  `) as Array<{ id: string; title: string }>;
  if (rows.length === 0) {
    console.log(tui.warn(`Aucune piste trouvée pour « ${identifier} ».`));
    return false;
  }
  console.log(tui.ok(`Piste supprimée : ${rows[0].title} (${rows[0].id}).`));
  return true;
}

async function importTracksFromJsonFile(filePath: string): Promise<void> {
  const rawContent = readFileSync(filePath, "utf8");
  const parsedJson = JSON.parse(rawContent) as unknown;
  const items = Array.isArray(parsedJson)
    ? parsedJson
    : parsedJson &&
        typeof parsedJson === "object" &&
        Array.isArray((parsedJson as { tracks?: unknown }).tracks)
      ? ((parsedJson as { tracks: unknown[] }).tracks as unknown[])
      : null;

  if (!items || items.length === 0) {
    throw new Error(
      "Le fichier JSON doit contenir un tableau de pistes ou { tracks: [...] }."
    );
  }

  let okCount = 0;
  let errCount = 0;
  for (const [index, entry] of items.entries()) {
    try {
      const obj =
        entry && typeof entry === "object"
          ? (entry as Record<string, unknown>)
          : {};
      const normalized = {
        ...obj,
        bpm:
          obj.bpm !== undefined && obj.bpm !== null && obj.bpm !== ""
            ? Number(obj.bpm)
            : null,
        durationSeconds: parseDurationInput(
          (obj.durationSeconds ?? obj.duration) as string | number | undefined
        ),
        tags: parseTagsInput(obj.tags as string | string[] | undefined),
      };
      const saved = await upsertMusicTrack(normalized);
      console.log(tui.ok(`  [${index + 1}] ${saved.title} (${saved.slug})`));
      okCount += 1;
    } catch (error) {
      errCount += 1;
      console.error(
        tui.err(
          `  [${index + 1}] Échec : ${error instanceof Error ? error.message : String(error)}`
        )
      );
    }
  }
  console.log(
    tui.bold(
      `\nImport terminé : ${okCount} piste(s) synchronisée(s), ${errCount} erreur(s).`
    )
  );
}

async function createOfficialPlaylistInteractive(
  rl: readline.Interface
): Promise<void> {
  const title = (
    await rl.question("Titre de la playlist officielle : ")
  ).trim();
  if (!title || isBackOrCancel(title)) return;
  const description = (await rl.question("Description (facultatif) : ")).trim();
  const makePublic = isYes(
    (await rl.question("Activer un lien de partage public ? (O/n) : ")) || "o"
  );
  const shareToken = makePublic ? randomBytes(18).toString("base64url") : null;

  const created = (await sql`
    INSERT INTO "MusicPlaylist" (
      "userId", "title", "description", "isOfficial", "isPublic", "shareToken"
    )
    VALUES (
      NULL, ${title}, ${description || null}, true, ${makePublic}, ${shareToken}
    )
    RETURNING "id", "title", "shareToken"
  `) as Array<{ id: string; shareToken: string | null; title: string }>;

  const playlist = created[0];
  console.log(
    tui.ok(`Playlist officielle créée : ${playlist.title} (${playlist.id})`)
  );
  if (playlist.shareToken) {
    console.log(tui.dim(`  Lien public : /music/share/${playlist.shareToken}`));
  }

  const tracks = await listTracksCli();
  if (tracks.length === 0) return;
  const rawSelection = (
    await rl.question(
      "\nNuméros ou slugs des pistes à ajouter (séparés par des virgules, Entrée pour passer) : "
    )
  ).trim();
  if (!rawSelection) return;

  const tokens = rawSelection
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  let pos = 0;
  for (const tok of tokens) {
    const idx = Number.parseInt(tok, 10);
    const matched =
      Number.isInteger(idx) && idx >= 1 && idx <= tracks.length
        ? tracks[idx - 1]
        : tracks.find((t) => t.slug === tok || t.id === tok);
    if (!matched) continue;
    await sql`
      INSERT INTO "MusicPlaylistTrack" ("playlistId", "trackId", "position")
      VALUES (${playlist.id}, ${matched.id}, ${pos})
      ON CONFLICT ("playlistId", "trackId") DO NOTHING
    `;
    pos += 1;
  }
  console.log(tui.ok(`${pos} piste(s) ajoutée(s) à « ${playlist.title} ».`));
}

async function addTrackInteractive(rl: readline.Interface): Promise<void> {
  console.log(tui.bold("\nAjout d'une piste mAI Music"));
  const title = (await rl.question("Titre : ")).trim();
  if (!title || isBackOrCancel(title)) return;
  const album = (await rl.question("Album (facultatif) : ")).trim() || null;
  const audioUrl = (await rl.question("URL audio HTTPS (.mp3) : ")).trim();
  const coverRaw = (
    await rl.question("URL image pochette HTTPS (facultatif) : ")
  ).trim();
  const coverGifRaw = (
    await rl.question("URL GIF animé pochette HTTPS (facultatif) : ")
  ).trim();
  const genre = (await rl.question("Genre [Électro] : ")).trim() || "Électro";
  const moodHint = MUSIC_MOODS.map((m) => m.id).join(", ");
  const mood =
    (await rl.question(`Ambiance (${moodHint}) [focus] : `)).trim() || "focus";
  const bpmRaw = (await rl.question("BPM (facultatif, ex. 118) : ")).trim();
  const durationRaw = (
    await rl.question("Durée (ex. 3:15 ou 195) [0] : ")
  ).trim();
  const tagsRaw = (
    await rl.question("Tags séparés par virgules (facultatif) : ")
  ).trim();
  const description =
    (await rl.question("Description (facultatif) : ")).trim() || null;
  const isFeatured = isYes(
    await rl.question("Mettre à la une sur l'accueil ? (o/N) : ")
  );

  const saved = await upsertMusicTrack({
    album,
    audioUrl,
    bpm: bpmRaw ? Number.parseInt(bpmRaw, 10) : null,
    coverGifUrl: coverGifRaw || null,
    coverImageUrl: coverRaw || null,
    description,
    durationSeconds: parseDurationInput(durationRaw),
    genre,
    isFeatured,
    isPublished: true,
    mood,
    tags: parseTagsInput(tagsRaw),
    title,
  });
  console.log(
    tui.ok(
      `Piste enregistrée : ${saved.title} (slug: ${saved.slug}, id: ${saved.id})`
    )
  );
}

export async function runMusicManager(
  rl?: readline.Interface,
  params: readonly string[] = []
): Promise<void> {
  const sub = params[0]?.trim().toLowerCase();

  if (sub === "list") {
    await listTracksCli();
    return;
  }

  if (sub === "sync") {
    await syncLocalMusicTracksToDb();
    return;
  }

  if (sub === "add") {
    const flags = parseCliFlags(params.slice(1));
    const saved = await upsertMusicTrack({
      album: flags.album ?? null,
      audioUrl: flags.audio || flags.audioUrl || "",
      bpm: flags.bpm ? Number.parseInt(flags.bpm, 10) : null,
      coverGifUrl: flags.gif || flags.coverGifUrl || null,
      coverImageUrl: flags.cover || flags.coverImageUrl || null,
      description: flags.description ?? null,
      durationSeconds: parseDurationInput(
        flags.duration ?? flags.durationSeconds
      ),
      genre: flags.genre || "Électro",
      isFeatured: flags.featured === "true",
      isPublished: flags.published !== "false",
      mood: flags.mood || "focus",
      slug: flags.slug,
      tags: parseTagsInput(flags.tags),
      title: flags.title || "",
    });
    console.log(
      tui.ok(`Piste ajoutée : ${saved.title} (${saved.slug} · ${saved.id})`)
    );
    return;
  }

  if (sub === "import") {
    const filePath = params[1]?.trim();
    if (!filePath) {
      throw new Error("Usage : bun admin music import <fichier.json>");
    }
    await importTracksFromJsonFile(filePath);
    return;
  }

  if (sub === "set-gif") {
    const identifier = params[1]?.trim();
    const gifRaw = params[2]?.trim();
    if (!identifier) {
      throw new Error(
        "Usage : bun admin music set-gif <id|slug> <https://.../pochette.gif|clear>"
      );
    }
    const nextUrl =
      !gifRaw ||
      gifRaw.toLowerCase() === "clear" ||
      gifRaw.toLowerCase() === "null"
        ? null
        : httpsUrlSchema.parse(gifRaw);
    const updated = (await sql`
      UPDATE "MusicTrack"
      SET "coverGifUrl" = ${nextUrl}, "updatedAt" = now()
      WHERE "id"::text = ${identifier} OR "slug" = ${identifier}
      RETURNING "id", "slug", "title"
    `) as Array<{ id: string; slug: string; title: string }>;
    if (updated.length === 0) {
      console.log(tui.warn(`Aucune piste trouvée pour « ${identifier} ».`));
      return;
    }
    console.log(
      tui.ok(
        nextUrl
          ? `GIF animé associé à « ${updated[0].title} » (${updated[0].slug}).`
          : `GIF animé retiré pour « ${updated[0].title} » (${updated[0].slug}).`
      )
    );
    return;
  }

  if (sub === "delete") {
    const identifier = params[1]?.trim();
    if (!identifier) {
      throw new Error("Usage : bun admin music delete <id|slug>");
    }
    await deleteTrackByIdOrSlug(identifier);
    return;
  }

  if (!rl) {
    console.log(
      [
        "Usage mAI Music Admin :",
        "  bun admin music list",
        "  bun admin music sync",
        '  bun admin music add --title "Titre" --audio "https://.../piste.mp3" [--cover "https://.../cover.jpg"] [--gif "https://.../cover.gif"] [--genre "Électro"] [--mood "focus"] [--bpm 120] [--duration "3:15"] [--tags "synth,focus"] [--featured]',
        "  bun admin music set-gif <id|slug> <https://.../cover.gif|clear>",
        "  bun admin music import ./tracks.json",
        "  bun admin music delete <id|slug>",
      ].join("\n")
    );
    return;
  }

  let loop = true;
  while (loop) {
    console.log(tui.bold("\n◆ mAI Music — Gestion du catalogue"));
    console.log("  1  Lister les musiques (public/music + base)");
    console.log(
      "  2  Ajouter / mettre à jour une musique (.mp3 + pochette / GIF)"
    );
    console.log("  3  Importer des musiques depuis un fichier JSON");
    console.log("  4  Associer ou retirer un GIF animé sur une piste");
    console.log("  5  Créer une playlist officielle mAI");
    console.log("  6  Supprimer une musique");
    console.log("  7  Synchroniser public/music vers la base PostgreSQL");
    console.log("  0  Retour");

    const choice = (await rl.question("\nMusic › ")).trim().toLowerCase();
    if (isBackOrCancel(choice)) {
      loop = false;
      continue;
    }

    try {
      if (choice === "1") {
        await listTracksCli();
        await waitEnter(rl);
      } else if (choice === "2") {
        await addTrackInteractive(rl);
        await waitEnter(rl);
      } else if (choice === "3") {
        const filePath = (
          await rl.question("Chemin du fichier JSON à importer : ")
        ).trim();
        if (filePath && !isBackOrCancel(filePath)) {
          await importTracksFromJsonFile(filePath);
        }
        await waitEnter(rl);
      } else if (choice === "4") {
        await listTracksCli();
        const identifier = (
          await rl.question("\nID ou slug de la piste à modifier : ")
        ).trim();
        if (identifier && !isBackOrCancel(identifier)) {
          const gifInput = (
            await rl.question(
              "URL HTTPS du GIF animé (laisser vide ou taper « clear » pour retirer) : "
            )
          ).trim();
          const nextUrl =
            !gifInput || gifInput.toLowerCase() === "clear"
              ? null
              : httpsUrlSchema.parse(gifInput);
          const updated = (await sql`
            UPDATE "MusicTrack"
            SET "coverGifUrl" = ${nextUrl}, "updatedAt" = now()
            WHERE "id"::text = ${identifier} OR "slug" = ${identifier}
            RETURNING "id", "title"
          `) as Array<{ id: string; title: string }>;
          if (updated.length === 0) {
            console.log(
              tui.warn(`Aucune piste trouvée pour « ${identifier} ».`)
            );
          } else {
            console.log(
              tui.ok(
                nextUrl
                  ? `GIF animé enregistré pour « ${updated[0].title} ».`
                  : `GIF animé retiré pour « ${updated[0].title} ».`
              )
            );
          }
        }
        await waitEnter(rl);
      } else if (choice === "5") {
        await createOfficialPlaylistInteractive(rl);
        await waitEnter(rl);
      } else if (choice === "6") {
        await listTracksCli();
        const identifier = (
          await rl.question("\nID ou slug de la piste à supprimer : ")
        ).trim();
        if (identifier && !isBackOrCancel(identifier)) {
          const confirmed = isYes(
            await rl.question(
              `Confirmer la suppression de « ${identifier} » ? (o/N) : `
            )
          );
          if (confirmed) {
            await deleteTrackByIdOrSlug(identifier);
          }
        }
        await waitEnter(rl);
      } else if (choice === "7") {
        await syncLocalMusicTracksToDb();
        await waitEnter(rl);
      }
    } catch (error) {
      console.error(
        tui.err(
          `Erreur Music : ${error instanceof Error ? error.message : String(error)}`
        )
      );
      await waitEnter(rl);
    }
  }
}
