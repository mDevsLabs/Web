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
  getTierMaiTokenLimit,
  getUserQuotaBoost,
  getWeekData,
  isPaidTier,
  rateLimitShared,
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
import {
  canInteractWithPost,
  canViewPost,
  ensurePostColumns,
  ensureProfilePinnedPostsTable,
  isUuid,
  stripHtmlTags,
} from "../vibe-posts-core";


export const MAX_PINNED_POSTS = 2;

export function registerPostCommentsAndPinsRoutes(registerMulti: RegisterMultiFn) {
  // 2quinquies. MISE EN AVANT D'UN POST (Y COMPRIS D'AUTRES COMPTES) SUR SON PROFIL
  // La limite de 2 épinglages compte à la fois les posts de l'auteur et ceux mis en avant.
  const handleProfilePinPost = async (c: any) => {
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
      await ensureProfilePinnedPostsTable();

      const ownCountRows = await sql`
        SELECT COUNT(*)::int AS n FROM posts WHERE author_id = ${userId} AND is_pinned = TRUE
      `;
      const ownCount = Number(ownCountRows[0]?.n || 0);

      if (!pinned) {
        await sql`DELETE FROM profile_pinned_posts WHERE user_id = ${userId} AND post_id = ${postId}::uuid`;
        const foreignCountRows = await sql`
          SELECT COUNT(*)::int AS n FROM profile_pinned_posts WHERE user_id = ${userId}
        `;
        return c.json({
          pinned: false,
          pinned_count: ownCount + Number(foreignCountRows[0]?.n || 0),
          success: true,
        });
      }

      const postRows = await sql`
        SELECT author_id, visibility, COALESCE(status, 'published') AS status
        FROM posts WHERE id = ${postId}::uuid LIMIT 1
      `;
      if (postRows.length === 0) {
        return c.json({ error: "Publication introuvable." }, 404);
      }
      const target = postRows[0];
      if (Number(target.author_id) === userId) {
        return c.json(
          {
            code: "OWN_PIN",
            error:
              "Vos propres publications s'épinglent via « Épingler sur votre profil ».",
          },
          400
        );
      }
      if (target.visibility !== "public" || target.status !== "published") {
        return c.json(
          {
            error:
              "Seule une publication publique peut être mise en avant sur votre profil.",
          },
          403
        );
      }

      // Insertion conditionnelle anti-course : la limite est réévaluée côté SQL
      await sql`
        INSERT INTO profile_pinned_posts (user_id, post_id)
        SELECT ${userId}, ${postId}::uuid
        WHERE ${ownCount} + (SELECT COUNT(*) FROM profile_pinned_posts WHERE user_id = ${userId}) < ${MAX_PINNED_POSTS}
        ON CONFLICT DO NOTHING
      `;
      const existsRows = await sql`
        SELECT 1 FROM profile_pinned_posts WHERE user_id = ${userId} AND post_id = ${postId}::uuid LIMIT 1
      `;
      if (existsRows.length === 0) {
        return c.json(
          {
            code: "PIN_LIMIT",
            error: `Vous ne pouvez épingler que ${MAX_PINNED_POSTS} publications sur votre profil.`,
          },
          400
        );
      }
      const foreignCountRows = await sql`
        SELECT COUNT(*)::int AS n FROM profile_pinned_posts WHERE user_id = ${userId}
      `;
      return c.json({
        pinned: true,
        pinned_count: ownCount + Number(foreignCountRows[0]?.n || 0),
        success: true,
      });
    } catch (err: any) {
      console.error("[Profile Pin Error]:", err);
      return c.json({ error: "Erreur lors de l'épinglage." }, 500);
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/posts/:id/profile-pin",
      "/vibe/posts/:id/profile-pin",
      "/v1/posts/:id/profile-pin",
    ],
    handleProfilePinPost
  );

  const handleAddComment = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

      const postId = c.req.param("id");
      const body = await c.req.json().catch(() => ({}) as any);
      const content = body?.content ?? "";
      const parent_comment_id = body?.parent_comment_id;
      const commentMedia = Array.isArray(body?.media_assets)
        ? body.media_assets
        : [];

      if ((!content || !String(content).trim()) && commentMedia.length === 0) {
        return c.json({ error: "Commentaire vide." }, 400);
      }
      if (String(content).length > 10_000) {
        return c.json(
          { error: "Commentaire trop long (10 000 caractères max)." },
          400
        );
      }
      if (!isUuid(postId)) {
        return c.json({ error: "Identifiant de post invalide." }, 400);
      }

      // Validation des médias de commentaire : max 3 images + 1 vidéo
      const normalizedCommentMedia: Array<{
        url: string;
        media_type: string;
        alt_text: string;
      }> = [];
      let mediaImages = 0;
      let mediaVideos = 0;
      for (const m of commentMedia) {
        if (!m?.url || typeof m.url !== "string") continue;
        const type = String(m.media_type || m.type || "");
        const isVideo =
          type.startsWith("video") || /\.(mp4|webm|mov)(\?|$)/i.test(m.url);
        if (isVideo) mediaVideos++;
        else mediaImages++;
        if (mediaImages > 3 || mediaVideos > 1) {
          return c.json(
            { error: "Maximum 3 images et 1 vidéo par réponse." },
            400
          );
        }
        const url = m.url.trim().slice(0, 2048);
        if (!isAllowedVibeMediaUrlServer(url)) {
          return c.json({ error: VIBE_MEDIA_URL_REJECTED_MESSAGE }, 400);
        }
        normalizedCommentMedia.push({
          alt_text: String(m.alt_text || m.alt || "").slice(0, 500),
          media_type: type || (isVideo ? "video/mp4" : "image/jpeg"),
          url,
        });
      }

      const sql = getDb();
      await ensurePostColumns();

      // L'auteur d'un commentaire doit pouvoir LIRE le post selon son audience,
      // les blocages et le statut de publication. Un UUID connu ne suffit pas :
      // sans cette garde, un compte extérieur pouvait commenter un post privé,
      // abonnés ou cercle et déclencher une notification à son auteur.
      if (!(await canInteractWithPost(userId, postId))) {
        return c.json({ error: "Publication introuvable." }, 404);
      }

      // Commande /mai : réponse IA en commentaire (abonnés Plus, Pro et Max uniquement)
      const plainStart = stripHtmlTags(String(content || "")).trim();
      const isMaiCommand = /^\/mai\b/i.test(plainStart);
      let maiQuestion = "";
      if (isMaiCommand) {
        const tierRows =
          await sql`SELECT tier FROM users WHERE id = ${userId} LIMIT 1`;
        if (!isPaidTier(tierRows[0]?.tier)) {
          return c.json(
            {
              code: "MAI_CMD",
              error:
                "La commande /mai est réservée aux abonnés Plus, Pro et Max.",
              plan_required: true,
            },
            403
          );
        }
        maiQuestion = plainStart.replace(/^\/mai\b/i, "").trim();
        if (!maiQuestion) {
          return c.json(
            { error: "Ajoutez votre question après la commande /mai." },
            400
          );
        }
        if (!(await rateLimitShared(`mai-cmd:${userId}`, 5, 60_000))) {
          return c.json(
            { error: "Trop de commandes /mai. Patientez une minute." },
            429
          );
        }
        const { weekStartStr } = getWeekData();
        const [quotaRow, maiBoost] = await Promise.all([
          sql`SELECT tokens_used FROM weekly_usage WHERE user_id = ${userId}::integer AND week_start = ${weekStartStr}::date LIMIT 1`.catch(
            () => [] as any[]
          ),
          getUserQuotaBoost(sql, userId, "mai"),
        ]);
        const weeklyLimit = getTierMaiTokenLimit(tierRows[0]?.tier) + maiBoost;
        const weeklyUsed = Number(quotaRow[0]?.tokens_used || 0);
        if (weeklyUsed >= weeklyLimit) {
          return c.json(
            {
              code: "mai_quota_exceeded",
              error: "Votre quota mAI hebdomadaire est épuisé.",
              limit: weeklyLimit,
              used: weeklyUsed,
            },
            429
          );
        }
      }

      // Résoudre le parent (profondeur réelle, aplatie au niveau 4 max)
      let parentDepth = 0;
      let effectiveParentId: string | null = null;
      if (parent_comment_id) {
        if (!isUuid(parent_comment_id)) {
          return c.json({ error: "Commentaire parent invalide." }, 400);
        }
        // Le parent appartient FORCÉMENT au post ciblé : sans cette
        // condition, un commentaire du post A pouvait être accroché comme
        // parent d'une réponse publiée sous le post B (fil corrompu et
        // notification envoyée au mauvais auteur).
        const parentRows = await sql`
          SELECT id, depth, parent_comment_id FROM comments
          WHERE id = ${parent_comment_id}::uuid AND post_id = ${postId}::uuid
          LIMIT 1
        `;
        if (parentRows.length === 0) {
          return c.json(
            { error: "Commentaire parent invalide pour cette publication." },
            404
          );
        }
        const parent = parentRows[0];
        // On répond toujours à la racine du fil si le parent est déjà profond
        if (Number(parent.depth) >= 4) {
          effectiveParentId = parent.parent_comment_id || parent.id;
          parentDepth = 3;
        } else {
          effectiveParentId = parent.id;
          parentDepth = Number(parent.depth) || 0;
        }
      }

      const inserted = await sql`
        INSERT INTO comments (post_id, author_id, parent_comment_id, content, depth)
        VALUES (${postId}::uuid, ${userId}, ${effectiveParentId || null}::uuid, ${String(
          content || ""
        ).trim()}, ${parentDepth + 1})
        RETURNING *
      `;

      // Insertion des médias joints au commentaire
      const insertedCommentMedia: any[] = [];
      for (const m of normalizedCommentMedia) {
        try {
          const res = await sql`
            INSERT INTO media_assets (owner_id, post_id, comment_id, url, media_type, alt_text)
            VALUES (${userId}, ${postId}::uuid, ${
              inserted[0].id
            }::uuid, ${m.url}, ${m.media_type}, ${m.alt_text})
            RETURNING id, url, media_type, alt_text
          `;
          if (res?.[0]) insertedCommentMedia.push(res[0]);
        } catch (mediaInsertErr) {
          console.warn("[vibe-posts] Comment media insert:", mediaInsertErr);
        }
      }

      await sql`UPDATE posts SET replies_count = replies_count + 1 WHERE id = ${postId}::uuid`;

      // Temps réel : replies_count actualisé pour l'auteur du post (flux SSE)
      try {
        const statsRows =
          await sql`SELECT author_id, likes_count, reposts_count, replies_count FROM posts WHERE id = ${postId}::uuid LIMIT 1`;
        if (statsRows[0]) {
          await pushRealtimeEvent(statsRows[0].author_id, "post_stats", {
            likes_count: Number(statsRows[0].likes_count || 0),
            post_id: postId,
            replies_count: Number(statsRows[0].replies_count || 0),
            reposts_count: Number(statsRows[0].reposts_count || 0),
          });
        }
      } catch {}

      // Notifier l'auteur du post (ou du commentaire parent) sans se notifier soi-même
      try {
        let notifyId: number | null = null;
        let notifMsg = "a répondu à votre post";
        if (effectiveParentId) {
          const pAuthor =
            await sql`SELECT author_id FROM comments WHERE id = ${effectiveParentId}::uuid LIMIT 1`;
          notifyId = Number(pAuthor[0]?.author_id) || null;
          notifMsg = "a répondu à votre commentaire";
        } else {
          const pAuthor =
            await sql`SELECT author_id FROM posts WHERE id = ${postId}::uuid LIMIT 1`;
          notifyId = Number(pAuthor[0]?.author_id) || null;
        }
        if (
          notifyId &&
          notifyId !== userId &&
          !(await isBlockEitherWay(userId, notifyId))
        ) {
          await sql`
            INSERT INTO notifications (recipient_id, actor_id, type, post_id, comment_id, message)
            VALUES (${notifyId}, ${userId}, 'reply', ${postId}::uuid, ${
              inserted[0]?.id
            }::uuid, ${notifMsg})
          `;
        }

        // Détection et notification des mentions @username dans les commentaires
        try {
          const plainComment = stripHtmlTags(String(content || ""));
          const mentionMatches = Array.from(
            new Set(plainComment.match(/@([a-zA-Z0-9_]{1,30})/g) || [])
          ).map((m: string) => m.slice(1).toLowerCase());
          if (mentionMatches.length > 0) {
            const mentionedUsers = await sql`
              SELECT id, username FROM users
              WHERE LOWER(username) = ANY(${mentionMatches}) AND id <> ${userId}
            `;
            const snippet =
              plainComment.length > 45
                ? `${plainComment.slice(0, 45)}…`
                : plainComment;
            for (const u of mentionedUsers) {
              if (
                Number(u.id) !== notifyId &&
                !(await isBlockEitherWay(userId, Number(u.id)))
              ) {
                await sql`
                  INSERT INTO notifications (recipient_id, actor_id, type, post_id, comment_id, message)
                  VALUES (${u.id}, ${userId}, 'mention', ${postId}::uuid, ${
                    inserted[0]?.id
                  }::uuid, ${`vous a mentionné dans un commentaire : « ${snippet} »`})
                `.catch(() => {});
              }
            }
          }
        } catch (mentionErr) {
          console.warn(
            "[Vibe API] Erreur notification mention commentaire:",
            mentionErr
          );
        }
      } catch {}

      const userRow =
        await sql`SELECT username FROM users WHERE id = ${userId} LIMIT 1`;
      const prRow =
        await sql`SELECT display_name, avatar_url FROM profiles WHERE user_id = ${userId} LIMIT 1`;

      // Réponse mAI asynchrone (même pattern que les DMs) : commentaire de @mai
      // sous le /mai, généré à partir du contenu de la publication uniquement.
      if (isMaiCommand) {
        const maiParentId = String(inserted[0]?.id);
        const maiReplyDepth = Math.min(parentDepth + 2, 4);
        setTimeout(async () => {
          try {
            await ensureMAIAccount();
            const maiUserId = await getMAIUserId(sql);
            if (!maiUserId) return;
            const answer = await generateMAICommentAnswer(sql, {
              postId,
              question: maiQuestion,
              requesterId: userId,
            });
            const replyContent =
              answer ||
              "Je n'ai pas pu générer de réponse pour le moment. Réessayez dans un instant.";
            const aiInserted = await sql`
              INSERT INTO comments (post_id, author_id, parent_comment_id, content, depth)
              VALUES (${postId}::uuid, ${maiUserId}, ${maiParentId}::uuid, ${replyContent}, ${maiReplyDepth})
              RETURNING id
            `;
            await sql`UPDATE posts SET replies_count = replies_count + 1 WHERE id = ${postId}::uuid`;
            try {
              const statsRows =
                await sql`SELECT author_id, likes_count, reposts_count, replies_count FROM posts WHERE id = ${postId}::uuid LIMIT 1`;
              if (statsRows[0]) {
                await pushRealtimeEvent(statsRows[0].author_id, "post_stats", {
                  likes_count: Number(statsRows[0].likes_count || 0),
                  post_id: postId,
                  replies_count: Number(statsRows[0].replies_count || 0),
                  reposts_count: Number(statsRows[0].reposts_count || 0),
                });
              }
            } catch {}
            try {
              await sql`
                INSERT INTO notifications (recipient_id, actor_id, type, post_id, comment_id, message)
                VALUES (${userId}, ${maiUserId}, 'reply', ${postId}::uuid, ${
                  aiInserted[0]?.id
                }::uuid, 'mAI a répondu à votre question /mai')
              `;
            } catch {}
          } catch (aiErr) {
            console.warn("[Vibe API] /mai async:", (aiErr as any)?.message);
          }
        }, 50);
      }

      return c.json(
        {
          ai_pending: isMaiCommand,
          comment: {
            ...inserted[0],
            avatar_url: prRow[0]?.avatar_url,
            display_name: prRow[0]?.display_name || userRow[0]?.username,
            liked_by_me: false,
            media_assets: insertedCommentMedia,
            username: userRow[0]?.username,
          },
          success: true,
        },
        201
      );
    } catch (err: any) {
      console.error("[Add Comment Error]:", err);
      const isMissingTable =
        err?.code === "42P01" ||
        (err?.message?.includes("does not exist") &&
          (err?.message?.includes("comments") ||
            err?.message?.includes("relation")));
      return c.json(
        {
          error: isMissingTable
            ? "Table comments incomplète — migration requise."
            : err?.message || "Erreur ajout commentaire.",
        },
        500
      );
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/posts/:id/comments",
      "/vibe/posts/:id/comments",
      "/v1/posts/:id/comments",
      "/comments/:id",
    ],
        handleAddComment
  );

  // 4. LIKE / UNLIKE A COMMENT
  const handleLikeComment = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);
      const postIdParam = c.req.param("id");
      const commentId = c.req.param("commentId");

      if (!isUuid(commentId)) {
        return c.json({ error: "Identifiant de commentaire invalide." }, 400);
      }
      if (postIdParam && !isUuid(postIdParam)) {
        return c.json({ error: "Identifiant de post invalide." }, 400);
      }

      const sql = getDb();
      await ensurePostColumns().catch(() => {});
      const cmRows = await sql`
        SELECT author_id, post_id FROM comments WHERE id = ${commentId}::uuid LIMIT 1
      `;
      if (cmRows.length === 0) {
        return c.json({ error: "Commentaire introuvable." }, 404);
      }
      const targetPostId = String(cmRows[0].post_id);
      if (postIdParam && targetPostId !== postIdParam) {
        return c.json({ error: "Publication introuvable." }, 404);
      }
      if (!(await canInteractWithPost(userId, targetPostId))) {
        return c.json({ error: "Publication introuvable." }, 404);
      }

      let alreadyLiked = false;
      try {
        const existing = await sql`
          SELECT 1 FROM comment_likes WHERE user_id = ${userId} AND comment_id = ${commentId}::uuid LIMIT 1
        `;
        alreadyLiked = existing.length > 0;
      } catch {
        // Table comment_likes absente : on retombe sur un simple compteur
      }

      if (alreadyLiked) {
        try {
          await sql`DELETE FROM comment_likes WHERE user_id = ${userId} AND comment_id = ${commentId}::uuid`;
        } catch {}
        await sql`UPDATE comments SET likes_count = GREATEST(0, COALESCE(likes_count, 0) - 1) WHERE id = ${commentId}::uuid`;
        const row =
          await sql`SELECT COALESCE(likes_count, 0) as likes_count FROM comments WHERE id = ${commentId}::uuid LIMIT 1`;
        return c.json({
          liked: false,
          likes_count: Number(row[0]?.likes_count || 0),
          success: true,
        });
      }
      try {
        await sql`INSERT INTO comment_likes (user_id, comment_id) VALUES (${userId}, ${commentId}::uuid)`;
      } catch {}
      await sql`UPDATE comments SET likes_count = COALESCE(likes_count, 0) + 1 WHERE id = ${commentId}::uuid`;
      const row =
        await sql`SELECT COALESCE(likes_count, 0) as likes_count FROM comments WHERE id = ${commentId}::uuid LIMIT 1`;

      try {
        const cm =
          await sql`SELECT author_id, post_id FROM comments WHERE id = ${commentId}::uuid LIMIT 1`;
        const authorId = Number(cm[0]?.author_id);
        if (
          authorId &&
          authorId !== userId &&
          !(await isBlockEitherWay(userId, authorId))
        ) {
          await sql`
              INSERT INTO notifications (recipient_id, actor_id, type, post_id, comment_id, message)
              VALUES (${authorId}, ${userId}, 'like', ${
                cm[0]?.post_id
              }::uuid, ${commentId}::uuid, 'a aimé votre commentaire')
            `;
        }
      } catch {}

      return c.json({
        liked: true,
        likes_count: Number(row[0]?.likes_count || 0),
        success: true,
      });
    } catch (err: any) {
      console.error("[Like Comment Error]:", err);
      return c.json({ error: "Erreur lors du like du commentaire." }, 500);
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/posts/:id/comments/:commentId/like",
      "/vibe/posts/:id/comments/:commentId/like",
      "/v1/posts/:id/comments/:commentId/like",
    ],
    handleLikeComment
  );
}

