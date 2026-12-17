// ---------------------------------------------------------------------------
// BACKEND VIBE HÔTE — exécuté côté serveur Next.js (`local-app.ts`).
// ---------------------------------------------------------------------------
/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — POSTS CRUD & EXTENSIONS (vibe-posts-crud.ts)
 * Création / lecture / modification / suppression de posts, sondages (vote),
 * statistiques créateur, co-signature, posts programmés et brouillons serveur.
 * Enregistré par vibe-posts.ts (registerVibePostsRoutes) via
 * registerPostCrudRoutes — l'ordre des registerMulti est inchangé.
 * ============================================================================
 */

import {
  extractToken,
  getDb,
  isPaidTier,
  rateLimit,
  verifyToken,
} from "../config";
import { pushRealtimeEvent } from "../realtime";
import {
  isAllowedVibeMediaUrlServer,
  VIBE_MEDIA_URL_REJECTED_MESSAGE,
} from "@/lib/vibe/server/media-url";
import { ensureBooksTables } from "../vibe-books";
import { ensureCircleTable } from "../vibe-circle";
import { isBlockEitherWay, type RegisterMultiFn } from "../vibe-common";
import { MAIAgentFleet } from "../vibe-mai-fleet";
import {
  attachBookRefs,
  attachPollsAndCollabs,
  attachQuotedPosts,
  canInteractWithPost,
  ensurePostColumns,
  extractBookRefIds,
  fetchPostMedia,
  isUuid,
  publishDuePosts,
  stripHtmlTags,
  syncPostBookRefs,
  visibilityFilter,
} from "../vibe-posts-core";

import { POST_CHARS_LIMIT_FREE, POST_CHARS_LIMIT_PAID, postCharsError } from "./create-and-stats";

export function registerPostCrudManageRoutes(registerMulti: RegisterMultiFn) {
  // 1e. COLLABORATION accept / decline (co-auteur invité uniquement)
  const handleCollabRespond = async (c: any, accept: boolean) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);
      const postId = c.req.param("id");
      if (!isUuid(postId)) {
        return c.json({ error: "Identifiant invalide." }, 400);
      }
      const sql = getDb();
      await ensurePostColumns();
      const rows =
        await sql`SELECT status FROM post_collaborators WHERE post_id = ${postId}::uuid AND user_id = ${userId} LIMIT 1`;
      if (rows.length === 0) {
        return c.json({ error: "Aucune invitation." }, 404);
      }
      await sql`
        UPDATE post_collaborators
        SET status = ${accept ? "accepted" : "declined"}, accepted_at = ${
          accept ? new Date().toISOString() : null
        }::timestamptz
        WHERE post_id = ${postId}::uuid AND user_id = ${userId}
      `;
      try {
        const postRows =
          await sql`SELECT author_id FROM posts WHERE id = ${postId}::uuid LIMIT 1`;
        const authorId = Number(postRows[0]?.author_id);
        if (authorId) {
          await sql`
            INSERT INTO notifications (recipient_id, actor_id, type, post_id, message)
            VALUES (${authorId}, ${userId}, 'mention', ${postId}::uuid, ${
              accept
                ? "a accepté votre invitation de co-signature"
                : "a décliné votre invitation de co-signature"
            })
          `.catch(() => {});
          await pushRealtimeEvent(authorId, "notification", {
            actor_id: userId,
            post_id: postId,
            type: accept ? "collab_accepted" : "collab_declined",
          }).catch(() => {});
        }
      } catch {}
      return c.json({
        status: accept ? "accepted" : "declined",
        success: true,
      });
    } catch {
      return c.json({ error: "Erreur réponse collaboration." }, 500);
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/posts/:id/collaborate/accept",
      "/vibe/posts/:id/collaborate/accept",
      "/v1/posts/:id/collaborate/accept",
      "/posts/:id/collaborate/accept",
    ],
    (c: any) => handleCollabRespond(c, true)
  );
  registerMulti(
    "post",
    [
      "/api/vibe/posts/:id/collaborate/decline",
      "/vibe/posts/:id/collaborate/decline",
      "/v1/posts/:id/collaborate/decline",
      "/posts/:id/collaborate/decline",
    ],
    (c: any) => handleCollabRespond(c, false)
  );

  // 1f. SCHEDULED LIST + RESCHEDULE (gate Plus/Pro/Max, null = publier aussitôt)
  const handleScheduledList = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);
      const sql = getDb();
      await ensurePostColumns();
      const posts = await sql`
        SELECT p.*, pr.display_name, pr.avatar_url, u.username
        FROM posts p
        JOIN users u ON u.id = p.author_id
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE p.author_id = ${userId} AND p.status = 'scheduled'
        ORDER BY p.scheduled_at ASC
      `;
      await fetchPostMedia(posts);
      await attachPollsAndCollabs(posts, userId);
      return c.json({ posts });
    } catch {
      return c.json({ error: "Erreur posts programmés." }, 500);
    }
  };

  registerMulti(
    "get",
    [
      "/api/vibe/posts/scheduled",
      "/vibe/posts/scheduled",
      "/v1/posts/scheduled",
      "/posts/scheduled",
    ],
    handleScheduledList
  );

  const handleReschedule = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);
      const postId = c.req.param("id");
      if (!isUuid(postId)) {
        return c.json({ error: "Identifiant invalide." }, 400);
      }
      const body = await c.req.json().catch(() => ({}));
      const sql = getDb();
      const existing =
        await sql`SELECT id, author_id FROM posts WHERE id = ${postId}::uuid LIMIT 1`;
      if (existing.length === 0) {
        return c.json({ error: "Publication introuvable." }, 404);
      }
      if (Number(existing[0].author_id) !== userId) {
        return c.json({ error: "Réservé à l'auteur." }, 403);
      }
      const tierRows =
        await sql`SELECT tier FROM users WHERE id = ${userId} LIMIT 1`;
      if (!isPaidTier(tierRows[0]?.tier)) {
        return c.json(
          {
            error:
              "La planification des vibes est réservée aux abonnés Plus, Pro et Max.",
            plan_required: true,
          },
          403
        );
      }
      const raw = body?.scheduled_at;
      if (raw === null || raw === "") {
        await sql`UPDATE posts SET status = 'published', scheduled_at = NULL, published_at = NOW(), updated_at = NOW() WHERE id = ${postId}::uuid`;
        return c.json({ status: "published", success: true });
      }
      const ts = Date.parse(String(raw || ""));
      if (Number.isNaN(ts) || ts <= Date.now()) {
        return c.json(
          { error: "Date de planification invalide ou passée." },
          400
        );
      }
      const scheduledAt = new Date(ts).toISOString();
      await sql`UPDATE posts SET status = 'scheduled', scheduled_at = ${scheduledAt}::timestamptz, updated_at = NOW() WHERE id = ${postId}::uuid`;
      return c.json({
        scheduled_at: scheduledAt,
        status: "scheduled",
        success: true,
      });
    } catch {
      return c.json({ error: "Erreur replanification." }, 500);
    }
  };

  registerMulti(
    "patch",
    [
      "/api/vibe/posts/:id/reschedule",
      "/vibe/posts/:id/reschedule",
      "/v1/posts/:id/reschedule",
      "/posts/:id/reschedule",
    ],
    handleReschedule
  );

  // 1g. DRAFTS CRUD (multi-brouillons, tri updated_at DESC)
  const handleDraftsList = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);
      const sql = getDb();
      await ensurePostColumns();
      const drafts =
        await sql`SELECT * FROM post_drafts WHERE user_id = ${userId} ORDER BY updated_at DESC LIMIT 20`;
      return c.json({ drafts });
    } catch {
      return c.json({ error: "Erreur brouillons." }, 500);
    }
  };

  registerMulti(
    "get",
    ["/api/vibe/drafts", "/vibe/drafts", "/v1/drafts", "/drafts"],
    handleDraftsList
  );

  const handleDraftUpsert = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);
      const body = await c.req.json().catch(() => ({}));
      const draftId = c.req.param("id") || (body as any)?.id;
      const html = String(body?.html || "");
      const text = String(body?.text || "");
      if (!html && !text) return c.json({ error: "Brouillon vide." }, 400);
      const visibility = ["public", "followers", "circle", "private"].includes(
        body?.visibility
      )
        ? body.visibility
        : "public";
      const scheduledAt = body?.scheduled_at
        ? new Date(Date.parse(String(body.scheduled_at))).toISOString()
        : null;
      const aiGenerated = Boolean(body?.ai_generated);
      const mediaAssets = Array.isArray(body?.media_assets)
        ? body.media_assets.slice(0, 10)
        : [];
      const sql = getDb();
      await ensurePostColumns();
      if (draftId && isUuid(String(draftId))) {
        const owned = await sql`SELECT id FROM post_drafts WHERE id = ${String(
          draftId
        )}::uuid AND user_id = ${userId} LIMIT 1`;
        if (owned.length === 0) {
          return c.json({ error: "Brouillon introuvable." }, 404);
        }
        await sql`
          UPDATE post_drafts
          SET html = ${html}, text = ${text}, visibility = ${visibility}, scheduled_at = ${scheduledAt}::timestamptz,
              ai_generated = ${aiGenerated}, media_assets = ${JSON.stringify(
                mediaAssets
              )}::jsonb, updated_at = NOW()
          WHERE id = ${String(draftId)}::uuid
        `;
        return c.json({ id: String(draftId), success: true });
      }
      const inserted = await sql`
        INSERT INTO post_drafts (user_id, html, text, visibility, scheduled_at, ai_generated, media_assets)
        VALUES (${userId}, ${html}, ${text}, ${visibility}, ${scheduledAt}::timestamptz, ${aiGenerated}, ${JSON.stringify(
          mediaAssets
        )}::jsonb)
        RETURNING id
      `;
      return c.json({ id: String(inserted[0]?.id), success: true }, 201);
    } catch {
      return c.json({ error: "Erreur sauvegarde brouillon." }, 500);
    }
  };

  registerMulti(
    "post",
    ["/api/vibe/drafts", "/vibe/drafts", "/v1/drafts", "/drafts"],
    handleDraftUpsert
  );
  registerMulti(
    "put",
    [
      "/api/vibe/drafts/:id",
      "/vibe/drafts/:id",
      "/v1/drafts/:id",
      "/drafts/:id",
    ],
    handleDraftUpsert
  );

  const handleDraftDelete = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);
      const draftId = c.req.param("id");
      if (!isUuid(String(draftId))) {
        return c.json({ error: "Identifiant invalide." }, 400);
      }
      const sql = getDb();
      await sql`DELETE FROM post_drafts WHERE id = ${String(
        draftId
      )}::uuid AND user_id = ${userId}`;
      return c.json({ success: true });
    } catch {
      return c.json({ error: "Erreur suppression brouillon." }, 500);
    }
  };

  registerMulti(
    "delete",
    [
      "/api/vibe/drafts/:id",
      "/vibe/drafts/:id",
      "/v1/drafts/:id",
      "/drafts/:id",
    ],
    handleDraftDelete
  );

  const handleGetPost = async (c: any) => {
    try {
      const postId = c.req.param("id");
      const token = extractToken(c.req.raw);
      let currentUserId: number | null = null;
      if (token) {
        try {
          const payload = await verifyToken(token);
          currentUserId = Number(payload.sub || (payload as any).id);
        } catch {}
      }

      const sql = getDb();
      await ensureCircleTable().catch(() => {});
      const rows = await sql`
        SELECT p.*, pr.display_name, pr.avatar_url, u.username,
               ${
                 currentUserId
                   ? sql`(SELECT COUNT(*) FROM post_interactions WHERE post_id = p.id AND user_id = ${currentUserId} AND interaction_type = 'like') > 0`
                   : sql`FALSE`
               } as has_liked,
               ${
                 currentUserId
                   ? sql`(SELECT COUNT(*) FROM post_interactions WHERE post_id = p.id AND user_id = ${currentUserId} AND interaction_type = 'repost') > 0`
                   : sql`FALSE`
               } as has_reposted,
               ${
                 currentUserId
                   ? sql`(SELECT COUNT(*) FROM bookmarks WHERE post_id = p.id AND user_id = ${currentUserId}) > 0`
                   : sql`FALSE`
               } as has_bookmarked,
               ${
                 currentUserId
                   ? sql`(SELECT pi.interaction_type FROM post_interactions pi WHERE pi.post_id = p.id AND pi.user_id = ${currentUserId} AND pi.interaction_type IN ('interest_more', 'interest_less') LIMIT 1)`
                   : sql`NULL`
               } as my_feedback
        FROM posts p
        JOIN users u ON u.id = p.author_id
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE p.id = ${postId}::uuid ${visibilityFilter(currentUserId)}
        LIMIT 1
      `;

      if (rows.length === 0) {
        return c.json({ error: "Publication introuvable." }, 404);
      }

      // Une vibe planifiée n'est visible que par son auteur
      if (
        (rows[0] as any).status === "scheduled" &&
        Number((rows[0] as any).author_id) !== currentUserId
      ) {
        return c.json({ error: "Publication introuvable." }, 404);
      }

      const media =
        await sql`SELECT * FROM media_assets WHERE post_id = ${postId}::uuid ORDER BY position ASC, created_at ASC`.catch(
          async () =>
            await sql`SELECT * FROM media_assets WHERE post_id = ${postId}::uuid`
        );
      const postResult = { ...rows[0], media_assets: media };
      await attachQuotedPosts([postResult], currentUserId);
      await attachPollsAndCollabs([postResult], currentUserId);
      await attachBookRefs([postResult], currentUserId).catch(() => {});
      return c.json({ post: postResult });
    } catch {
      return c.json({ error: "Erreur lors de la récupération." }, 500);
    }
  };

  registerMulti(
    "get",
    ["/api/vibe/posts/:id", "/vibe/posts/:id", "/v1/posts/:id", "/posts/:id"],
    handleGetPost
  );

  const handleDeletePost = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

      const postId = c.req.param("id");
      const sql = getDb();

      const deleted = await sql`
        DELETE FROM posts WHERE id = ${postId}::uuid AND author_id = ${userId} RETURNING id
      `;

      if (deleted.length === 0) {
        return c.json(
          { error: "Publication introuvable ou non autorisée." },
          403
        );
      }

      await sql`UPDATE profiles SET posts_count = GREATEST(0, posts_count - 1) WHERE user_id = ${userId}`;
      return c.json({ message: "Publication supprimée.", success: true });
    } catch {
      return c.json({ error: "Erreur suppression." }, 500);
    }
  };

  registerMulti(
    "delete",
    ["/api/vibe/posts/:id", "/vibe/posts/:id", "/v1/posts/:id", "/posts/:id"],
    handleDeletePost
  );

  // 1bis. ÉDITION D'UNE PUBLICATION (auteur uniquement)
  const handleUpdatePost = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

      const postId = c.req.param("id");
      if (!isUuid(postId)) {
        return c.json({ error: "Identifiant de post invalide." }, 400);
      }

      const body = await c.req.json();
      const { content, media_assets = [] } = body;

      const sql = getDb();
      await ensurePostColumns();

      const existing =
        await sql`SELECT id, author_id, status, scheduled_at FROM posts WHERE id = ${postId}::uuid LIMIT 1`;
      if (existing.length === 0) {
        return c.json({ error: "Publication introuvable." }, 404);
      }
      if (Number(existing[0].author_id) !== userId) {
        return c.json(
          { error: "Seul l'auteur peut modifier cette publication." },
          403
        );
      }

      if (!content || !String(content).trim()) {
        return c.json({ error: "Le contenu est obligatoire." }, 400);
      }

      // Limite de longueur par forfait (texte brut, balises de mise en forme exclues)
      const tierRows =
        await sql`SELECT tier FROM users WHERE id = ${userId} LIMIT 1`;
      const isPaid = isPaidTier(tierRows[0]?.tier);
      const charLimit = isPaid ? POST_CHARS_LIMIT_PAID : POST_CHARS_LIMIT_FREE;
      if (stripHtmlTags(String(content)).length > charLimit) {
        return c.json(postCharsError(isPaid, charLimit), 400);
      }

      const safety = MAIAgentFleet.assessContentSafety(stripHtmlTags(content));
      if (!safety.isSafe) {
        return c.json(
          { error: `Publication refusée : ${safety.flagReason}` },
          403
        );
      }

      // Re-planification éventuelle (réservée Plus/Pro/Max)
      let scheduledAt: string | null = null;
      if (body.scheduled_at !== undefined) {
        if (body.scheduled_at === null || body.scheduled_at === "") {
          scheduledAt = null;
        } else {
          const ts = Date.parse(String(body.scheduled_at));
          if (Number.isNaN(ts) || ts <= Date.now()) {
            return c.json(
              { error: "Date de planification invalide ou passée." },
              400
            );
          }
          if (!isPaid) {
            return c.json(
              {
                error:
                  "La planification des vibes est réservée aux abonnés Plus, Pro et Max.",
                plan_required: true,
              },
              403
            );
          }
          scheduledAt = new Date(ts).toISOString();
        }
      }

      // Audience mise à jour si fournie (Public / Abonnés / Cercle Privé / privé)
      const visibilityUpdate = [
        "public",
        "followers",
        "circle",
        "private",
      ].includes(body.visibility)
        ? body.visibility
        : null;

      const updated = await sql`
        UPDATE posts
        SET content = ${String(content).trim()},
            toxicity_score = ${safety.toxicityScore},
            visibility = COALESCE(${visibilityUpdate}, visibility),
            updated_at = NOW(),
            published_at = CASE WHEN ${scheduledAt}::timestamptz IS NULL AND status = 'scheduled' THEN NOW() ELSE published_at END,
            status = CASE
              WHEN ${scheduledAt}::timestamptz IS NOT NULL THEN 'scheduled'
              ELSE 'published'
            END,
            scheduled_at = ${scheduledAt}::timestamptz
        WHERE id = ${postId}::uuid AND author_id = ${userId}
        RETURNING *
      `;
      if (updated.length === 0) {
        return c.json({ error: "Publication introuvable." }, 404);
      }

      // Références de Livres : resynchronisées avec le nouveau contenu
      const updatedBookRefIds = extractBookRefIds(String(content));
      if (updatedBookRefIds.length > 0) {
        await ensureBooksTables(sql).catch(() => {});
      }
      await syncPostBookRefs(sql, postId, updatedBookRefIds);

      // Remplacement des médias (légendes incluses) si la liste est fournie
      const insertedMediaList: any[] = [];
      if (Array.isArray(media_assets)) {
        // Validation AVANT le DELETE : refuser une URL ne doit pas laisser le
        // post sans médias.
        if (
          media_assets.some(
            (media: any) =>
              media?.url && !isAllowedVibeMediaUrlServer(String(media.url).trim())
          )
        ) {
          return c.json({ error: VIBE_MEDIA_URL_REJECTED_MESSAGE }, 400);
        }
        await sql`DELETE FROM media_assets WHERE post_id = ${postId}::uuid AND comment_id IS NULL`;
        const inferMediaType = (
          url: string,
          fallback = "image/jpeg"
        ): string => {
          try {
            const ext = url.split("?")[0].split(".").pop()?.toLowerCase();
            switch (ext) {
              case "png":
                return "image/png";
              case "webp":
                return "image/webp";
              case "gif":
                return "image/gif";
              case "jpg":
              case "jpeg":
                return "image/jpeg";
              case "mp4":
                return "video/mp4";
              case "webm":
                return "video/webm";
              case "mov":
                return "video/quicktime";
              default:
                return fallback;
            }
          } catch {
            return fallback;
          }
        };
        const mediaPositions = Array.isArray(body.media_positions)
          ? body.media_positions
          : [];
        for (let mi = 0; mi < media_assets.length; mi++) {
          const media = media_assets[mi];
          if (!media?.url) continue;
          const urlStr = String(media.url).trim();
          if (!urlStr) continue;
          const position = Number.isFinite(Number(mediaPositions[mi]))
            ? Number(mediaPositions[mi])
            : mi;
          let res: any[] = [];
          try {
            res = await sql`
              INSERT INTO media_assets (owner_id, post_id, url, media_type, file_size_bytes, alt_text, position)
              VALUES (${userId}, ${postId}::uuid, ${urlStr}, ${
                media.media_type || media.type || inferMediaType(urlStr)
              },
                      ${Math.max(
                        0,
                        Math.round(
                          Number(media.file_size_bytes ?? media.size ?? 0) || 0
                        )
                      )},
                      ${media.alt_text || media.alt || ""}, ${position})
              RETURNING id, url, media_type, file_size_bytes, alt_text, position
            `;
          } catch {
            // Colonne position absente (base ancienne) : insertion sans ordre
            res = await sql`
              INSERT INTO media_assets (owner_id, post_id, url, media_type, file_size_bytes, alt_text)
              VALUES (${userId}, ${postId}::uuid, ${urlStr}, ${
                media.media_type || media.type || inferMediaType(urlStr)
              },
                      ${Math.max(
                        0,
                        Math.round(
                          Number(media.file_size_bytes ?? media.size ?? 0) || 0
                        )
                      )},
                      ${media.alt_text || media.alt || ""})
              RETURNING id, url, media_type, file_size_bytes, alt_text
            `;
          }
          if (res?.[0]) insertedMediaList.push(res[0]);
        }
      }

      const userRow =
        await sql`SELECT username FROM users WHERE id = ${userId} LIMIT 1`;
      const profileRow =
        await sql`SELECT display_name, avatar_url FROM profiles WHERE user_id = ${userId} LIMIT 1`;
      const updatedPost: any = {
        ...updated[0],
        avatar_url: profileRow[0]?.avatar_url,
        display_name: profileRow[0]?.display_name || userRow[0]?.username,
        media_assets: insertedMediaList,
        quoted_post: null,
        username: userRow[0]?.username,
      };
      await attachQuotedPosts([updatedPost], userId);
      await attachBookRefs([updatedPost], userId).catch(() => {});

      return c.json({ post: updatedPost, success: true });
    } catch (err: any) {
      console.error("[Vibe API] Error updating post:", err);
      return c.json(
        { error: "Erreur lors de la modification de la publication." },
        500
      );
    }
  };

  registerMulti(
    "patch",
    ["/api/vibe/posts/:id", "/vibe/posts/:id", "/v1/posts/:id", "/posts/:id"],
    handleUpdatePost
  );
}

