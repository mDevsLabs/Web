// @ts-nocheck
// ---------------------------------------------------------------------------
// BACKEND VIBE HÔTE — exécuté côté serveur Next.js (`local-app.ts`).
// ---------------------------------------------------------------------------
/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — POSTS ENGAGEMENT (vibe-posts-engage.ts)
 * Likes, reposts, feedback algorithmique, bookmarks, commentaires & fils,
 * comptage de vues et épinglage sur le profil.
 * Enregistré par vibe-posts.ts (registerVibePostsRoutes) via
 * registerPostEngagementRoutes — l'ordre des registerMulti est inchangé.
 * ============================================================================
 */

import {
  extractToken,
  getDb,
  isPaidTier,
  rateLimit,
  verifyToken,
  withTransaction,
} from "../config";
import {
  isAllowedVibeMediaUrlServer,
  VIBE_MEDIA_URL_REJECTED_MESSAGE,
} from "@/lib/vibe/server/media-url";
import { pushRealtimeEvent } from "../realtime";
import { ensureCircleTable } from "../vibe-circle";
import { isBlockEitherWay, type RegisterMultiFn } from "../vibe-common";
import { ensureMAIAccount, getMAIUserId } from "../vibe-dms";
import { generateMAICommentAnswer } from "../vibe-mai";
import { MAIAgentFleet } from "../vibe-mai-fleet";
import { MAX_PINNED_POSTS } from "./comments-and-pins";
import {
  canInteractWithPost,
  canViewPost,
  ensurePostColumns,
  ensureProfilePinnedPostsTable,
  isUuid,
  stripHtmlTags,
} from "../vibe-posts-core";


export function registerPostInteractionsRoutes(registerMulti: RegisterMultiFn) {
  // 2. LIKES & REPOSTS & BOOKMARKS
  const handleLike = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

      const postId = c.req.param("id");
      if (!isUuid(postId)) {
        return c.json({ error: "Identifiant de post invalide." }, 400);
      }
      const sql = getDb();
      await ensurePostColumns().catch(() => {});

      // L'auteur d'un post privé n'est pas le seul à pouvoir le lire : un
      // like/repost est un engagement soumis à la même audience, statut et
      // aux mêmes blocages que la lecture.
      if (!(await canInteractWithPost(userId, postId))) {
        return c.json({ error: "Publication introuvable." }, 404);
      }

      const rawBody = await c.req.json().catch(() => null);
      const desiredState =
        typeof rawBody?.desired_state === "boolean"
          ? rawBody.desired_state
          : null;

      // BUG-39 : état cible optionnel + verrou transactionnel par
      // (utilisateur, post, type) pour éviter qu'une course de double retrait
      // ne ré-insère le like et ne fausse le compteur.
      const outcome = await withTransaction(async (tx: any) => {
        await tx`
          SELECT pg_advisory_xact_lock(
            hashtext(${`vibe:like:${userId}:${postId}`})
          )
        `;

        if (desiredState !== true) {
          const unliked = await tx`
            WITH removed AS (
              DELETE FROM post_interactions
              WHERE user_id = ${userId} AND post_id = ${postId}::uuid AND interaction_type = 'like'
              RETURNING id
            )
            UPDATE posts
            SET likes_count = GREATEST(0, COALESCE(likes_count, 0) - 1)
            WHERE id = ${postId}::uuid AND EXISTS (SELECT 1 FROM removed)
            RETURNING author_id, likes_count, reposts_count, replies_count
          `;
          if (unliked.length > 0) {
            return { action: "unliked" as const, row: unliked[0] };
          }
          if (desiredState === false) {
            return { action: "noop_unliked" as const, row: null };
          }
        }

        const existingLike = await tx`
          SELECT 1 FROM post_interactions
          WHERE user_id = ${userId} AND post_id = ${postId}::uuid AND interaction_type = 'like'
          LIMIT 1
        `;
        if (existingLike.length > 0) {
          return { action: "noop_liked" as const, row: null };
        }

        const likedRows = await tx`
          WITH inserted AS (
            INSERT INTO post_interactions (user_id, post_id, interaction_type)
            VALUES (${userId}, ${postId}::uuid, 'like')
            ON CONFLICT (user_id, post_id, interaction_type) DO NOTHING
            RETURNING id
          )
          UPDATE posts
          SET likes_count = COALESCE(likes_count, 0) + 1
          WHERE id = ${postId}::uuid AND EXISTS (SELECT 1 FROM inserted)
          RETURNING author_id, likes_count, reposts_count, replies_count, content
        `;
        if (likedRows.length === 0) {
          return { action: "noop_liked" as const, row: null };
        }
        return { action: "liked" as const, row: likedRows[0] };
      });

      if (outcome.action === "unliked" && outcome.row) {
        try {
          await sql`
            DELETE FROM notifications
            WHERE actor_id = ${userId} AND post_id = ${postId}::uuid AND type = 'like'
          `;
        } catch (err) {
          console.error("[Like Notification Delete Error]:", err);
        }
        pushRealtimeEvent(outcome.row.author_id, "post_stats", {
          likes_count: Number(outcome.row.likes_count || 0),
          post_id: postId,
          replies_count: Number(outcome.row.replies_count || 0),
          reposts_count: Number(outcome.row.reposts_count || 0),
        }).catch((err) => console.error("[Like Realtime Error]:", err));
        return c.json({ liked: false, success: true });
      }
      if (outcome.action === "noop_unliked") {
        return c.json({ liked: false, success: true });
      }
      if (outcome.action === "noop_liked") {
        return c.json({ liked: true, success: true });
      }

      const postAuthor = outcome.row ? [outcome.row] : [];
      if (postAuthor.length > 0) {
        // Temps réel : compteurs actualisés pour l'auteur (flux SSE)
        pushRealtimeEvent(postAuthor[0].author_id, "post_stats", {
          likes_count: Number(postAuthor[0].likes_count || 0),
          post_id: postId,
          replies_count: Number(postAuthor[0].replies_count || 0),
          reposts_count: Number(postAuthor[0].reposts_count || 0),
        }).catch(() => {});

        const recipientId = Number(postAuthor[0].author_id);
        if (
          recipientId !== userId &&
          !(await isBlockEitherWay(userId, recipientId))
        ) {
          const rawContent = stripHtmlTags(postAuthor[0].content || "").trim();
          const snippet = rawContent
            ? ` : « ${rawContent.slice(0, 45)}${rawContent.length > 45 ? "…" : ""} »`
            : "";
          const msg = `a aimé votre publication${snippet}`;
          try {
            await sql`
                INSERT INTO notifications (recipient_id, actor_id, type, post_id, message)
                VALUES (${recipientId}, ${userId}, 'like', ${postId}::uuid, ${msg})
              `;
          } catch (err) {
            console.error("[Like Notification Error]:", err);
          }
        }
      }

      return c.json({ liked: true, success: true });
    } catch (err: any) {
      return c.json(
        { error: err.message || "Erreur lors de l'interaction." },
        500
      );
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/posts/:id/like",
      "/vibe/posts/:id/like",
      "/v1/posts/:id/like",
      "/like/:id",
      "/api/vibe/posts/:id/likes",
    ],
    handleLike
  );

  const handleRepost = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

      const postId = c.req.param("id");
      if (!isUuid(postId)) {
        return c.json({ error: "Identifiant de post invalide." }, 400);
      }
      const sql = getDb();
      await ensurePostColumns().catch(() => {});

      if (!(await canInteractWithPost(userId, postId))) {
        return c.json({ error: "Publication introuvable." }, 404);
      }

      const rawBody = await c.req.json().catch(() => null);
      const desiredState =
        typeof rawBody?.desired_state === "boolean"
          ? rawBody.desired_state
          : null;

      // BUG-39 : état cible optionnel + verrou transactionnel par
      // (utilisateur, post, type) pour éviter toute course de double retrait.
      const outcome = await withTransaction(async (tx: any) => {
        await tx`
          SELECT pg_advisory_xact_lock(
            hashtext(${`vibe:repost:${userId}:${postId}`})
          )
        `;

        if (desiredState !== true) {
          const unreposted = await tx`
            WITH removed AS (
              DELETE FROM post_interactions
              WHERE user_id = ${userId} AND post_id = ${postId}::uuid AND interaction_type = 'repost'
              RETURNING id
            )
            UPDATE posts
            SET reposts_count = GREATEST(0, COALESCE(reposts_count, 0) - 1)
            WHERE id = ${postId}::uuid AND EXISTS (SELECT 1 FROM removed)
            RETURNING author_id, likes_count, reposts_count, replies_count
          `;
          if (unreposted.length > 0) {
            return { action: "unreposted" as const, row: unreposted[0] };
          }
          if (desiredState === false) {
            return { action: "noop_unreposted" as const, row: null };
          }
        }

        const existingRepost = await tx`
          SELECT 1 FROM post_interactions
          WHERE user_id = ${userId} AND post_id = ${postId}::uuid AND interaction_type = 'repost'
          LIMIT 1
        `;
        if (existingRepost.length > 0) {
          return { action: "noop_reposted" as const, row: null };
        }

        const repostedRows = await tx`
          WITH inserted AS (
            INSERT INTO post_interactions (user_id, post_id, interaction_type)
            VALUES (${userId}, ${postId}::uuid, 'repost')
            ON CONFLICT (user_id, post_id, interaction_type) DO NOTHING
            RETURNING id
          )
          UPDATE posts
          SET reposts_count = COALESCE(reposts_count, 0) + 1
          WHERE id = ${postId}::uuid AND EXISTS (SELECT 1 FROM inserted)
          RETURNING author_id, likes_count, reposts_count, replies_count, content
        `;
        if (repostedRows.length === 0) {
          return { action: "noop_reposted" as const, row: null };
        }
        return { action: "reposted" as const, row: repostedRows[0] };
      });

      if (outcome.action === "unreposted" && outcome.row) {
        try {
          await sql`
            DELETE FROM notifications
            WHERE actor_id = ${userId} AND post_id = ${postId}::uuid AND type = 'repost'
          `;
        } catch (err) {
          console.error("[Repost Notification Delete Error]:", err);
        }
        pushRealtimeEvent(outcome.row.author_id, "post_stats", {
          likes_count: Number(outcome.row.likes_count || 0),
          post_id: postId,
          replies_count: Number(outcome.row.replies_count || 0),
          reposts_count: Number(outcome.row.reposts_count || 0),
        }).catch((err) => console.error("[Repost Realtime Error]:", err));
        return c.json({ reposted: false, success: true });
      }
      if (outcome.action === "noop_unreposted") {
        return c.json({ reposted: false, success: true });
      }
      if (outcome.action === "noop_reposted") {
        return c.json({ reposted: true, success: true });
      }

      const postAuthor = outcome.row ? [outcome.row] : [];
      if (postAuthor.length > 0) {
        // Temps réel : compteurs actualisés pour l'auteur (flux SSE)
        pushRealtimeEvent(postAuthor[0].author_id, "post_stats", {
          likes_count: Number(postAuthor[0].likes_count || 0),
          post_id: postId,
          replies_count: Number(postAuthor[0].replies_count || 0),
          reposts_count: Number(postAuthor[0].reposts_count || 0),
        }).catch(() => {});

        const recipientId = Number(postAuthor[0].author_id);
        if (
          recipientId !== userId &&
          !(await isBlockEitherWay(userId, recipientId))
        ) {
          const rawContent = stripHtmlTags(postAuthor[0].content || "").trim();
          const snippet = rawContent
            ? ` : « ${rawContent.slice(0, 45)}${rawContent.length > 45 ? "…" : ""} »`
            : "";
          const msg = `a republié votre publication${snippet}`;
          try {
            await sql`
                INSERT INTO notifications (recipient_id, actor_id, type, post_id, message)
                VALUES (${recipientId}, ${userId}, 'repost', ${postId}::uuid, ${msg})
              `;
          } catch (err) {
            console.error("[Repost Notification Error]:", err);
          }
        }
      }

      return c.json({ reposted: true, success: true });
    } catch (err: any) {
      return c.json({ error: err.message || "Erreur lors du repartage." }, 500);
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/posts/:id/repost",
      "/vibe/posts/:id/repost",
      "/v1/posts/:id/repost",
      "/repost/:id",
      "/api/vibe/posts/:id/reposts",
    ],
    handleRepost
  );

  // 2bis. FEEDBACK ALGORITHMIQUE (« Cela m'intéresse » / « Cela ne m'intéresse pas »)
  const handlePostFeedback = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

      const postId = c.req.param("id");
      if (!isUuid(postId)) {
        return c.json({ error: "Identifiant de post invalide." }, 400);
      }

      const body = await c.req.json().catch(() => ({}) as any);
      const value = body?.value;
      if (
        value !== "more" &&
        value !== "less" &&
        value !== null &&
        value !== undefined
      ) {
        return c.json(
          { error: "Valeur de feedback invalide (more | less | null)." },
          400
        );
      }

      const sql = getDb();
      await ensurePostColumns().catch(() => {});
      if (!(await canInteractWithPost(userId, postId))) {
        return c.json({ error: "Publication introuvable." }, 404);
      }

      // Toggle : supprime les deux types puis réinsère si un nouveau choix
      await sql`
        DELETE FROM post_interactions
        WHERE user_id = ${userId} AND post_id = ${postId}::uuid
          AND interaction_type IN ('interest_more', 'interest_less')
      `;
      if (value === "more" || value === "less") {
        const interactionType =
          value === "more" ? "interest_more" : "interest_less";
        await sql`
          INSERT INTO post_interactions (user_id, post_id, interaction_type)
          VALUES (${userId}, ${postId}::uuid, ${interactionType})
          ON CONFLICT (user_id, post_id, interaction_type) DO NOTHING
        `;
      }

      return c.json({ my_feedback: value ?? null, success: true });
    } catch (err: any) {
      console.error("[Post Feedback Error]:", err);
      return c.json(
        { error: "Erreur lors de l'enregistrement du feedback." },
        500
      );
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/posts/:id/feedback",
      "/vibe/posts/:id/feedback",
      "/v1/posts/:id/feedback",
      "/feedback/:id",
    ],
    handlePostFeedback
  );

  const handleBookmark = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

      const postId = c.req.param("id");
      if (!isUuid(postId)) {
        return c.json({ error: "Identifiant de post invalide." }, 400);
      }
      await ensurePostColumns().catch(() => {});
      if (!(await canInteractWithPost(userId, postId))) {
        return c.json({ error: "Publication introuvable." }, 404);
      }

      const rawBody = await c.req.json().catch(() => null);
      const desiredState =
        typeof rawBody?.desired_state === "boolean"
          ? rawBody.desired_state
          : null;

      // BUG-39 : état cible optionnel + verrou transactionnel par
      // (utilisateur, post, bookmark) pour rendre le retrait/ajout idempotent.
      const bookmarked = await withTransaction(async (tx: any) => {
        await tx`
          SELECT pg_advisory_xact_lock(
            hashtext(${`vibe:bookmark:${userId}:${postId}`})
          )
        `;

        if (desiredState !== true) {
          const deleted = await tx`
            DELETE FROM bookmarks
            WHERE user_id = ${userId} AND post_id = ${postId}::uuid
            RETURNING id
          `;
          if (deleted.length > 0) {
            await tx`UPDATE posts SET bookmarks_count = GREATEST(0, bookmarks_count - 1) WHERE id = ${postId}::uuid`;
            return false;
          }
          if (desiredState === false) {
            return false;
          }
        }

        const existing = await tx`
          SELECT id FROM bookmarks WHERE user_id = ${userId} AND post_id = ${postId}::uuid
        `;
        if (existing.length > 0) {
          return true;
        }

        const inserted = await tx`
          INSERT INTO bookmarks (user_id, post_id) VALUES (${userId}, ${postId}::uuid)
          ON CONFLICT (user_id, post_id) DO NOTHING
          RETURNING id
        `;
        if (inserted.length > 0) {
          await tx`UPDATE posts SET bookmarks_count = bookmarks_count + 1 WHERE id = ${postId}::uuid`;
        }
        return true;
      });
      return c.json({ bookmarked, success: true });
    } catch (err: any) {
      return c.json(
        { error: err.message || "Erreur lors de l'enregistrement." },
        500
      );
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/posts/:id/bookmark",
      "/vibe/posts/:id/bookmark",
      "/v1/posts/:id/bookmark",
      "/bookmark/:id",
      "/api/vibe/posts/:id/bookmarks",
    ],
    handleBookmark
  );

  // 3. COMMENTS
  const handleGetComments = async (c: any) => {
    try {
      const postId = c.req.param("id");
      const sql = getDb();

      if (!isUuid(postId)) {
        return c.json({ aiDigest: null, comments: [], count: 0 });
      }

      let currentUserId: number | null = null;
      const token = extractToken(c.req.raw);
      if (token) {
        try {
          const payload = await verifyToken(token);
          currentUserId = Number(payload.sub || (payload as any).id);
        } catch {}
      }

      // Visibilité du post parent : les commentaires d'un post à audience
      // restreinte (Abonnés / Cercle Privé / planifié / bloqué) ne fuient pas par cette route.
      await ensureCircleTable().catch(() => {});
      await ensurePostColumns().catch(() => {});
      if (!(await canViewPost(currentUserId, postId))) {
        return c.json({ aiDigest: null, comments: [], count: 0 });
      }

      const comments = await sql`
        SELECT c.*, u.username, pr.display_name, pr.avatar_url,
               (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified
        FROM comments c
        JOIN users u ON u.id = c.author_id
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE c.post_id = ${postId}::uuid AND c.is_hidden = FALSE
        ORDER BY c.depth ASC, c.likes_count DESC, c.created_at ASC
      `;

      let likedIds = new Set<string>();
      if (currentUserId && comments.length > 0) {
        try {
          const likedRows = await sql`
            SELECT cl.comment_id FROM comment_likes cl
            JOIN comments c ON c.id = cl.comment_id
            WHERE cl.user_id = ${currentUserId} AND c.post_id = ${postId}::uuid
          `;
          likedIds = new Set(likedRows.map((r: any) => String(r.comment_id)));
        } catch {}
      }

      const enriched = comments.map((cm: any) => ({
        ...cm,
        liked_by_me: likedIds.has(String(cm.id)),
      }));

      // Médias joints aux commentaires (3 images / 1 vidéo, légendes incluses)
      try {
        const commentIds = enriched.map((cm: any) => String(cm.id));
        if (commentIds.length > 0) {
          const mediaRows = await sql`
            SELECT comment_id, url, media_type, alt_text
            FROM media_assets
            WHERE comment_id = ANY(${commentIds}::uuid[])
          `;
          const mediaByComment: Record<string, any[]> = {};
          for (const m of mediaRows) {
            (mediaByComment[String(m.comment_id)] ||= []).push({
              alt_text: m.alt_text,
              media_type: m.media_type,
              url: m.url,
            });
          }
          for (const cm of enriched) {
            cm.media_assets = mediaByComment[String(cm.id)] || [];
          }
        }
      } catch (mediaErr) {
        console.warn("[vibe-posts] Comment media hydratation:", mediaErr);
      }

      let aiDigest: string | null = null;
      if (enriched.length >= 2) {
        aiDigest = MAIAgentFleet.synthesizeThread(
          enriched.map((cm: any) => ({
            author: cm.username,
            content: cm.content,
          }))
        );
      }

      return c.json({ aiDigest, comments: enriched, count: enriched.length });
    } catch (err: any) {
      console.error("[Get Comments Error]:", err);
      return c.json({ error: "Erreur récupération réponses." }, 500);
    }
  };

  registerMulti(
    "get",
    [
      "/api/vibe/posts/:id/comments",
      "/vibe/posts/:id/comments",
      "/v1/posts/:id/comments",
      "/comments/:id",
    ],
    handleGetComments
  );

  // 2ter. COMPTAGE D'IMPRESSIONS / VUES
  // Le client dédoublonne par session (IntersectionObserver + dwell 1 s,
  // cf. src/algorithms/viewTracking.ts) ; le serveur incrémente simplement.
  // Nouveau : accepte {duration_ms, dwell_ms, visible_ratio} + auth optionnelle
  // pour alimenter post_views (profil temporel) sans casser l'ancien flux anonyme.
  const handlePostView = async (c: any) => {
    try {
      const postId = c.req.param("id");
      if (!isUuid(postId)) {
        return c.json({ error: "Identifiant de post invalide." }, 400);
      }
      const body = await c.req.json().catch(() => ({}) as any);
      const durationMs = Math.max(
        0,
        Math.min(
          600_000,
          Number(body?.duration_ms ?? body?.dwell_ms ?? 1000) || 1000
        )
      );
      const dwellMs = Math.max(
        0,
        Math.min(600_000, Number(body?.dwell_ms ?? durationMs) || durationMs)
      );
      const visibleRatio = Math.max(
        0,
        Math.min(1, Number(body?.visible_ratio ?? 0.5) || 0.5)
      );
      const completed = dwellMs >= 5000 || durationMs >= 8000;
      const allowedSources = [
        "feed",
        "profile",
        "detail",
        "search",
        "dm",
        "trends",
      ];
      const rawSource = String(body?.source ?? "feed")
        .toLowerCase()
        .slice(0, 20);
      const source = allowedSources.includes(rawSource) ? rawSource : "feed";

      let viewerId: number | null = null;
      try {
        const token = extractToken(c.req.raw);
        if (token) {
          const payload = await verifyToken(token);
          viewerId = Number(payload.sub || (payload as any).id) || null;
        }
      } catch {}

      const sql = getDb();
      await ensurePostColumns().catch(() => {});
      if (!(await canInteractWithPost(viewerId, postId))) {
        return c.json({ error: "Publication introuvable." }, 404);
      }
      const updated = await sql`
        UPDATE posts
        SET views_count = COALESCE(views_count, 0) + 1
        WHERE id = ${postId}::uuid
        RETURNING views_count
      `;
      if (updated.length === 0) {
        return c.json({ error: "Publication introuvable." }, 404);
      }
      // Persistance temporelle (best-effort, n'échoue jamais la vue)
      try {
        await sql`
          INSERT INTO post_views (user_id, post_id, duration_ms, dwell_ms, visible_ratio, completed, source)
          VALUES (${viewerId}, ${postId}::uuid, ${Math.round(durationMs)}, ${Math.round(
            dwellMs
          )}, ${visibleRatio}, ${completed}, ${source})
        `;
        // Mise à jour incrémentale de l'affinité topic (fire-and-forget)
        if (viewerId) {
          try {
            const prow =
              await sql`SELECT content FROM posts WHERE id = ${postId}::uuid LIMIT 1`;
            const content = String(prow[0]?.content || "");
            const tags = Array.from(
              new Set(
                Array.from(content.matchAll(/#([\p{L}\p{N}_]{2,30})/gu)).map(
                  (m: any) => String(m[1]).toLowerCase()
                )
              )
            ).slice(0, 5);
            for (const tag of tags) {
              await sql`
                INSERT INTO user_topic_affinity (user_id, topic, total_time_ms, views, score, updated_at)
                VALUES (${viewerId}, ${tag}, ${Math.round(durationMs)}, 1, ${Math.min(
                  1,
                  durationMs / 30_000
                )}, NOW())
                ON CONFLICT (user_id, topic)
                DO UPDATE SET
                  total_time_ms = user_topic_affinity.total_time_ms + ${Math.round(durationMs)},
                  views = user_topic_affinity.views + 1,
                  score = LEAST(1, user_topic_affinity.score * 0.95 + ${Math.min(
                    1,
                    durationMs / 30_000
                  )} * 0.2),
                  updated_at = NOW()
              `.catch(() => {});
            }
          } catch {}
        }
      } catch {}
      return c.json({
        success: true,
        views_count: Number(updated[0].views_count || 0),
      });
    } catch (err: any) {
      console.warn("[Post View Error]:", err);
      return c.json({ success: false, views_count: null });
    }
  };

  registerMulti(
    "post",
    ["/api/vibe/posts/:id/view", "/vibe/posts/:id/view", "/v1/posts/:id/view"],
    handlePostView
  );

  // 2quater. ÉPINGLAGE SUR LE PROFIL (maximum 2 posts épinglés par auteur)
  const handlePinPost = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

      const postId = c.req.param("id");
      if (!isUuid(postId)) {
        return c.json({ error: "Identifiant de post invalide." }, 400);
      }

      const body = await c.req.json().catch(() => ({}) as any);
      const pinned = Boolean(body.pinned);

      const sql = getDb();
      const owned = await sql`
        SELECT id FROM posts WHERE id = ${postId}::uuid AND author_id = ${userId} LIMIT 1
      `;
      if (owned.length === 0) {
        return c.json(
          { error: "Publication introuvable ou non autorisée." },
          403
        );
      }

      if (pinned) {
        const alreadyPinned = await sql`
          SELECT 1 FROM posts WHERE id = ${postId}::uuid AND is_pinned = TRUE LIMIT 1
        `;
        if (alreadyPinned.length === 0) {
          const countRows = await sql`
            SELECT COUNT(*)::int AS n FROM posts WHERE author_id = ${userId} AND is_pinned = TRUE
          `;
          if (Number(countRows[0]?.n || 0) >= MAX_PINNED_POSTS) {
            return c.json(
              {
                code: "PIN_LIMIT",
                error: `Vous ne pouvez épingler que ${MAX_PINNED_POSTS} publications sur votre profil.`,
              },
              400
            );
          }
        }
      }

      await sql`
        UPDATE posts SET is_pinned = ${pinned} WHERE id = ${postId}::uuid AND author_id = ${userId}
      `;
      const countRows = await sql`
        SELECT COUNT(*)::int AS n FROM posts WHERE author_id = ${userId} AND is_pinned = TRUE
      `;
      return c.json({
        pinned,
        pinned_count: Number(countRows[0]?.n || 0),
        success: true,
      });
    } catch (err: any) {
      console.error("[Pin Post Error]:", err);
      return c.json({ error: "Erreur lors de l'épinglage." }, 500);
    }
  };

  registerMulti(
    "post",
    ["/api/vibe/posts/:id/pin", "/vibe/posts/:id/pin", "/v1/posts/:id/pin"],
    handlePinPost
  );

}
