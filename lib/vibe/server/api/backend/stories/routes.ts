// @ts-nocheck
import type { Hono } from "hono";
import {
  extractToken,
  getDb,
  getTierDailyStoryLimit,
  normalizeTier,
  verifyToken,
} from "../config";
import { formatQuotaBytes } from "../storage";
import { decideStoryInteraction } from "../vibe-access-policy";
import {
  isBlockEitherWay,
  type RegisterMultiFn,
  resolveHiddenUserIds,
} from "../vibe-common";
import {
  assemblerRail,
  construireVotes,
  ensureStoriesTables,
  getMsUntilStoryReset,
  getStoryDayKey,
  lireJsonb,
  readStoredObjectSize,
  resolveStoryMediaLocation,
  resolveStoryTier,
  STORY_MAX_CAPTION,
  STORY_MAX_ITEMS,
  STORY_MAX_STICKERS,
  STORY_MEDIA_MAX_BYTES,
  STORY_POLL_MAX_OPTION,
  STORY_POLL_MAX_OPTIONS,
  STORY_POLL_MAX_QUESTION,
  STORY_REACTIONS,
  STORY_TIME_ZONE,
  STORY_TTL_HOURS,
  STORY_VISIBILITIES,
  storyInteractionGuard,
  storyUserId,
} from "./helpers";

export function registerVibeStoriesRoutes(
  _app: Hono,
  registerMulti: RegisterMultiFn
) {
  // Les chemins statiques (tray, active, archive) sont enregistrés AVANT
  // `/stories/:id` : Hono résout à l'ordre d'enregistrement, et « tray » sinon
  // se lirait comme un identifiant.

  // ── GET /v1/stories/tray — le rail de 24 h ────────────────────────────
  const handleStoriesTray = async (c: any) => {
    try {
      await ensureStoriesTables();
      const sql = getDb();
      const viewerId = await storyUserId(c);

      const [lignes, cache, abonnements, vues, votesAgreges, mesVotesLignes] =
        await Promise.all([
          sql`
          SELECT s.id, s.user_id, s.caption, s.visibility, s.created_at, s.expires_at,
                 s.poll, s.stickers, s.style,
                 u.username, p.display_name, p.avatar_url,
                 m.id AS media_id, m.url, m.media_type, m.position,
                 m.width, m.height, m.alt_text
          FROM vibe_stories s
          JOIN users u ON u.id = s.user_id
          LEFT JOIN profiles p ON p.user_id = s.user_id
          LEFT JOIN vibe_story_media m ON m.story_id = s.id
          WHERE s.deleted_at IS NULL
            AND s.archived_at IS NULL
            AND s.expires_at > NOW()
          ORDER BY s.created_at DESC, m.position ASC
          LIMIT 600
        `,
          resolveHiddenUserIds(viewerId),
          viewerId
            ? sql`SELECT following_id FROM follows WHERE follower_id = ${viewerId}`
            : Promise.resolve([] as any[]),
          viewerId
            ? sql`SELECT story_id FROM vibe_story_views WHERE viewer_id = ${viewerId}`
            : Promise.resolve([] as any[]),
          sql`
          SELECT v.story_id, v.option_index, COUNT(*)::int AS votes
          FROM vibe_story_poll_votes v
          JOIN vibe_stories s ON s.id = v.story_id
          WHERE s.deleted_at IS NULL AND s.expires_at > NOW()
          GROUP BY v.story_id, v.option_index
        `,
          viewerId
            ? sql`SELECT story_id, option_index FROM vibe_story_poll_votes WHERE voter_id = ${viewerId}`
            : Promise.resolve([] as any[]),
        ]);

      const follows = new Set(
        (abonnements as any[]).map((r) => Number(r.following_id))
      );
      const vuesSet = new Set((vues as any[]).map((r) => String(r.story_id)));
      const exclus = new Set([
        ...cache.blockedIds.map(Number),
        ...cache.mutedIds.map(Number),
      ]);

      // Visibilité : followers = abonné ou auteur, public = tout le monde,
      // private = auteur seul. Les propres stories d'un auteur ne se filtrent
      // jamais, même si un lien de blocage existe dans un sens.
      const autorise = (ligne: any) => {
        const auteur = Number(ligne.user_id);
        if (viewerId && auteur === viewerId) return true;
        if (viewerId && exclus.has(auteur)) return false;
        if (ligne.visibility === "public") return true;
        if (ligne.visibility === "followers") {
          return Boolean(viewerId) && follows.has(auteur);
        }
        return false;
      };

      const { miens, parStory } = construireVotes(
        votesAgreges as any[],
        mesVotesLignes as any[]
      );
      return c.json({
        stories: assemblerRail(
          (lignes as any[]).filter(autorise),
          viewerId,
          vuesSet,
          parStory,
          miens
        ),
        success: true,
      });
    } catch (err) {
      console.error("[vibe-stories] tray error:", err);
      return c.json({ error: "Erreur chargement des stories." }, 500);
    }
  };

  registerMulti(
    "get",
    ["/api/vibe/stories/tray", "/vibe/stories/tray", "/v1/stories/tray"],
    handleStoriesTray
  );

  // ── GET /v1/stories/active et /v1/stories/archive — mes stories ───────
  const handleMyStories = (etat: "active" | "archive") => async (c: any) => {
    try {
      const userId = await storyUserId(c);
      if (!userId) return c.json({ error: "Non authentifié." }, 401);

      await ensureStoriesTables();
      const sql = getDb();

      // Deux requêtes de plus, en parallèle des lignes : les compteurs du
      // sondage et mon vote, comme le rail — l'auteur voit les résultats.
      const [lignes, votesAgreges, mesVotesLignes] = await Promise.all([
        etat === "active"
          ? sql`
              SELECT s.id, s.user_id, s.caption, s.visibility, s.created_at, s.expires_at,
                     s.poll, s.stickers, s.style,
                     NULL::varchar AS display_name, NULL::varchar AS avatar_url,
                     '' AS username,
                     m.id AS media_id, m.url, m.media_type, m.position,
                     m.width, m.height, m.alt_text
              FROM vibe_stories s
              LEFT JOIN vibe_story_media m ON m.story_id = s.id
              WHERE s.user_id = ${userId}
                AND s.deleted_at IS NULL
                AND s.archived_at IS NULL
                AND s.expires_at > NOW()
              ORDER BY s.created_at DESC, m.position ASC
              LIMIT 400
            `
          : await sql`
              SELECT s.id, s.user_id, s.caption, s.visibility, s.created_at, s.expires_at,
                     s.poll, s.stickers, s.style,
                     NULL::varchar AS display_name, NULL::varchar AS avatar_url,
                     '' AS username,
                     m.id AS media_id, m.url, m.media_type, m.position,
                     m.width, m.height, m.alt_text
              FROM vibe_stories s
              LEFT JOIN vibe_story_media m ON m.story_id = s.id
              WHERE s.user_id = ${userId}
                AND s.deleted_at IS NULL
                AND (s.archived_at IS NOT NULL OR s.expires_at <= NOW())
              ORDER BY s.created_at DESC, m.position ASC
              LIMIT 400
            `,
        sql`
          SELECT v.story_id, v.option_index, COUNT(*)::int AS votes
          FROM vibe_story_poll_votes v
          JOIN vibe_stories s ON s.id = v.story_id
          WHERE s.user_id = ${userId}
          GROUP BY v.story_id, v.option_index
        `,
        sql`
          SELECT story_id, option_index FROM vibe_story_poll_votes
          WHERE voter_id = ${userId}
        `,
      ]);

      const { miens, parStory } = construireVotes(
        votesAgreges as any[],
        mesVotesLignes as any[]
      );
      const stories = assemblerRail(
        lignes as any[],
        userId,
        new Set(),
        parStory,
        miens
      );
      return c.json({ stories: stories[0]?.stories || [], success: true });
    } catch (err) {
      console.error(`[vibe-stories] ${etat} error:`, err);
      return c.json({ error: "Erreur chargement des stories." }, 500);
    }
  };

  registerMulti(
    "get",
    ["/api/vibe/stories/active", "/vibe/stories/active", "/v1/stories/active"],
    handleMyStories("active")
  );
  registerMulti(
    "get",
    [
      "/api/vibe/stories/archive",
      "/vibe/stories/archive",
      "/v1/stories/archive",
    ],
    handleMyStories("archive")
  );

  // ── POST /v1/stories — publication, quota et médias contrôlés ────────
  const handleCreateStory = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const userId = await storyUserId(c);
      if (!userId) return c.json({ error: "Token invalide." }, 401);

      await ensureStoriesTables();
      const sql = getDb();

      const body = await c.req.json().catch(() => ({}));
      const items = Array.isArray(body?.items) ? body.items : [];
      if (items.length > STORY_MAX_ITEMS) {
        return c.json(
          { error: `Une story accepte au plus ${STORY_MAX_ITEMS} médias.` },
          400
        );
      }

      const caption =
        typeof body?.caption === "string"
          ? body.caption.trim().slice(0, STORY_MAX_CAPTION)
          : "";
      const visibility = (STORY_VISIBILITIES as readonly string[]).includes(
        body?.visibility
      )
        ? body.visibility
        : "followers";

      // Sondage : une question et au moins deux options lisibles. Un sondage
      // à moitié rempli est refusé plutôt que publié amputé.
      let poll: { options: string[]; question: string } | null = null;
      if (body?.poll && typeof body.poll === "object") {
        const question =
          typeof body.poll.question === "string"
            ? body.poll.question.trim().slice(0, STORY_POLL_MAX_QUESTION)
            : "";
        const options = (
          Array.isArray(body.poll.options) ? body.poll.options : []
        )
          .filter((option: any) => typeof option === "string")
          .map((option: string) =>
            option.trim().slice(0, STORY_POLL_MAX_OPTION)
          )
          .filter((option: string) => option.length > 0)
          .slice(0, STORY_POLL_MAX_OPTIONS);
        if (question && options.length >= 2) {
          poll = { options, question };
        } else if (question || options.length > 0) {
          return c.json(
            {
              error:
                "Sondage incomplet : une question et au moins deux options sont requises.",
            },
            400
          );
        }
      }

      // Stickers : bornés, replacés dans le canevas. Un point malformé est
      // ignoré plutôt que de faire échouer la publication.
      const stickers: Array<{ emoji: string; x: number; y: number }> = [];
      if (Array.isArray(body?.stickers)) {
        for (const brut of body.stickers) {
          const emoji =
            typeof brut?.emoji === "string" ? brut.emoji.slice(0, 8) : "";
          const x = Number(brut?.x);
          const y = Number(brut?.y);
          if (!emoji || !Number.isFinite(x) || !Number.isFinite(y)) continue;
          stickers.push({
            emoji,
            x: Math.min(1, Math.max(0, x)),
            y: Math.min(1, Math.max(0, y)),
          });
          if (stickers.length >= STORY_MAX_STICKERS) break;
        }
      }

      // Mise en forme visuelle de la story (fond, typographie, filtre, cadrage).
      let style: Record<string, unknown> | null = null;
      if (
        body?.style &&
        typeof body.style === "object" &&
        !Array.isArray(body.style)
      ) {
        const brut = body.style as Record<string, unknown>;
        style = {
          backgroundId:
            typeof brut.backgroundId === "string"
              ? brut.backgroundId.slice(0, 32)
              : undefined,
          filterId:
            typeof brut.filterId === "string"
              ? brut.filterId.slice(0, 32)
              : undefined,
          mediaContain: Boolean(brut.mediaContain),
          mediaMirror: Boolean(brut.mediaMirror),
          textAlign:
            brut.textAlign === "left" ||
            brut.textAlign === "center" ||
            brut.textAlign === "right"
              ? brut.textAlign
              : undefined,
          textColor:
            typeof brut.textColor === "string" &&
            /^#[0-9a-fA-F]{6}$/.test(brut.textColor)
              ? brut.textColor
              : undefined,
          textFont:
            typeof brut.textFont === "string"
              ? brut.textFont.slice(0, 24)
              : undefined,
          textPosition:
            brut.textPosition === "top" ||
            brut.textPosition === "center" ||
            brut.textPosition === "bottom"
              ? brut.textPosition
              : undefined,
          textStyle:
            brut.textStyle === "clean" ||
            brut.textStyle === "translucent" ||
            brut.textStyle === "solid" ||
            brut.textStyle === "neon"
              ? brut.textStyle
              : undefined,
        };
      }

      // Une story vide n'a pas de sens : média, légende ou sondage, au moins l'un.
      if (items.length === 0 && !caption && !poll) {
        return c.json(
          {
            error: "Story vide : ajoutez un média, une légende ou un sondage.",
          },
          400
        );
      }

      // Quota journalier, résolu AVANT toute écriture.
      const tier = await resolveStoryTier(userId);
      const limit = getTierDailyStoryLimit(tier);
      const dayKey = getStoryDayKey();
      const usage = await sql`
        SELECT stories_created FROM vibe_story_usage_daily
        WHERE user_id = ${userId} AND usage_date = ${dayKey}::date
        LIMIT 1
      `;
      const used = Number(usage[0]?.stories_created || 0);

      // Quotas retirés : `limit` vaut toujours `null` (illimité) et aucune
      // publication n'est refusée. L'usage reste compté pour l'affichage.

      // Chaque média est vérifié côté serveur : origine du pool, namespace
      // `uploads/`, type, puis taille relue sur l'objet. Le plafond story est
      // indépendant du plafond d'upload par forfait.
      const medias: Array<{
        altText: string;
        height: number | null;
        mediaType: string;
        pathname: string;
        position: number;
        sizeBytes: number;
        url: string;
        width: number | null;
      }> = [];

      for (const [index, item] of items.entries()) {
        const mediaType = String(item?.media_type || item?.mediaType || "");
        if (mediaType !== "image" && mediaType !== "video") {
          return c.json({ error: "Type de média non pris en charge." }, 400);
        }

        const location = resolveStoryMediaLocation(
          item?.url,
          item?.pathname,
          userId
        );
        if (!location) {
          return c.json(
            {
              error:
                "Média inconnu : il doit résulter d'un envoi vers le stockage mAI.",
            },
            400
          );
        }

        const sizeBytes = await readStoredObjectSize(
          location.node,
          location.pathname
        );
        if (sizeBytes === null) {
          return c.json({ error: "Média introuvable sur le stockage." }, 400);
        }
        if (sizeBytes > STORY_MEDIA_MAX_BYTES) {
          return c.json(
            {
              error: `Média trop volumineux (${formatQuotaBytes(
                sizeBytes
              )}) : une story accepte ${formatQuotaBytes(
                STORY_MEDIA_MAX_BYTES
              )} au maximum, quel que soit le forfait.`,
            },
            413
          );
        }

        medias.push({
          altText:
            typeof item?.alt_text === "string"
              ? item.alt_text.slice(0, 500)
              : "",
          height: Number.isFinite(Number(item?.height))
            ? Number(item.height)
            : null,
          mediaType,
          pathname: location.pathname,
          position: index,
          sizeBytes,
          url: location.url,
          width: Number.isFinite(Number(item?.width))
            ? Number(item.width)
            : null,
        });
      }

      const storyId = crypto.randomUUID();
      await sql`
        INSERT INTO vibe_stories (id, user_id, caption, visibility, expires_at, poll, stickers, style)
        VALUES (
          ${storyId}::uuid,
          ${userId},
          ${caption || null},
          ${visibility},
          NOW() + make_interval(hours => ${STORY_TTL_HOURS}),
          ${poll ? JSON.stringify(poll) : null}::jsonb,
          ${stickers.length > 0 ? JSON.stringify(stickers) : null}::jsonb,
          ${style ? JSON.stringify(style) : null}::jsonb
        )
      `;

      for (const media of medias) {
        await sql`
          INSERT INTO vibe_story_media
            (story_id, url, pathname, media_type, file_size_bytes, position, width, height, alt_text)
          VALUES (
            ${storyId}::uuid, ${media.url}, ${media.pathname}, ${media.mediaType},
            ${media.sizeBytes}, ${media.position}, ${media.width}, ${media.height},
            ${media.altText || null}
          )
        `;
      }

      // Compteur : upsert sur la clé (user_id, usage_date), date parisienne.
      await sql`
        INSERT INTO vibe_story_usage_daily (user_id, usage_date, stories_created, updated_at)
        VALUES (${userId}, ${dayKey}::date, 1, NOW())
        ON CONFLICT (user_id, usage_date)
        DO UPDATE SET
          stories_created = vibe_story_usage_daily.stories_created + 1,
          updated_at = NOW()
      `;

      return c.json(
        {
          id: storyId,
          quota: {
            limit,
            remaining: limit === null ? null : Math.max(0, limit - (used + 1)),
            used: used + 1,
          },
          success: true,
        },
        201
      );
    } catch (err) {
      console.error("[vibe-stories] create error:", err);
      return c.json({ error: "Erreur lors de la publication." }, 500);
    }
  };

  registerMulti(
    "post",
    ["/api/vibe/stories", "/vibe/stories", "/v1/stories", "/v1/stories/"],
    handleCreateStory
  );

  // ── PATCH /v1/stories/:id — édition bornée à l'auteur ────────────────
  const handlePatchStory = async (c: any) => {
    try {
      const userId = await storyUserId(c);
      if (!userId) return c.json({ error: "Non authentifié." }, 401);
      const id = String(c.req.param("id") || "");
      if (!id) return c.json({ error: "Story introuvable." }, 404);

      await ensureStoriesTables();
      const sql = getDb();

      const body = await c.req.json().catch(() => ({}));
      const caption =
        typeof body?.caption === "string" ? body.caption.slice(0, 500) : null;
      const visibility = (STORY_VISIBILITIES as readonly string[]).includes(
        body?.visibility
      )
        ? String(body.visibility)
        : null;
      const archiver = body?.archived === true;

      if (caption === null && visibility === null && !archiver) {
        return c.json({ error: "Rien à mettre à jour." }, 400);
      }

      // Clause écrite en entier, valeurs paramétrées : COALESCE garde la colonne
      // précédente quand le champ est absent du corps, et `null` n'est jamais
      // concaténé dans le SQL. `expires_at` ne bouge pas : renommer une story ne
      // prolonge pas sa fenêtre de 24 h.
      const lignes = await sql`
        UPDATE vibe_stories
        SET
          caption = COALESCE(${caption}::text, caption),
          visibility = COALESCE(${visibility}::varchar, visibility),
          archived_at = CASE
            WHEN ${archiver}::boolean THEN COALESCE(archived_at, NOW())
            ELSE archived_at
          END,
          updated_at = NOW()
        WHERE id = ${id}::uuid AND user_id = ${userId} AND deleted_at IS NULL
        RETURNING id, updated_at
      `;

      if (lignes.length === 0) {
        return c.json({ error: "Story introuvable ou accès refusé." }, 404);
      }
      return c.json({ id, success: true });
    } catch (err) {
      console.error("[vibe-stories] patch error:", err);
      return c.json({ error: "Erreur lors de la mise à jour." }, 500);
    }
  };

  registerMulti(
    "patch",
    ["/api/vibe/stories/:id", "/vibe/stories/:id", "/v1/stories/:id"],
    handlePatchStory
  );

  // ── DELETE /v1/stories/:id — soft delete, donc réversible ────────────
  const handleDeleteStory = async (c: any) => {
    try {
      const userId = await storyUserId(c);
      if (!userId) return c.json({ error: "Non authentifié." }, 401);
      const id = String(c.req.param("id") || "");
      if (!id) return c.json({ error: "Story introuvable." }, 404);

      await ensureStoriesTables();
      const sql = getDb();
      const lignes = await sql`
        UPDATE vibe_stories
        SET deleted_at = NOW(), updated_at = NOW()
        WHERE id = ${id}::uuid AND user_id = ${userId} AND deleted_at IS NULL
        RETURNING id
      `;
      if (lignes.length === 0) {
        return c.json({ error: "Story introuvable ou accès refusé." }, 404);
      }
      return c.json({ id, success: true });
    } catch (err) {
      console.error("[vibe-stories] delete error:", err);
      return c.json({ error: "Erreur lors de la suppression." }, 500);
    }
  };

  registerMulti(
    "delete",
    ["/api/vibe/stories/:id", "/vibe/stories/:id", "/v1/stories/:id"],
    handleDeleteStory
  );

  // ── POST /v1/stories/:id/view — vue idempotente ──────────────────────
  const handleViewStory = async (c: any) => {
    try {
      const userId = await storyUserId(c);
      if (!userId) return c.json({ error: "Non authentifié." }, 401);
      const id = String(c.req.param("id") || "");
      if (!id) return c.json({ error: "Story introuvable." }, 404);

      await ensureStoriesTables();
      const sql = getDb();

      // Audiences, blocages, archivage et expiration : la même garde que les
      // réactions et les votes. Une story privée ou expirée n'enregistre
      // jamais de vue.
      const access = await storyInteractionGuard(sql, id, userId);
      if (!access.ok) {
        return c.json({ error: "Story introuvable." }, 404);
      }

      await sql`
        INSERT INTO vibe_story_views (story_id, viewer_id)
        VALUES (${id}::uuid, ${userId})
        ON CONFLICT (story_id, viewer_id) DO NOTHING
      `;
      return c.body(null, 204);
    } catch (err) {
      console.error("[vibe-stories] view error:", err);
      return c.json(
        { error: "Erreur lors de l'enregistrement de la vue." },
        500
      );
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/stories/:id/view",
      "/vibe/stories/:id/view",
      "/v1/stories/:id/view",
    ],
    handleViewStory
  );

  // ── POST /v1/stories/:id/react — allowlist stricte ───────────────────
  const handleReactStory = async (c: any) => {
    try {
      const userId = await storyUserId(c);
      if (!userId) return c.json({ error: "Non authentifié." }, 401);
      const id = String(c.req.param("id") || "");
      const body = await c.req.json().catch(() => ({}));
      const emoji = String(body?.emoji || "");

      if (!id) return c.json({ error: "Story introuvable." }, 404);
      if (!(STORY_REACTIONS as readonly string[]).includes(emoji)) {
        return c.json(
          {
            error: `Réaction non autorisée. Réactions disponibles : ${STORY_REACTIONS.join(
              " "
            )}.`,
          },
          400
        );
      }

      await ensureStoriesTables();
      const sql = getDb();

      // Sans cette garde, un UUID valide permettait de réagir à une story
      // privée, expirée ou appartenant à un compte bloqué.
      const access = await storyInteractionGuard(sql, id, userId);
      if (!access.ok) {
        return c.json({ error: "Story introuvable." }, 404);
      }

      await sql`
        INSERT INTO vibe_story_reactions (story_id, user_id, emoji)
        VALUES (${id}::uuid, ${userId}, ${emoji})
        ON CONFLICT (story_id, user_id, emoji) DO NOTHING
      `;
      return c.json({ emoji, success: true });
    } catch (err) {
      console.error("[vibe-stories] react error:", err);
      return c.json({ error: "Erreur lors de la réaction." }, 500);
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/stories/:id/react",
      "/vibe/stories/:id/react",
      "/v1/stories/:id/react",
    ],
    handleReactStory
  );

  // ── POST /v1/stories/:id/vote — un vote par compte, modifiable ────────
  const handleVoteStory = async (c: any) => {
    try {
      const userId = await storyUserId(c);
      if (!userId) return c.json({ error: "Non authentifié." }, 401);
      const id = String(c.req.param("id") || "");
      if (!id) return c.json({ error: "Story introuvable." }, 404);

      await ensureStoriesTables();
      const sql = getDb();

      const body = await c.req.json().catch(() => ({}));
      const index = Number(body?.option_index ?? body?.optionIndex);

      const access = await storyInteractionGuard(sql, id, userId);
      if (!access.ok) {
        return c.json({ error: "Sondage introuvable." }, 404);
      }
      const brutPoll = lireJsonb(access.story.poll);
      const options = Array.isArray(brutPoll?.options) ? brutPoll.options : [];
      if (options.length === 0) {
        return c.json({ error: "Sondage introuvable." }, 404);
      }
      if (!Number.isInteger(index) || index < 0 || index >= options.length) {
        return c.json({ error: "Option de sondage invalide." }, 400);
      }

      // Un compte, un vote : le rejouer change l'option choisie.
      await sql`
        INSERT INTO vibe_story_poll_votes (story_id, voter_id, option_index)
        VALUES (${id}::uuid, ${userId}, ${index})
        ON CONFLICT (story_id, voter_id)
        DO UPDATE SET option_index = EXCLUDED.option_index, created_at = NOW()
      `;

      const agreges = await sql`
        SELECT option_index, COUNT(*)::int AS votes
        FROM vibe_story_poll_votes
        WHERE story_id = ${id}::uuid
        GROUP BY option_index
      `;
      const counts = options.map((_: any, optionIndex: number) =>
        Number(
          (agreges as any[]).find(
            (ligne: any) => Number(ligne.option_index) === optionIndex
          )?.votes || 0
        )
      );
      return c.json({
        counts,
        myVote: index,
        success: true,
        total: counts.reduce((somme: number, n: number) => somme + n, 0),
      });
    } catch (err) {
      console.error("[vibe-stories] vote error:", err);
      return c.json({ error: "Erreur lors du vote." }, 500);
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/stories/:id/vote",
      "/vibe/stories/:id/vote",
      "/v1/stories/:id/vote",
    ],
    handleVoteStory
  );

  // ── GET /v1/stories/:id/views — qui a regardé, auteur seul ───────────
  const handleStoryViews = async (c: any) => {
    try {
      const userId = await storyUserId(c);
      if (!userId) return c.json({ error: "Non authentifié." }, 401);
      const id = String(c.req.param("id") || "");
      if (!id) return c.json({ error: "Story introuvable." }, 404);

      await ensureStoriesTables();
      const sql = getDb();

      // Propriété d'abord, liste ensuite : la liste de qui a regardé est privée,
      // un visiteur non-auteur ne la consulte pas — même s'il a lui-même vu la
      // story, et même s'il existe une ligne de vue à son nom.
      const [proprietaire] = await sql`
        SELECT user_id FROM vibe_stories WHERE id = ${id}::uuid LIMIT 1
      `;
      if (!proprietaire) {
        return c.json({ error: "Story introuvable." }, 404);
      }
      if (Number(proprietaire.user_id) !== userId) {
        return c.json({ error: "Accès refusé." }, 403);
      }

      const lignes = await sql`
        SELECT v.viewed_at, u.username, p.display_name, p.avatar_url
        FROM vibe_story_views v
        JOIN users u ON u.id = v.viewer_id
        LEFT JOIN profiles p ON p.user_id = v.viewer_id
        WHERE v.story_id = ${id}::uuid
        ORDER BY v.viewed_at DESC
        LIMIT 200
      `;

      return c.json({
        count: lignes.length,
        success: true,
        viewers: (lignes as any[]).map((r) => ({
          avatarUrl: r.avatar_url || null,
          displayName: r.display_name || r.username,
          username: r.username,
          viewedAt: r.viewed_at,
        })),
      });
    } catch (err) {
      console.error("[vibe-stories] views error:", err);
      return c.json({ error: "Erreur chargement des vues." }, 500);
    }
  };

  registerMulti(
    "get",
    [
      "/api/vibe/stories/:id/views",
      "/vibe/stories/:id/views",
      "/v1/stories/:id/views",
    ],
    handleStoryViews
  );

  // ── GET /v1/stories/quota — limite et remaining du jour ──────────────
  const handleStoryQuota = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const userId = await storyUserId(c);
      if (!userId) return c.json({ error: "Token invalide." }, 401);

      await ensureStoriesTables();
      const sql = getDb();
      const tier = await resolveStoryTier(userId);
      const limit = getTierDailyStoryLimit(tier);
      const dayKey = getStoryDayKey();
      const usage = await sql`
        SELECT stories_created FROM vibe_story_usage_daily
        WHERE user_id = ${userId} AND usage_date = ${dayKey}::date
        LIMIT 1
      `;
      const used = Number(usage[0]?.stories_created || 0);

      return c.json({
        limit,
        remaining: limit === null ? null : Math.max(0, limit - used),
        resetsInMs: getMsUntilStoryReset(),
        tier,
        timeZone: STORY_TIME_ZONE,
        used,
      });
    } catch (err) {
      console.error("[vibe-stories] quota error:", err);
      return c.json({ error: "Erreur chargement du quota." }, 500);
    }
  };

  registerMulti(
    "get",
    ["/api/vibe/stories/quota", "/vibe/stories/quota", "/v1/stories/quota"],
    handleStoryQuota
  );
}

