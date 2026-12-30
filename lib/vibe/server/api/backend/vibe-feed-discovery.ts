// @ts-nocheck
import { extractToken, getDb, verifyToken } from "./config";
import { type RegisterMultiFn, resolveHiddenUserIds } from "./vibe-common";
import { attachBookRefs, attachPollsAndCollabs, attachQuotedPosts, ensurePostColumns, fetchPostMedia, publishDuePosts } from "./vibe-posts-core";

const TRENDS_CACHE_TTL_MS = 60_000;
let cachedTrendsPayload: {
  expiresAt: number;
  trends: Array<{
    category: string;
    post_count: number;
    posts: string;
    score: number;
    tag: string;
  }>;
} | null = null;

function formatTrendRow(row: {
  category?: unknown;
  post_count?: unknown;
  score?: unknown;
  tag?: unknown;
}) {
  const count = Number(row.post_count || 0);
  const formatted = count > 1000 ? `${(count / 1000).toFixed(1)}k` : `${count}`;
  return {
    category: String(row.category || "Tendances"),
    post_count: count,
    posts: `${formatted} publications`,
    score: Number(row.score || 0),
    tag: String(row.tag || ""),
  };
}

export function registerVibeFeedDiscoveryRoutes(registerMulti: RegisterMultiFn) {
  // 2. REAL TRENDS & HASHTAGS (PostgreSQL-first + cache 60 s)
  const handleGetTrends = async (c: any) => {
    try {
      const isVitest = Boolean(process.env.VITEST);
      if (
        !isVitest &&
        cachedTrendsPayload &&
        Date.now() < cachedTrendsPayload.expiresAt
      ) {
        c.header?.(
          "Cache-Control",
          "private, max-age=60, stale-while-revalidate=120"
        );
        return c.json({ success: true, trends: cachedTrendsPayload.trends });
      }

      const sql = getDb();

      // Chemin rapide PostgreSQL : agrégation sur la table indexée `post_hashtags`
      try {
        const sqlTrends = await sql`SELECT * FROM vibe_trending_hashtags(10)`;
        if (Array.isArray(sqlTrends) && sqlTrends.length > 0) {
          const formatted = sqlTrends.map(formatTrendRow);
          if (!isVitest) {
            cachedTrendsPayload = {
              expiresAt: Date.now() + TRENDS_CACHE_TTL_MS,
              trends: formatted,
            };
          }
          c.header?.(
            "Cache-Control",
            "private, max-age=60, stale-while-revalidate=120"
          );
          return c.json({ success: true, trends: formatted });
        }
      } catch {
        // Repli transparent vers le scan JS si la migration SQL n'est pas encore active.
      }

      // Chercher les posts récents (48h d'abord, puis 30j si pas assez)
      let recentPosts = await sql`
        SELECT content, likes_count, reposts_count, replies_count, views_count, published_at
        FROM posts
        WHERE published_at > NOW() - INTERVAL '48 hours'
          AND visibility = 'public' AND status = 'published'
        ORDER BY (likes_count * 2 + reposts_count * 3 + replies_count) DESC
        LIMIT 300
      `;

      if (recentPosts.length < 5) {
        recentPosts = await sql`
          SELECT content, likes_count, reposts_count, replies_count, views_count, published_at
          FROM posts
          WHERE published_at > NOW() - INTERVAL '30 days'
            AND visibility = 'public' AND status = 'published'
          ORDER BY (likes_count * 2 + reposts_count * 3 + replies_count) DESC
          LIMIT 300
        `;
      }

      const tagMap: Record<
        string,
        { count: number; engagement: number; recencyBoost: number }
      > = {};
      const now = Date.now();

      for (const p of recentPosts) {
        const text = p.content || "";
        const matches = text.match(/#[\p{L}\p{N}_]+/gu) || [];

        const eng =
          Number(p.likes_count || 0) * 2 +
          Number(p.reposts_count || 0) * 3 +
          Number(p.replies_count || 0) * 2 +
          Number(p.views_count || 0) * 0.1 +
          1;

        const ageHours =
          (now - new Date(p.published_at).getTime()) / (1000 * 3600);
        const recency = ageHours < 6 ? 3 : ageHours < 24 ? 1.5 : 1;

        for (const rawTag of matches) {
          const normalized = rawTag.toLowerCase().trim();
          if (normalized.length <= 1 || normalized.length > 35) continue;

          if (!tagMap[rawTag]) {
            tagMap[rawTag] = { count: 0, engagement: 0, recencyBoost: 0 };
          }
          tagMap[rawTag].count += 1;
          tagMap[rawTag].engagement += eng;
          tagMap[rawTag].recencyBoost += recency;
        }
      }

      const sortedTrends = Object.entries(tagMap)
        .map(([tag, data]) => {
          const score = data.engagement * data.recencyBoost + data.count * 5;
          const formatted =
            data.count > 1000
              ? `${(data.count / 1000).toFixed(1)}k`
              : `${data.count}`;
          const lc = tag.toLowerCase();
          const category =
            lc.includes("mai") ||
            lc.includes("ia") ||
            lc.includes("ai") ||
            lc.includes("llm") ||
            lc.includes("gpt")
              ? "Intelligence Artificielle"
              : lc.includes("tech") ||
                  lc.includes("dev") ||
                  lc.includes("code") ||
                  lc.includes("web")
                ? "Technologie"
                : lc.includes("design") ||
                    lc.includes("art") ||
                    lc.includes("photo") ||
                    lc.includes("ux")
                  ? "Design & Création"
                  : lc.includes("vibe") ||
                      lc.includes("social") ||
                      lc.includes("community")
                    ? "Communauté"
                    : "Tendances";
          return {
            category,
            post_count: data.count,
            posts: `${formatted} publications`,
            score,
            tag,
          };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);

      if (!isVitest) {
        cachedTrendsPayload = {
          expiresAt: Date.now() + TRENDS_CACHE_TTL_MS,
          trends: sortedTrends,
        };
      }
      c.header?.(
        "Cache-Control",
        "private, max-age=60, stale-while-revalidate=120"
      );
      return c.json({ success: true, trends: sortedTrends });
    } catch (err: any) {
      console.error("[Get Trends Error]:", err);
      return c.json({ success: true, trends: [] });
    }
  };

  registerMulti(
    "get",
    ["/api/vibe/trends", "/vibe/trends", "/v1/trends", "/trends"],
    handleGetTrends
  );

  // 2bis. TOP VIBE — meilleures publications des N derniers jours (Explorer)
  // Score d'engagement : likes×1 + reposts×2.5 + réponses×2 + vues×0.1
  // (miroir SQL de rawEngagement).
  const handleTopPosts = async (c: any) => {
    try {
      await ensurePostColumns().catch(() => {});
      const token = extractToken(c.req.raw);
      let currentUserId: number | null = null;
      if (token) {
        try {
          const payload = await verifyToken(token);
          currentUserId = Number(payload.sub || (payload as any).id);
        } catch {}
      }

      const limit = Math.min(
        10,
        Math.max(1, Number(c.req.query("limit") || 5))
      );
      const days = Math.min(90, Math.max(1, Number(c.req.query("days") || 30)));

      const sql = getDb();
      await publishDuePosts();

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
               } as has_bookmarked,
               ${
                 currentUserId
                   ? sql`(SELECT pi.interaction_type FROM post_interactions pi WHERE pi.post_id = p.id AND pi.user_id = ${currentUserId} AND pi.interaction_type IN ('interest_more', 'interest_less') LIMIT 1)`
                   : sql`NULL`
               } as my_feedback
        FROM posts p
        JOIN users u ON u.id = p.author_id
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE p.visibility = 'public' AND COALESCE(p.status, 'published') = 'published'
          AND p.published_at > NOW() - (${days} * INTERVAL '1 day')
        ORDER BY (COALESCE(p.likes_count, 0) * 1.0
                + COALESCE(p.reposts_count, 0) * 2.5
                + COALESCE(p.replies_count, 0) * 2.0
                + COALESCE(p.views_count, 0) * 0.1) DESC,
                 p.published_at DESC
        LIMIT ${limit}
      `;

      const [, , , , { mutedIds, blockedIds }] = await Promise.all([
        fetchPostMedia(posts),
        attachQuotedPosts(posts, currentUserId),
        attachBookRefs(posts, currentUserId).catch(() => {}),
        attachPollsAndCollabs(posts, currentUserId).catch(() => {}),
        resolveHiddenUserIds(currentUserId),
      ]);
      const hiddenAuthorIds = new Set<number>([...mutedIds, ...blockedIds]);
      const visible = posts.filter(
        (p: any) => !hiddenAuthorIds.has(Number(p.author_id))
      );

      return c.json({ posts: visible, success: true });
    } catch (err: any) {
      console.error("[Top Posts Error]:", err);
      return c.json(
        { error: "Publications populaires temporairement indisponibles." },
        503
      );
    }
  };

  registerMulti(
    "get",
    ["/api/vibe/posts/top", "/vibe/posts/top", "/v1/posts/top"],
    handleTopPosts
  );

  // 3. SEARCH POSTS
  const handleSearchPosts = async (c: any) => {
    try {
      await ensurePostColumns().catch(() => {});
      const q = (c.req.query("q") || c.req.query("query") || "").trim();
      if (!q) {
        return c.json({ count: 0, posts: [] });
      }
      const token = extractToken(c.req.raw);
      let currentUserId: number | null = null;
      if (token) {
        try {
          const payload = await verifyToken(token);
          currentUserId = Number(payload.sub || (payload as any).id);
        } catch {}
      }

      const sql = getDb();
      const limit = Math.min(
        50,
        Math.max(1, Number(c.req.query("limit") || 20))
      );
      const offset = Math.max(0, Number(c.req.query("offset") || 0));

      const cleanQ = q.startsWith("#") ? q.slice(1) : q;
      const { mutedIds: searchMuted, blockedIds: searchBlocked } =
        await resolveHiddenUserIds(currentUserId);
      const searchHidden = Array.from(
        new Set<number>([...searchMuted, ...searchBlocked])
      );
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
               } as has_bookmarked,
               ${
                 currentUserId
                   ? sql`(SELECT pi.interaction_type FROM post_interactions pi WHERE pi.post_id = p.id AND pi.user_id = ${currentUserId} AND pi.interaction_type IN ('interest_more', 'interest_less') LIMIT 1)`
                   : sql`NULL`
               } as my_feedback
        FROM posts p
        JOIN users u ON u.id = p.author_id
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE p.visibility = 'public'
          AND COALESCE(p.status, 'published') = 'published'
          AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
          ${
            searchHidden.length > 0
              ? sql`AND NOT (p.author_id = ANY(${searchHidden}::bigint[]))`
              : sql``
          }
          AND (
            p.content ILIKE ('%' || ${cleanQ} || '%')
            OR u.username ILIKE ('%' || ${cleanQ} || '%')
            OR pr.display_name ILIKE ('%' || ${cleanQ} || '%')
          )
        ORDER BY p.published_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;

      await Promise.all([
        fetchPostMedia(posts),
        attachQuotedPosts(posts, currentUserId),
        attachBookRefs(posts, currentUserId).catch(() => {}),
        attachPollsAndCollabs(posts, currentUserId).catch(() => {}),
      ]);

      return c.json({
        count: posts.length,
        posts,
        query: q,
      });
    } catch (err: any) {
      console.error("[Search Posts Error]:", err);
      return c.json({ error: "Erreur recherche publications." }, 500);
    }
  };

  registerMulti(
    "get",
    [
      "/api/vibe/search/posts",
      "/vibe/search/posts",
      "/v1/search/posts",
      "/search/posts",
    ],
    handleSearchPosts
  );

  // 4. UNIFIED GLOBAL SEARCH (posts + users + books + DMs, limit/section)
  const handleSearchUnified = async (c: any) => {
    try {
      await ensurePostColumns().catch(() => {});
      const q = (c.req.query("q") || c.req.query("query") || "").trim();
      if (!q) {
        return c.json({
          books: [],
          messages: [],
          posts: [],
          total: 0,
          users: [],
        });
      }
      const token = extractToken(c.req.raw);
      let currentUserId: number | null = null;
      if (token) {
        try {
          const payload = await verifyToken(token);
          currentUserId = Number(payload.sub || (payload as any).id);
        } catch {}
      }
      const sql = getDb();
      const limit = Math.min(
        10,
        Math.max(1, Number(c.req.query("limit") || 5))
      );
      const cleanQ = q.startsWith("#") ? q.slice(1) : q;
      const { mutedIds: unifiedMuted, blockedIds: unifiedBlocked } =
        await resolveHiddenUserIds(currentUserId);
      const unifiedHiddenPostAuthors = Array.from(
        new Set<number>([...unifiedMuted, ...unifiedBlocked])
      );
      const unifiedBlockedSet = new Set<number>(unifiedBlocked);

      const postsPromise = sql`
        SELECT p.*, pr.display_name, pr.avatar_url, u.username, u.tier,
               (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified
        FROM posts p
        JOIN users u ON u.id = p.author_id
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE p.visibility = 'public'
          AND COALESCE(p.status, 'published') = 'published'
          AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
          ${
            unifiedHiddenPostAuthors.length > 0
              ? sql`AND NOT (p.author_id = ANY(${unifiedHiddenPostAuthors}::bigint[]))`
              : sql``
          }
          AND (
            p.content ILIKE ('%' || ${cleanQ} || '%')
            OR u.username ILIKE ('%' || ${cleanQ} || '%')
            OR pr.display_name ILIKE ('%' || ${cleanQ} || '%')
          )
        ORDER BY p.published_at DESC
        LIMIT ${limit}
      `.catch(() => []);

      const usersPromise = sql`
        SELECT u.id, u.username, u.tier,
          (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
          pr.display_name, pr.avatar_url, pr.bio, pr.followers_count, pr.posts_count
        FROM users u
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE (
          LOWER(u.username) LIKE ${`%${q.toLowerCase()}%`}
          OR LOWER(COALESCE(pr.display_name, '')) LIKE ${`%${q.toLowerCase()}%`}
        )
        ${
          unifiedBlocked.length > 0
            ? sql`AND NOT (u.id = ANY(${unifiedBlocked}::bigint[]))`
            : sql``
        }
        ORDER BY COALESCE(pr.followers_count, 0) DESC
        LIMIT ${limit}
      `.catch(() => []);

      const booksPromise = currentUserId
        ? sql`
        SELECT b.id, b.title, b.icon, b.created_at,
               (SELECT COUNT(*) FROM vibe_book_items bi WHERE bi.book_id = b.id) AS items_count
        FROM vibe_books b
        WHERE b.user_id = ${currentUserId} AND b.title ILIKE ('%' || ${q} || '%')
        ORDER BY b.created_at DESC
        LIMIT ${limit}
      `.catch(() => [])
        : Promise.resolve([]);

      const messagesPromise = currentUserId
        ? sql`
        SELECT m.id, m.conversation_id, m.sender_id, m.recipient_id, m.content, m.is_read, m.created_at
        FROM direct_messages m
        WHERE m.content ILIKE ('%' || ${q} || '%')
          AND m.conversation_id IN (
            SELECT dm.id FROM dm_conversations dm
            WHERE dm.participant_one_id = ${currentUserId} OR dm.participant_two_id = ${currentUserId}
          )
          AND NOT EXISTS (
            SELECT 1 FROM dm_conv_meta meta
            WHERE meta.user_id = ${currentUserId}
              AND meta.partner_id = CASE WHEN m.sender_id = ${currentUserId} THEN m.recipient_id ELSE m.sender_id END
              AND meta.deleted_before IS NOT NULL
              AND m.created_at <= meta.deleted_before
          )
          AND (m.status IS NULL OR m.status = 'sent')
        ORDER BY m.created_at DESC
        LIMIT ${limit}
      `.catch(() => [])
        : Promise.resolve([]);

      const [rawPosts, rawUsers, books, messages] = await Promise.all([
        postsPromise,
        usersPromise,
        booksPromise,
        messagesPromise,
      ]);
      // Défense en profondeur côté JS si la base retourne des lignes inattendues.
      const hiddenPostAuthorSet = new Set<number>(unifiedHiddenPostAuthors);
      const posts = (rawPosts as any[]).filter(
        (p) => !hiddenPostAuthorSet.has(Number(p.author_id))
      );
      const users = (rawUsers as any[]).filter(
        (u) => !unifiedBlockedSet.has(Number(u.id))
      );
      await Promise.all([
        fetchPostMedia(posts).catch(() => {}),
        attachQuotedPosts(posts, currentUserId).catch(() => {}),
        attachBookRefs(posts, currentUserId).catch(() => {}),
        attachPollsAndCollabs(posts, currentUserId).catch(() => {}),
      ]);

      return c.json({
        books,
        messages,
        posts,
        total: posts.length + users.length + books.length + messages.length,
        users,
      });
    } catch (err: any) {
      console.error("[Search Unified Error]:", err);
      return c.json({ error: "Erreur recherche unifiée." }, 500);
    }
  };

  registerMulti(
    "get",
    [
      "/api/vibe/search/unified",
      "/vibe/search/unified",
      "/v1/search/unified",
      "/search/unified",
    ],
    handleSearchUnified
  );
}
