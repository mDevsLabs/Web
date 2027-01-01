// @ts-nocheck
// ---------------------------------------------------------------------------
// BACKEND VIBE HÔTE — exécuté côté serveur Next.js (`local-app.ts`).
// ---------------------------------------------------------------------------
/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — STORIES (vibe-stories.ts)
 * Publications éphémères de 24 h, photo ou vidéo de 50 Mo au plus, annoncées
 * par un anneau autour de la photo de profil puis conservées en archive.
 *
 *  - GET    /v1/stories/tray       rail du jour, groupé par auteur
 *  - POST   /v1/stories            publication — média, texte, sondage, stickers
 *  - GET    /v1/stories/active     mes stories live
 *  - GET    /v1/stories/archive    mes stories archivées
 *  - PATCH  /v1/stories/:id        légende, visibilité, archive volontaire
 *  - DELETE /v1/stories/:id        suppression (soft, donc réversible)
 *  - POST   /v1/stories/:id/view   vue, idempotente
 *  - POST   /v1/stories/:id/react  réaction dans l'allowlist
 *  - POST   /v1/stories/:id/vote   vote au sondage, un par compte (modifiable)
 *  - GET    /v1/stories/:id/views  qui a regardé — auteur seul
 *
 * Trois états, dérivés et non stockés comme tels :
 *   live      deleted_at IS NULL AND archived_at IS NULL AND expires_at > NOW()
 *   archivée  deleted_at IS NULL AND (archived_at IS NOT NULL OR expires_at <= NOW())
 *   supprimée deleted_at IS NOT NULL  (invisible partout, rien n'est effacé)
 * L'expiration ne demande donc aucun cron : c'est un prédicat de lecture.
 *
 * Le DDL vit ici (`ensureStoriesTables`, créé au premier appel) ET dans
 * apps/vibe/lib/db/migrations/026_vibe_stories.sql, qui documente et équipe la
 * base de l'app mobile. Ce fichier a une copie jumelle dans `scripts/`,
 * identique au byte près (docs/2-vibe/AGENTS.md §4).
 *
 * FUSEAU DU QUOTA — minuit Europe/Paris, et non UTC comme le quota d'images
 * (`scripts/images.ts` compare sur CURRENT_DATE, qui est UTC). `usage_date` est
 * donc calculé ici et passé à l'upsert : laisser la base poser la date donnerait
 * un renouvellement à 1 h ou 2 h du matin pour un utilisateur francophone. La
 * divergence avec le quota images est délibérée — ce n'est pas un détail à
 * « réaligner » lors d'un nettoyage.
 *
 * PLAFOND MÉDIA — 50 Mo, tous forfaits, recontrôlé ICI. Le plafond de
 * `/upload-file` dépend désormais du forfait (1 Go pour les payants, voir
 * MEDIA_UPLOAD_LIMITS_BYTES dans config.ts) : transiter par cet endpoint ne
 * garantit donc plus la règle produit des stories. La taille est relue sur
 * l'objet par un HEAD, parce que `file_size_bytes` envoyé par le client est
 * falsifiable.
 * ============================================================================
 */

import type { Hono } from "hono";
import {
  extractToken,
  getDb,
  getTierDailyStoryLimit,
  normalizeTier,
  verifyToken,
} from "../config";
import {
  buildS3Client,
  findStorageNodeForRecord,
  formatQuotaBytes,
  getStorageNodes,
} from "../storage";
import { isBlobPathnameOwnedBy } from "@/lib/files/blob-path";
import { decideStoryInteraction } from "../vibe-access-policy";
import {
  isBlockEitherWay,
  type RegisterMultiFn,
  resolveHiddenUserIds,
} from "../vibe-common";


/** Durée de vie d'une story avant archivage automatique. */
export const STORY_TTL_HOURS = 24;
/** Taille maximale d'un média de story, tous forfaits (contrat produit). */
export const STORY_MEDIA_MAX_BYTES = 50 * 1024 * 1024;
/** Nombre maximal de médias dans une même story. */
export const STORY_MAX_ITEMS = 10;
/** Longueur maximale d'une légende — c'est aussi la story de texte seul. */
export const STORY_MAX_CAPTION = 500;
/** Nombre maximal de stickers posés sur une story. */
export const STORY_MAX_STICKERS = 6;
/** Bornes du sondage : une question, deux à quatre options lisibles. */
export const STORY_POLL_MAX_OPTIONS = 4;
export const STORY_POLL_MAX_OPTION = 60;
export const STORY_POLL_MAX_QUESTION = 120;
/** Réactions proposées par le lecteur. Hors de cette liste : refus. */
export const STORY_REACTIONS = ["❤️", "🔥", "😮"] as const;
/** Visibilités admises, en cohérence avec la CHECK de la migration 026. */
export const STORY_VISIBILITIES = ["followers", "public", "private"] as const;
/** Fuseau de référence du quota journalier. */
export const STORY_TIME_ZONE = "Europe/Paris";

/**
 * Namespace d'objet qu'une story peut revendiquer. `upload-file` écrit sous
 * `uploads/<userId>/<fichier>` : la forme réelle a DEUX segments, et le premier
 * doit être le compte courant. L'ancien motif à un seul segment rejetait tout
 * média réellement produit par l'upload.
 */
export const STORY_PATHNAME_PATTERN = /^uploads\/([A-Za-z0-9._-]+)\/[A-Za-z0-9._-]+$/;

let storiesSchemaReady = false;

/** Miroir exact de la migration 026. Idempotent, et ne bloque pas le chargement. */
export async function ensureStoriesTables() {
  if (storiesSchemaReady) return;
  const sql = getDb();
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS vibe_stories (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        caption TEXT,
        visibility VARCHAR(20) NOT NULL DEFAULT 'followers',
        expires_at TIMESTAMPTZ NOT NULL,
        archived_at TIMESTAMPTZ,
        deleted_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        CONSTRAINT vibe_stories_visibility_check
          CHECK (visibility IN ('followers', 'public', 'private'))
      )
    `;
    await sql`
      CREATE INDEX IF NOT EXISTS idx_stories_author_active
        ON vibe_stories(user_id, expires_at DESC)
        WHERE deleted_at IS NULL
    `.catch(() => {});

    await sql`
      CREATE TABLE IF NOT EXISTS vibe_story_media (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        story_id UUID NOT NULL REFERENCES vibe_stories(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        pathname TEXT,
        media_type VARCHAR(20) NOT NULL,
        file_size_bytes BIGINT,
        position SMALLINT NOT NULL DEFAULT 0,
        width INTEGER,
        height INTEGER,
        alt_text TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        CONSTRAINT vibe_story_media_type_check
          CHECK (media_type IN ('image', 'video'))
      )
    `;
    await sql`
      CREATE INDEX IF NOT EXISTS idx_story_media_position
        ON vibe_story_media(story_id, position)
    `.catch(() => {});

    await sql`
      CREATE TABLE IF NOT EXISTS vibe_story_views (
        story_id UUID NOT NULL REFERENCES vibe_stories(id) ON DELETE CASCADE,
        viewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        viewed_at TIMESTAMPTZ DEFAULT NOW(),
        PRIMARY KEY (story_id, viewer_id)
      )
    `;
    await sql`
      CREATE INDEX IF NOT EXISTS idx_story_views_recent
        ON vibe_story_views(story_id, viewed_at DESC)
    `.catch(() => {});

    await sql`
      CREATE TABLE IF NOT EXISTS vibe_story_reactions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        story_id UUID NOT NULL REFERENCES vibe_stories(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        emoji VARCHAR(8) NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE (story_id, user_id, emoji)
      )
    `;
    await sql`
      CREATE INDEX IF NOT EXISTS idx_story_reactions_story
        ON vibe_story_reactions(story_id)
    `.catch(() => {});

    // Le sondage et les stickers vivent SUR la story (JSONB), les votes dans
    // leur propre table : un compte = une ligne, rejouable pour changer d'option.
    await sql`
      ALTER TABLE vibe_stories ADD COLUMN IF NOT EXISTS poll JSONB
    `.catch(() => {});
    await sql`
      ALTER TABLE vibe_stories ADD COLUMN IF NOT EXISTS stickers JSONB
    `.catch(() => {});
    await sql`
      ALTER TABLE vibe_stories ADD COLUMN IF NOT EXISTS style JSONB
    `.catch(() => {});

    await sql`
      CREATE TABLE IF NOT EXISTS vibe_story_poll_votes (
        story_id UUID NOT NULL REFERENCES vibe_stories(id) ON DELETE CASCADE,
        voter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        option_index SMALLINT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        PRIMARY KEY (story_id, voter_id)
      )
    `;
    await sql`
      CREATE INDEX IF NOT EXISTS idx_story_poll_votes_story
        ON vibe_story_poll_votes(story_id, option_index)
    `.catch(() => {});

    await sql`
      CREATE TABLE IF NOT EXISTS vibe_story_usage_daily (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        usage_date DATE NOT NULL,
        stories_created INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        PRIMARY KEY (user_id, usage_date)
      )
    `;
    await sql`
      CREATE INDEX IF NOT EXISTS idx_story_usage_date
        ON vibe_story_usage_daily(usage_date)
    `.catch(() => {});

    storiesSchemaReady = true;
  } catch (err) {
    console.error("[vibe-stories] ensure tables error:", err);
  }
}

/**
 * Jour « légal » de l'utilisateur : AAAA-MM-JJ en Europe/Paris.
 * `fr-CA` rend l'ordre ISO ; la DST est absorbée par Intl plutôt que par une
 * soustraction d'écart UTC que quelqu'un devrait recalculer à tort.
 */
export function getStoryDayKey(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("fr-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: STORY_TIME_ZONE,
    year: "numeric",
  })
    .format(now)
    .replace(/\//g, "-");
}

/** Millisecondes avant le prochain minuit parisien (compte à rebours d'interface). */
export function getMsUntilStoryReset(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("fr-FR", {
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    second: "2-digit",
    timeZone: STORY_TIME_ZONE,
  }).formatToParts(now);
  const valeur = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value || 0);
  const restant =
    (24 - valeur("hour")) * 3600 +
    (59 - valeur("minute")) * 60 +
    (60 - valeur("second"));
  return Math.max(0, restant * 1000);
}

/** Origines du pool de stockage : seules elles peuvent être revendiquées. */
export function allowedMediaOrigins(): Set<string> {
  const origins = new Set<string>();
  for (const node of getStorageNodes()) {
    for (const candidate of [node.endpoint, node.publicUrl]) {
      try {
        origins.add(new URL(candidate).origin);
      } catch {
        // Endpoint mal formé : on l'ignore, il ne peut pas devenir une autorisation.
      }
    }
  }
  return origins;
}

/**
 * Vérifie qu'un média revendiqué appartient bien au pool de stockage et à un
 * namespace d'envoi de l'appelant. Sans ce contrôle, un compte publierait
 * n'importe quelle URL externe dans le fil d'autrui — contenu illégitime servi
 * depuis un profil, et fuite d'IP du spectateur vers l'hôte choisi.
 */
export function resolveStoryMediaLocation(
  rawUrl: unknown,
  rawPathname: unknown,
  ownerUserId: number | string
): { node: any; pathname: string; url: string } | null {
  const pathname = String(rawPathname || "").trim();
  // Forme ET propriété : un chemin valide d'un autre compte reste refusé.
  if (!STORY_PATHNAME_PATTERN.test(pathname)) return null;
  if (!isBlobPathnameOwnedBy(pathname, String(ownerUserId || ""))) return null;

  let url: URL;
  try {
    url = new URL(String(rawUrl || ""));
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (!allowedMediaOrigins().has(url.origin)) return null;

  const { node } = findStorageNodeForRecord(pathname, url.href);
  if (!node) return null;
  return { node, pathname, url: url.href };
}

/**
 * Taille réelle de l'objet, relue sur le stockage. `null` si l'objet est
 * injoignable : on refuse la publication plutôt que de retenir une story dont le
 * poids n'a jamais été vérifié.
 */
export async function readStoredObjectSize(
  node: any,
  pathname: string
): Promise<number | null> {
  try {
    const client = await buildS3Client(node);
    const res = await client.fetch(
      `${node.endpoint}/${node.bucket}/${pathname}`,
      { method: "HEAD" }
    );
    if (!res.ok) return null;
    const length = Number(res.headers.get("content-length") || 0);
    return Number.isFinite(length) && length > 0 ? length : null;
  } catch (err) {
    console.error("[vibe-stories] HEAD media error:", err);
    return null;
  }
}

/** Identité du compte, ou null. Le jeton fait foi : jamais un champ du corps. */
export async function storyUserId(c: any): Promise<number | null> {
  try {
    const token = extractToken(c.req.raw);
    if (!token) return null;
    const payload = await verifyToken(token);
    const id = Number(
      payload.sub || (payload as any).id || (payload as any).userId
    );
    return id && !Number.isNaN(id) ? id : null;
  } catch {
    return null;
  }
}

/**
 * Forfait effectif : la BASE est l'autorité. En cas de base muette, on retombe
 * sur Free — jamais sur le préfixe d'une clé (`mai-max-…`), qui accorderait un
 * privilège sans validation du compte.
 */
export async function resolveStoryTier(userId: number): Promise<string> {
  try {
    const sql = getDb();
    const rows = await sql`SELECT tier FROM users WHERE id = ${userId} LIMIT 1`;
    if (rows[0]?.tier) return normalizeTier(rows[0].tier);
  } catch {
    // Base muette : borne la plus stricte.
  }
  return "Free";
}

/**
 * Garde COMMUNE de lecture et d'interaction d'une story.
 *
 * Une vue, une réaction ou un vote n'est possible que si la story est vivante
 * (non supprimée, non archivée, non expirée), si le spectateur peut la voir
 * (public / abonné / auteur) et si aucun blocage n'existe dans les deux sens.
 * Une story privée ou une story archivée ne redevient jamais publique par ces
 * mutations.
 */
export async function storyInteractionGuard(
  sql: any,
  storyId: string,
  viewerId: number
): Promise<{ ok: true; story: any } | { ok: false }> {
  const [story] = await sql`
    SELECT id, user_id, visibility, poll
    FROM vibe_stories
    WHERE id = ${storyId}::uuid
      AND deleted_at IS NULL
      AND archived_at IS NULL
      AND expires_at > NOW()
    LIMIT 1
  `;
  if (!story) return { ok: false };

  const authorId = Number(story.user_id);
  const blockedEitherWay =
    authorId === viewerId ? false : await isBlockEitherWay(viewerId, authorId);
  let isFollower = false;
  if (
    story.visibility === "followers" &&
    !blockedEitherWay &&
    authorId !== viewerId
  ) {
    const follows = await sql`
      SELECT 1 FROM follows
      WHERE follower_id = ${viewerId} AND following_id = ${authorId}
      LIMIT 1
    `;
    isFollower = follows.length > 0;
  }

  const allowed = decideStoryInteraction({
    alive: true,
    authorId,
    blockedEitherWay,
    isFollower,
    viewerId,
    visibility: story.visibility,
  });
  return allowed ? { ok: true, story } : { ok: false };
}

/** JSONB relu par le pool : objet déjà décodé, ou chaîne selon le driver. */
export function lireJsonb(valeur: any): any {
  if (typeof valeur !== "string") return valeur;
  try {
    return JSON.parse(valeur);
  } catch {
    return null;
  }
}

/** Depuis les agrégats SQL : compteurs par story et mon vote par story. */
export function construireVotes(votesAgreges: any[], mesLignes: any[]) {
  const parStory = new Map<string, number[]>();
  for (const ligne of votesAgreges) {
    const cle = String(ligne.story_id);
    const compteurs = parStory.get(cle) || [];
    compteurs[Number(ligne.option_index)] = Number(ligne.votes || 0);
    parStory.set(cle, compteurs);
  }
  const miens = new Map<string, number>();
  for (const ligne of mesLignes) {
    miens.set(String(ligne.story_id), Number(ligne.option_index));
  }
  return { miens, parStory };
}

/**
 * Regroupe des lignes jointes story×média en rail groupé par auteur. Le JOIN est
 * un LEFT JOIN depuis les stories de texte : une story sans média arrive avec
 * `media_id` à NULL et n'ajoute simplement aucune entrée à `media`.
 */
export function assemblerRail(
  lignes: any[],
  viewerId: number | null,
  vues: Set<string>,
  votesParStory: Map<string, number[]> = new Map(),
  mesVotes: Map<string, number> = new Map()
): any[] {
  const parAuteur = new Map<number, any>();
  const parStory = new Map<string, any>();

  for (const ligne of lignes) {
    const cle = String(ligne.id);
    let story = parStory.get(cle);
    if (!story) {
      const brutPoll = lireJsonb(ligne.poll);
      const options = Array.isArray(brutPoll?.options)
        ? brutPoll.options.filter((o: any) => typeof o === "string")
        : [];
      const compteurs = votesParStory.get(cle) || [];
      const counts = options.map((_: any, index: number) =>
        Number(compteurs[index] || 0)
      );
      const stickers = lireJsonb(ligne.stickers);
      const brutStyle = lireJsonb(ligne.style);

      story = {
        caption: ligne.caption || "",
        createdAt: ligne.created_at,
        expiresAt: ligne.expires_at,
        id: cle,
        media: [],
        // Un sondage amputé (question vide ou moins de deux options) ne
        // s'affiche pas : le serveur n'en crée jamais, mais une ligne
        // historicisée ne doit pas casser le lecteur.
        poll:
          brutPoll &&
          typeof brutPoll.question === "string" &&
          options.length >= 2
            ? {
                counts,
                myVote: mesVotes.has(cle) ? Number(mesVotes.get(cle)) : null,
                options,
                question: brutPoll.question,
                total: counts.reduce(
                  (somme: number, n: number) => somme + n,
                  0
                ),
              }
            : null,
        stickers: Array.isArray(stickers) ? stickers : [],
        style:
          brutStyle &&
          typeof brutStyle === "object" &&
          !Array.isArray(brutStyle)
            ? brutStyle
            : null,
        visibility: ligne.visibility,
      };
      parStory.set(cle, story);

      const auteur = Number(ligne.user_id);
      let entree = parAuteur.get(auteur);
      if (!entree) {
        entree = {
          authorId: auteur,
          avatarUrl: ligne.avatar_url || null,
          displayName: ligne.display_name || ligne.username,
          isMine: Boolean(viewerId) && auteur === viewerId,
          seen: true,
          stories: [],
          username: ligne.username,
        };
        parAuteur.set(auteur, entree);
      }
      entree.stories.push(story);
    }

    if (ligne.media_id) {
      story.media.push({
        altText: ligne.alt_text || "",
        height: ligne.height ?? null,
        id: String(ligne.media_id),
        mediaType: ligne.media_type,
        position: Number(ligne.position || 0),
        url: ligne.url,
        width: ligne.width ?? null,
      });
    }
  }

  // L'anneau se grise quand TOUTES les stories de l'auteur sont vues ; une seule
  // inédite suffit à le maintenir actif.
  for (const entree of parAuteur.values()) {
    entree.seen = entree.stories.every((s: any) => vues.has(String(s.id)));
  }
  return Array.from(parAuteur.values());
}

