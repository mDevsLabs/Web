// @ts-nocheck
// ---------------------------------------------------------------------------
// BACKEND VIBE HÔTE — exécuté côté serveur Next.js (`local-app.ts`).
// ---------------------------------------------------------------------------
/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — USERS & PROFILES (vibe-users.ts)
 * User authentication, profile querying, avatar upload, follow graph & search
 * ============================================================================
 */

import type { Hono } from "hono";
import {
  extractToken,
  getDb,
  getTierDailyImageLimit,
  getTierMaiTokenLimit,
  getWeekData,
  rateLimit,
  verifyToken,
} from "../config";
import { isAllowedVibeMediaUrlServer } from "@/lib/vibe/server/media-url";
import { selectStorageNode, uploadWithFallback } from "../storage";
import { decidePublicUpload, extensionForMimeType } from "../upload-policy";
import { ensureCircleTable } from "../vibe-circle";
import { type RegisterMultiFn, resolveHiddenUserIds } from "../vibe-common";
import {
  attachBookRefs,
  attachPollsAndCollabs,
  attachQuotedPosts,
  ensureProfilePinnedPostsTable,
  publishDuePosts,
} from "../vibe-posts-core";

const MAX_INTERESTS = 5;
const MAX_INTEREST_LENGTH = 30;
const MAX_BIO_LENGTH = 2000;
const MAX_WEBSITE_LENGTH = 255;
const MAX_LOCATION_LENGTH = 100;


export function registerVibeUsersReadRoutes(
  _app: Hono,
  registerMulti: RegisterMultiFn
) {
  // 1. CURRENT USER PROFILE & QUOTAS VIA JWT
  const handleMe = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(
        payload.sub || (payload as any).id || (payload as any).userId
      );

      if (!userId || Number.isNaN(userId)) {
        return c.json({ error: "Jeton JWT invalide." }, 401);
      }

      const sql = getDb();
      const userRows = await sql`
        SELECT u.id, u.username, u.email, u.tier, u.avatar_url,
               COALESCE(u.created_at, NOW()) as created_at,
               (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
               pr.display_name, pr.bio, pr.banner_url, pr.website, pr.location, pr.interests, pr.followers_count, pr.following_count, pr.posts_count
        FROM users u
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE u.id = ${userId}
        LIMIT 1
      `;

      if (userRows.length === 0) {
        return c.json({ error: "Utilisateur introuvable." }, 404);
      }

      const row = userRows[0];
      const { weekStartStr, nextResetIso } = getWeekData();
      const [usageRows, imgRows] = await Promise.all([
        sql`SELECT COALESCE(SUM(tokens_used), 0) as tokens FROM weekly_usage WHERE user_id = ${userId} AND week_start = ${weekStartStr}::date`,
        sql`SELECT COALESCE(images_generated, 0) as images FROM daily_image_usage WHERE user_id = ${userId} AND usage_date = CURRENT_DATE`,
      ]);

      const tier = row.tier || "Free";
      const tokenLimit = getTierMaiTokenLimit(tier);
      const imageLimit = getTierDailyImageLimit(tier);
      const tokensUsed = Number(usageRows[0]?.tokens || 0);
      const imagesUsed = Number(imgRows[0]?.images || 0);

      const quotas = {
        dailyImages: {
          limit: imageLimit,
          percent: Math.min(100, Math.round((imagesUsed / imageLimit) * 100)),
          used: imagesUsed,
        },
        resetAt: nextResetIso,
        tier,
        weeklyTokens: {
          limit: tokenLimit,
          percent: Math.min(100, Math.round((tokensUsed / tokenLimit) * 100)),
          used: tokensUsed,
        },
      };

      return c.json({
        profile: {
          avatarUrl: row.avatar_url,
          bannerUrl: row.banner_url,
          bio: row.bio || "",
          displayName: row.display_name || row.username,
          followersCount: row.followers_count || 0,
          followingCount: row.following_count || 0,
          id: row.id,
          interests: row.interests || [],
          is_verified: Boolean(row.is_verified),
          location: row.location || "",
          postsCount: row.posts_count || 0,
          username: row.username,
          website: row.website || "",
        },
        quotas,
        user: {
          avatar_url: row.avatar_url,
          created_at: row.created_at,
          email: row.email,
          id: row.id,
          is_verified: Boolean(row.is_verified),
          tier: row.tier,
          username: row.username,
        },
      });
    } catch (err: any) {
      console.error("[Me Handler Error]:", err);
      return c.json(
        { error: err.message || "Session expirée ou invalide." },
        401
      );
    }
  };

  registerMulti("get", ["/api/vibe/me", "/vibe/me", "/v1/me", "/me"], handleMe);

  // 2. SUGGESTED USERS
  const handleSuggestedUsers = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      let currentUserId: number | null = null;
      if (token) {
        try {
          const payload = await verifyToken(token);
          currentUserId = Number(payload.sub || (payload as any).id);
        } catch {}
      }

      const sql = getDb();
      const rows = await sql`
        SELECT u.id, u.username, u.tier,
               (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
               COALESCE(pr.display_name, u.username) as display_name,
               COALESCE(pr.avatar_url, u.avatar_url) as avatar_url,
               COALESCE(pr.bio, 'Membre Vibe') as bio,
               COALESCE(pr.followers_count, 0) as followers_count
        FROM users u
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE (${currentUserId ? sql`u.id != ${currentUserId}` : true})
        ORDER BY pr.followers_count DESC, u.id DESC
        LIMIT 5
      `;

      return c.json({ users: rows });
    } catch {
      return c.json({ users: [] });
    }
  };

  registerMulti(
    "get",
    [
      "/api/vibe/users/suggested",
      "/vibe/users/suggested",
      "/v1/users/suggested",
      "/users/suggested",
    ],
    handleSuggestedUsers
  );

  // 2bis. TOP VIBERS — meilleurs comptes par abonnés (Explorer)
  const handleTopVibers = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      let currentUserId: number | null = null;
      if (token) {
        try {
          const payload = await verifyToken(token);
          currentUserId = Number(payload.sub || (payload as any).id);
        } catch {}
      }

      const limit = Math.min(
        20,
        Math.max(1, Number(c.req.query("limit") || 5))
      );

      const sql = getDb();
      const rows = await sql`
        SELECT u.id, u.username, u.tier,
               (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
               COALESCE(pr.display_name, u.username) as display_name,
               COALESCE(pr.avatar_url, u.avatar_url) as avatar_url,
               COALESCE(pr.bio, 'Membre Vibe') as bio,
               COALESCE(pr.followers_count, 0) as followers_count,
               ${
                 currentUserId
                   ? sql`EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ${currentUserId} AND f.following_id = u.id)`
                   : sql`FALSE`
               } as is_following
        FROM users u
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE (${currentUserId ? sql`u.id != ${currentUserId}` : true})
          AND LOWER(u.username) NOT IN ('bot', 'mai')
        ORDER BY COALESCE(pr.followers_count, 0) DESC, u.id DESC
        LIMIT ${limit}
      `;

      return c.json({ users: rows });
    } catch {
      return c.json({ users: [] });
    }
  };

  registerMulti(
    "get",
    ["/api/vibe/users/top", "/vibe/users/top", "/v1/users/top", "/users/top"],
    handleTopVibers
  );

  // 2ter. ABONNÉS / ABONNEMENTS D'UN PROFIL (listes paginées, boutons Suivre)
  const handleFollowList = async (c: any, kind: "followers" | "following") => {
    try {
      const username = (c.req.param("username") || "")
        .replace(/^@/, "")
        .toLowerCase()
        .trim();
      if (!username) return c.json({ has_more: false, users: [] });
      let currentUserId: number | null = null;
      const token = extractToken(c.req.raw);
      if (token) {
        try {
          const payload = await verifyToken(token);
          currentUserId = Number(payload.sub || (payload as any).id);
        } catch {}
      }
      const limit = Math.min(
        100,
        Math.max(1, Number(c.req.query("limit") || 20))
      );
      const offset = Math.max(0, Number(c.req.query("offset") || 0));

      const sql = getDb();
      const target =
        await sql`SELECT id FROM users WHERE LOWER(username) = ${username} LIMIT 1`;
      if (target.length === 0) {
        return c.json({ error: "Profil introuvable." }, 404);
      }
      const targetId = Number(target[0].id);

      const users =
        kind === "followers"
          ? await sql`
            SELECT u.id, u.username, u.tier,
                   (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
                   COALESCE(pr.display_name, u.username) as display_name,
                   COALESCE(pr.avatar_url, u.avatar_url) as avatar_url,
                   COALESCE(pr.followers_count, 0) as followers_count,
                   ${
                     currentUserId
                       ? sql`EXISTS (SELECT 1 FROM follows f2 WHERE f2.follower_id = ${currentUserId} AND f2.following_id = u.id)`
                       : sql`FALSE`
                   } as is_following
            FROM follows f
            JOIN users u ON u.id = f.follower_id
            LEFT JOIN profiles pr ON pr.user_id = u.id
            WHERE f.following_id = ${targetId}
            ORDER BY f.created_at DESC
            LIMIT ${limit + 1} OFFSET ${offset}
          `
          : await sql`
            SELECT u.id, u.username, u.tier,
                   (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
                   COALESCE(pr.display_name, u.username) as display_name,
                   COALESCE(pr.avatar_url, u.avatar_url) as avatar_url,
                   COALESCE(pr.followers_count, 0) as followers_count,
                   ${
                     currentUserId
                       ? sql`EXISTS (SELECT 1 FROM follows f2 WHERE f2.follower_id = ${currentUserId} AND f2.following_id = u.id)`
                       : sql`FALSE`
                   } as is_following
            FROM follows f
            JOIN users u ON u.id = f.following_id
            LEFT JOIN profiles pr ON pr.user_id = u.id
            WHERE f.follower_id = ${targetId}
            ORDER BY f.created_at DESC
            LIMIT ${limit + 1} OFFSET ${offset}
          `;

      const hasMore = users.length > limit;
      return c.json({ has_more: hasMore, users: users.slice(0, limit) });
    } catch {
      return c.json({ has_more: false, users: [] });
    }
  };

  const handleProfileFollowers = (c: any) => handleFollowList(c, "followers");
  const handleProfileFollowing = (c: any) => handleFollowList(c, "following");

  registerMulti(
    "get",
    [
      "/api/vibe/profiles/:username/followers",
      "/vibe/profiles/:username/followers",
      "/v1/profiles/:username/followers",
      "/profiles/:username/followers",
    ],
    handleProfileFollowers
  );
  registerMulti(
    "get",
    [
      "/api/vibe/profiles/:username/following",
      "/vibe/profiles/:username/following",
      "/v1/profiles/:username/following",
      "/profiles/:username/following",
    ],
    handleProfileFollowing
  );

  // 3. SEARCH USERS
  const handleSearchUsers = async (c: any) => {
    try {
      const q = (c.req.query("q") || "").trim().toLowerCase();
      if (!q || q.length < 1) return c.json({ users: [] });

      let currentUserId: number | null = null;
      const token = extractToken(c.req.raw);
      if (token) {
        try {
          const payload = await verifyToken(token);
          currentUserId = Number(payload.sub || (payload as any).id);
        } catch {}
      }
      const { blockedIds } = await resolveHiddenUserIds(currentUserId);
      const blockedSet = new Set<number>(blockedIds);

      const sql = getDb();
      const rawUsers = await sql`
        SELECT
          u.id, u.username, u.tier,
          (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
          pr.display_name, pr.avatar_url, pr.bio,
          pr.followers_count, pr.posts_count
        FROM users u
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE (
          LOWER(u.username) LIKE ${`%${q}%`}
          OR LOWER(COALESCE(pr.display_name, '')) LIKE ${`%${q}%`}
        )
        ${
          blockedIds.length > 0
            ? sql`AND NOT (u.id = ANY(${blockedIds}::bigint[]))`
            : sql``
        }
        ORDER BY
          CASE WHEN LOWER(u.username) = ${q} THEN 0
               WHEN LOWER(u.username) LIKE ${`${q}%`} THEN 1
               ELSE 2 END,
          COALESCE(pr.followers_count, 0) DESC
        LIMIT 10
      `;
      const users = (rawUsers as any[]).filter(
        (u) => !blockedSet.has(Number(u.id))
      );
      return c.json({ users });
    } catch (err) {
      console.error("[Search Users Error]:", err);
      return c.json(
        { error: "Recherche utilisateurs temporairement indisponible." },
        503
      );
    }
  };

  registerMulti(
    "get",
    ["/api/vibe/search/users", "/vibe/search/users", "/v1/search/users"],
    handleSearchUsers
  );

  // 3b. ONBOARDING SUGGESTIONS (10 comptes populaires non suivis)
  const handleOnboardingSuggestions = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);
      const sql = getDb();
      const users = await sql`
        SELECT u.id, u.username, u.tier,
          (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
          pr.display_name, pr.avatar_url, pr.bio, pr.followers_count
        FROM users u
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE u.id <> ${userId}
          AND u.id NOT IN (SELECT following_id FROM follows WHERE follower_id = ${userId})
          AND LOWER(u.username) NOT IN ('bot', 'mai')
        ORDER BY COALESCE(pr.followers_count, 0) DESC
        LIMIT 10
      `.catch(() => []);
      return c.json({ users });
    } catch {
      return c.json({ error: "Erreur suggestions onboarding." }, 500);
    }
  };

  registerMulti(
    "get",
    [
      "/api/vibe/onboarding/suggestions",
      "/vibe/onboarding/suggestions",
      "/v1/onboarding/suggestions",
      "/onboarding/suggestions",
    ],
    handleOnboardingSuggestions
  );

  // 3c. ONBOARDING COMPLETE
  const handleOnboardingComplete = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);
      const sql = getDb();
      await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN DEFAULT FALSE`.catch(
        () => {}
      );
      await sql`
        INSERT INTO user_settings (user_id, onboarding_completed)
        VALUES (${userId}, TRUE)
        ON CONFLICT (user_id) DO UPDATE SET onboarding_completed = TRUE, updated_at = NOW()
      `;
      return c.json({ success: true });
    } catch {
      return c.json({ error: "Erreur validation onboarding." }, 500);
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/onboarding/complete",
      "/vibe/onboarding/complete",
      "/v1/onboarding/complete",
      "/onboarding/complete",
    ],
    handleOnboardingComplete
  );

  // 4. GET PROFILE
  const handleGetProfile = async (c: any) => {
    try {
      const rawParam = c.req.param("username") || "";
      const username = rawParam.toLowerCase().trim().replace(/^@/, "");
      const sql = getDb();

      let currentUserId: number | null = null;
      const token = extractToken(c.req.raw);
      if (token) {
        try {
          const payload = await verifyToken(token);
          currentUserId = Number(payload.sub || (payload as any).id);
        } catch {}
      }

      const userRows = await sql`
        SELECT u.id, u.username, u.email, u.tier, u.avatar_url,
               COALESCE(u.created_at, NOW()) as created_at,
               (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
               pr.display_name, pr.bio, pr.banner_url, pr.website, pr.location, pr.interests, pr.followers_count, pr.following_count, pr.posts_count
        FROM users u
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE LOWER(u.username) = ${username}
        LIMIT 1
      `;

      if (userRows.length === 0) {
        return c.json({ error: "Profil introuvable." }, 404);
      }

      const row = userRows[0];

      // Un blocage, dans les deux sens, rend le profil inaccessible : le
      // consulter révélerait les publications et les compteurs d'un compte que
      // l'un des deux a explicitement retiré de sa vue.
      const targetUserId = Number(row.id);
      if (currentUserId && currentUserId !== targetUserId) {
        const blockRows = await sql`
          SELECT 1 FROM blocked_users
          WHERE (user_id = ${currentUserId} AND blocked_user_id = ${targetUserId})
             OR (user_id = ${targetUserId} AND blocked_user_id = ${currentUserId})
          LIMIT 1
        `;
        if (blockRows.length > 0) {
          return c.json({ error: "Profil indisponible." }, 403);
        }
      }

      let isFollowing = false;
      let blockedByMe = false;
      let blockedMe = false;
      let mutedByMe = false;
      // Coche bleue masquée par le propriétaire (colonne ajoutée paresseusement : requête tolérante)
      let hideVerifiedBadge = false;
      try {
        const settingsRows = await sql`
          SELECT hide_verified_badge FROM user_settings WHERE user_id = ${row.id} LIMIT 1
        `;
        hideVerifiedBadge = Boolean(settingsRows[0]?.hide_verified_badge);
      } catch {}
      if (currentUserId && currentUserId !== Number(row.id)) {
        try {
          const followRows = await sql`
            SELECT 1 FROM follows WHERE follower_id = ${currentUserId} AND following_id = ${row.id} LIMIT 1
          `;
          isFollowing = followRows.length > 0;
        } catch {}
        // Statuts sociaux pour l'UI (bannière de blocage, option « Masquer »)
        try {
          const socialRows = await sql`
            SELECT
              EXISTS (SELECT 1 FROM blocked_users WHERE user_id = ${currentUserId} AND blocked_user_id = ${row.id}) AS blocked_by_me,
              EXISTS (SELECT 1 FROM blocked_users WHERE user_id = ${row.id} AND blocked_user_id = ${currentUserId}) AS blocked_me,
              EXISTS (SELECT 1 FROM muted_users WHERE user_id = ${currentUserId} AND muted_user_id = ${row.id}) AS muted_by_me
          `;
          blockedByMe = Boolean(socialRows[0]?.blocked_by_me);
          blockedMe = Boolean(socialRows[0]?.blocked_me);
          mutedByMe = Boolean(socialRows[0]?.muted_by_me);
        } catch {}
      }

      let posts: any[] = [];
      try {
        // Publication paresseuse des vibes planifiées arrivées à échéance
        await publishDuePosts();
        await ensureCircleTable().catch(() => {});
        await ensureProfilePinnedPostsTable().catch(() => {});
        posts = await sql`
          SELECT p.*, pr.display_name, pr.avatar_url, u.username, u.tier,
                 (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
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
                 } as has_bookmarked
          FROM posts p
          JOIN users u ON u.id = p.author_id
          LEFT JOIN profiles pr ON pr.user_id = u.id
          WHERE p.author_id = ${row.id}
            AND (COALESCE(p.status, 'published') = 'published' OR ${currentUserId}::bigint = p.author_id)
            AND (
              p.visibility = 'public'
              OR ${
                currentUserId
                  ? sql`p.author_id = ${currentUserId}
                OR (p.visibility = 'followers' AND EXISTS (SELECT 1 FROM follows f3 WHERE f3.follower_id = ${currentUserId} AND f3.following_id = p.author_id))
                OR (p.visibility = 'circle' AND EXISTS (SELECT 1 FROM circle_members cm3 WHERE cm3.user_id = p.author_id AND cm3.member_user_id = ${currentUserId}))`
                  : sql`FALSE`
              }
            )
          ORDER BY p.is_pinned DESC, p.published_at DESC
          LIMIT 40
        `;

        // Posts d'autres comptes mis en avant sur ce profil (max 2 au total,
        // limite contrôlée côté serveur au moment de l'épinglage)
        try {
          const foreignPinned = await sql`
            SELECT p.*, pr.display_name, pr.avatar_url, u.username, u.tier,
                   (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
                   TRUE AS pinned_by_profile,
                   pu.username AS pinned_by_username,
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
                   } as has_bookmarked
            FROM profile_pinned_posts ppp
            JOIN posts p ON p.id = ppp.post_id
            JOIN users u ON u.id = p.author_id
            LEFT JOIN profiles pr ON pr.user_id = u.id
            LEFT JOIN users pu ON pu.id = ppp.user_id
            WHERE ppp.user_id = ${row.id}
              AND p.author_id <> ${row.id}
              AND p.visibility = 'public'
              AND COALESCE(p.status, 'published') = 'published'
            ORDER BY ppp.created_at DESC
            LIMIT 2
          `;
          if (foreignPinned.length > 0) {
            const ownPinned = posts.filter((p) => p.is_pinned);
            const rest = posts.filter((p) => !p.is_pinned);
            posts = [...ownPinned, ...foreignPinned, ...rest].slice(0, 40);
          }
        } catch {}

        // Charger tous les médias en une seule requête (évite le N+1)
        if (posts.length > 0) {
          const postIds = posts.map((p) => p.id);
          const allMedia = await sql`
            SELECT post_id, url, media_type, alt_text
            FROM media_assets
            WHERE post_id = ANY(${postIds}::uuid[])
          `;
          const mediaByPost = new Map<string, any[]>();
          for (const m of allMedia) {
            const key = String(m.post_id);
            if (!mediaByPost.has(key)) mediaByPost.set(key, []);
            mediaByPost.get(key)!.push({
              alt_text: m.alt_text,
              media_type: m.media_type,
              url: m.url,
            });
          }
          for (const p of posts) {
            p.media_assets = mediaByPost.get(String(p.id)) || [];
          }
        }
        await attachQuotedPosts(posts, currentUserId);
        await attachBookRefs(posts, currentUserId).catch(() => {});
        await attachPollsAndCollabs(posts, currentUserId).catch(() => {});
      } catch (postErr: any) {
        console.error("[Get Profile] Erreur chargement posts:", postErr);
        posts = [];
      }

      return c.json({
        posts,
        profile: {
          avatarUrl: row.avatar_url,
          bannerUrl: row.banner_url,
          bio: row.bio || "",
          blocked_by_me: blockedByMe,
          blocked_me: blockedMe,
          displayName: row.display_name || row.username,
          followersCount: row.followers_count || 0,
          followingCount: row.following_count || 0,
          hide_verified_badge: hideVerifiedBadge,
          id: row.id,
          interests: row.interests || [],
          is_verified: Boolean(row.is_verified),
          isFollowing,
          location: row.location || "",
          muted_by_me: mutedByMe,
          postsCount: row.posts_count || posts.length,
          tier: row.tier || "Free",
          username: row.username,
          website: row.website || "",
        },
      });
    } catch {
      return c.json({ error: "Erreur profil." }, 500);
    }
  };

  registerMulti(
    "get",
    [
      "/api/vibe/profiles/:username",
      "/vibe/profiles/:username",
      "/v1/profiles/:username",
      "/profiles/:username",
      "/profile/:username",
    ],
    handleGetProfile
  );

  // 4b. GET USER LIKED POSTS
  const handleGetUserLikedPosts = async (c: any) => {
    try {
      const rawParam = c.req.param("username") || "";
      const username = rawParam.toLowerCase().trim().replace(/^@/, "");
      const sql = getDb();

      let currentUserId: number | null = null;
      const token = extractToken(c.req.raw);
      if (token) {
        try {
          const payload = await verifyToken(token);
          currentUserId = Number(payload.sub || (payload as any).id);
        } catch {}
      }

      const userRows = await sql`
        SELECT id FROM users WHERE LOWER(username) = ${username} LIMIT 1
      `;
      if (userRows.length === 0) {
        return c.json({ error: "Utilisateur introuvable." }, 404);
      }
      const targetUserId = userRows[0].id;

      const posts = await sql`
        SELECT p.*, pr.display_name, pr.avatar_url, u.username, u.tier,
               (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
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
               } as has_bookmarked
        FROM post_interactions pi
        JOIN posts p ON p.id = pi.post_id
        JOIN users u ON u.id = p.author_id
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE pi.user_id = ${targetUserId} AND pi.interaction_type = 'like' AND p.visibility = 'public'
        ORDER BY pi.created_at DESC
        LIMIT 40
      `;

      if (posts.length > 0) {
        const postIds = posts.map((p) => p.id);
        const allMedia = await sql`
          SELECT post_id, url, media_type, alt_text
          FROM media_assets
          WHERE post_id = ANY(${postIds}::uuid[])
        `;
        const mediaByPost = new Map<string, any[]>();
        for (const m of allMedia) {
          const key = String(m.post_id);
          if (!mediaByPost.has(key)) mediaByPost.set(key, []);
          mediaByPost.get(key)!.push({
            alt_text: m.alt_text,
            media_type: m.media_type,
            url: m.url,
          });
        }
        for (const p of posts) {
          p.media_assets = mediaByPost.get(String(p.id)) || [];
        }
      }
      await attachQuotedPosts(posts, currentUserId);
      await attachBookRefs(posts, currentUserId).catch(() => {});
      await attachPollsAndCollabs(posts, currentUserId).catch(() => {});

      return c.json({ posts });
    } catch (err: any) {
      console.error("[Get User Liked Posts] Erreur:", err);
      return c.json({ error: "Erreur récupération des likes." }, 500);
    }
  };

  registerMulti(
    "get",
    [
      "/api/vibe/profiles/:username/likes",
      "/vibe/profiles/:username/likes",
      "/v1/profiles/:username/likes",
      "/profiles/:username/likes",
    ],
    handleGetUserLikedPosts
  );

}
