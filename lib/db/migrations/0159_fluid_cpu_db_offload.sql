-- Migration 0159: déport prioritaire du calcul vers PostgreSQL (économie Fluid CPU).
-- Ajoute les extensions pg_trgm/pgcrypto (tolérantes), la colonne estimatedTokens
-- sur Message_v2, les tables de curriculum Quizzly, les index trigrammes GIN,
-- le stockage/trigger des hashtags Vibe, ainsi que les fonctions SQL ensemblistes
-- (statistiques, recherche unifiée, feed/tendances/polling Vibe, réplication notifications).
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

--> statement-breakpoint
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pgcrypto;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

--> statement-breakpoint
ALTER TABLE "Message_v2" ADD COLUMN IF NOT EXISTS "estimatedTokens" integer;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyCurriculumChapter" (
  "id" text PRIMARY KEY NOT NULL,
  "year" varchar(12) NOT NULL,
  "subjectId" varchar(40) NOT NULL,
  "subjectLabel" varchar(80) NOT NULL,
  "chapterFile" varchar(4) NOT NULL,
  "order" integer NOT NULL,
  "title" text NOT NULL,
  "units" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "updatedAt" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "QuizzlyCurriculumChapter_year_subject_order_idx"
  ON "QuizzlyCurriculumChapter" ("year", "subjectId", "order");

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "QuizzlyCurriculumQuiz" (
  "id" text PRIMARY KEY NOT NULL,
  "year" varchar(12) NOT NULL,
  "subjectId" varchar(40) NOT NULL,
  "subjectLabel" varchar(80) NOT NULL,
  "chapterFile" varchar(4) NOT NULL,
  "chapterOrder" integer NOT NULL,
  "chapterTitle" text NOT NULL,
  "unitId" varchar(8) NOT NULL,
  "unitTitle" text NOT NULL,
  "quizKey" varchar(8) NOT NULL,
  "position" integer NOT NULL,
  "title" text NOT NULL,
  "questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "updatedAt" timestamp DEFAULT now() NOT NULL
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "QuizzlyCurriculumQuiz_year_subject_pos_idx"
  ON "QuizzlyCurriculumQuiz" ("year", "subjectId", "position");

--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    IF to_regclass('"Chat"') IS NOT NULL THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS "Chat_title_trgm_idx" ON "Chat" USING gin ("title" gin_trgm_ops)';
    END IF;
    IF to_regclass('"Project"') IS NOT NULL THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS "Project_name_trgm_idx" ON "Project" USING gin ("name" gin_trgm_ops)';
    END IF;
    IF to_regclass('"Page"') IS NOT NULL THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS "Page_title_trgm_idx" ON "Page" USING gin ("title" gin_trgm_ops)';
    END IF;
    IF to_regclass('"ProjectFile"') IS NOT NULL THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS "ProjectFile_fileName_trgm_idx" ON "ProjectFile" USING gin ("fileName" gin_trgm_ops)';
    END IF;
    IF to_regclass('"Skill"') IS NOT NULL THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS "Skill_name_trgm_idx" ON "Skill" USING gin ("name" gin_trgm_ops)';
    END IF;
    IF to_regclass('"Agent"') IS NOT NULL THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS "Agent_name_trgm_idx" ON "Agent" USING gin ("name" gin_trgm_ops)';
    END IF;
    IF to_regclass('"UserMemory"') IS NOT NULL THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS "UserMemory_content_trgm_idx" ON "UserMemory" USING gin ("content" gin_trgm_ops)';
    END IF;
    IF to_regclass('"MusicTrack"') IS NOT NULL THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS "MusicTrack_title_trgm_idx" ON "MusicTrack" USING gin ("title" gin_trgm_ops)';
    END IF;
    IF to_regclass('cloud_files') IS NOT NULL THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS "cloud_files_original_name_trgm_idx" ON cloud_files USING gin (original_name gin_trgm_ops)';
    END IF;
    IF to_regclass('posts') IS NOT NULL THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS "posts_content_trgm_idx" ON posts USING gin (content gin_trgm_ops)';
    END IF;
    IF to_regclass('users') IS NOT NULL THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS "users_username_trgm_idx" ON users USING gin (username gin_trgm_ops)';
    END IF;
    IF to_regclass('profiles') IS NOT NULL THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS "profiles_display_name_trgm_idx" ON profiles USING gin (display_name gin_trgm_ops)';
    END IF;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('posts') IS NOT NULL THEN
    EXECUTE '
      CREATE TABLE IF NOT EXISTS post_hashtags (
        post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        tag TEXT NOT NULL,
        tag_lower TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (post_id, tag_lower)
      )
    ';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_post_hashtags_created_tag ON post_hashtags (created_at DESC, tag_lower)';
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION sync_post_hashtags_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF to_regclass('post_hashtags') IS NULL THEN
    RETURN NEW;
  END IF;

  DELETE FROM post_hashtags WHERE post_id = NEW.id;

  IF NEW.content IS NOT NULL AND NEW.content LIKE '%#%' THEN
    INSERT INTO post_hashtags (post_id, tag, tag_lower, created_at)
    SELECT
      NEW.id,
      MIN(m[1]) AS tag,
      LOWER(m[1]) AS tag_lower,
      COALESCE(NEW.published_at, NOW())
    FROM regexp_matches(NEW.content, '#[[:alnum:]_]{1,34}', 'g') AS m
    WHERE char_length(m[1]) BETWEEN 2 AND 35
    GROUP BY LOWER(m[1])
    ON CONFLICT (post_id, tag_lower) DO UPDATE
      SET tag = EXCLUDED.tag,
          created_at = EXCLUDED.created_at;
  END IF;

  RETURN NEW;
END;
$$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('posts') IS NOT NULL AND to_regclass('post_hashtags') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_posts_sync_hashtags ON posts;
    CREATE TRIGGER trg_posts_sync_hashtags
      AFTER INSERT OR UPDATE OF content, published_at ON posts
      FOR EACH ROW
      EXECUTE FUNCTION sync_post_hashtags_fn();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION vibe_trending_hashtags(p_limit integer DEFAULT 10)
RETURNS TABLE (
  tag text,
  category text,
  post_count integer,
  posts text,
  score double precision
)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_recent_count integer := 0;
  v_window interval := INTERVAL '48 hours';
BEGIN
  SELECT COUNT(*) INTO v_recent_count
  FROM (
    SELECT 1
    FROM posts
    WHERE published_at > NOW() - INTERVAL '48 hours'
      AND visibility = 'public'
      AND COALESCE(status, 'published') = 'published'
    LIMIT 5
  ) sub;

  IF v_recent_count < 5 THEN
    v_window := INTERVAL '30 days';
  END IF;

  RETURN QUERY
  WITH recent_posts AS (
    SELECT
      p.id,
      p.content,
      (
        COALESCE(p.likes_count, 0) * 2.0
        + COALESCE(p.reposts_count, 0) * 3.0
        + COALESCE(p.replies_count, 0) * 2.0
        + COALESCE(p.views_count, 0) * 0.1
        + 1.0
      )::double precision AS eng,
      CASE
        WHEN EXTRACT(EPOCH FROM (NOW() - p.published_at)) / 3600.0 < 6 THEN 3.0
        WHEN EXTRACT(EPOCH FROM (NOW() - p.published_at)) / 3600.0 < 24 THEN 1.5
        ELSE 1.0
      END::double precision AS recency
    FROM posts p
    WHERE p.published_at > NOW() - v_window
      AND p.visibility = 'public'
      AND COALESCE(p.status, 'published') = 'published'
    ORDER BY (COALESCE(p.likes_count, 0) * 2 + COALESCE(p.reposts_count, 0) * 3 + COALESCE(p.replies_count, 0)) DESC
    LIMIT 300
  ),
  extracted AS (
    SELECT
      m[1] AS raw_tag,
      rp.eng,
      rp.recency
    FROM recent_posts rp
    CROSS JOIN LATERAL regexp_matches(COALESCE(rp.content, ''), '#[[:alnum:]_]+', 'g') AS m
    WHERE char_length(m[1]) BETWEEN 2 AND 35
  ),
  grouped AS (
    SELECT
      e.raw_tag AS tag,
      COUNT(*)::integer AS cnt,
      SUM(e.eng) AS total_eng,
      SUM(e.recency) AS total_recency
    FROM extracted e
    GROUP BY e.raw_tag
  )
  SELECT
    g.tag,
    CASE
      WHEN LOWER(g.tag) ~ '(mai|ia|ai|llm|gpt)' THEN 'Intelligence Artificielle'
      WHEN LOWER(g.tag) ~ '(tech|dev|code|web)' THEN 'Technologie'
      WHEN LOWER(g.tag) ~ '(design|art|photo|ux)' THEN 'Design & Création'
      WHEN LOWER(g.tag) ~ '(vibe|social|community)' THEN 'Communauté'
      ELSE 'Tendances'
    END AS category,
    g.cnt AS post_count,
    CASE
      WHEN g.cnt > 1000 THEN to_char(g.cnt / 1000.0, 'FM999990.0') || 'k publications'
      ELSE g.cnt::text || ' publications'
    END AS posts,
    (g.total_eng * g.total_recency + g.cnt * 5.0)::double precision AS score
  FROM grouped g
  ORDER BY score DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 50));
END;
$$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION vibe_for_you_feed(
  p_viewer_id bigint DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 20), 50));
  v_offset integer := GREATEST(0, COALESCE(p_offset, 0));
  v_result jsonb;
BEGIN
  WITH viewer_settings AS (
    SELECT
      COALESCE(us.hide_reposts, FALSE) AS hide_reposts,
      COALESCE(
        ARRAY(
          SELECT LOWER(BTRIM(kw))
          FROM unnest(COALESCE(us.blocked_keywords, ARRAY[]::text[])) AS kw
          WHERE BTRIM(kw) <> ''
        ),
        ARRAY[]::text[]
      ) AS blocked_keywords
    FROM user_settings us
    WHERE p_viewer_id IS NOT NULL AND us.user_id = p_viewer_id
    LIMIT 1
  ),
  hidden_authors AS (
    SELECT muted_user_id AS uid FROM muted_users WHERE p_viewer_id IS NOT NULL AND user_id = p_viewer_id
    UNION
    SELECT blocked_user_id AS uid FROM blocked_users WHERE p_viewer_id IS NOT NULL AND user_id = p_viewer_id
    UNION
    SELECT user_id AS uid FROM blocked_users WHERE p_viewer_id IS NOT NULL AND blocked_user_id = p_viewer_id
  ),
  followed_authors AS (
    SELECT following_id AS uid FROM follows WHERE p_viewer_id IS NOT NULL AND follower_id = p_viewer_id
  ),
  author_affinity AS (
    SELECT
      p.author_id,
      LEAST(1.0, COUNT(*)::double precision / 5.0) AS aff
    FROM post_interactions pi
    JOIN posts p ON p.id = pi.post_id
    WHERE p_viewer_id IS NOT NULL
      AND pi.user_id = p_viewer_id
      AND pi.interaction_type IN ('like', 'repost')
    GROUP BY p.author_id
    ORDER BY COUNT(*) DESC
    LIMIT 50
  ),
  author_feedback AS (
    SELECT
      p.author_id,
      LEAST(3, COUNT(*) FILTER (WHERE pi.interaction_type = 'interest_more'))
        - LEAST(3, COUNT(*) FILTER (WHERE pi.interaction_type = 'interest_less')) AS author_delta
    FROM (
      SELECT pi2.interaction_type, pi2.post_id
      FROM post_interactions pi2
      WHERE p_viewer_id IS NOT NULL
        AND pi2.user_id = p_viewer_id
        AND pi2.interaction_type IN ('interest_more', 'interest_less')
      ORDER BY pi2.created_at DESC
      LIMIT 200
    ) pi
    JOIN posts p ON p.id = pi.post_id
    GROUP BY p.author_id
  ),
  viewer_dwell AS (
    SELECT
      pv.post_id,
      SUM(pv.duration_ms)::double precision AS total_ms
    FROM post_views pv
    WHERE p_viewer_id IS NOT NULL
      AND pv.user_id = p_viewer_id
      AND pv.created_at > NOW() - INTERVAL '30 days'
    GROUP BY pv.post_id
  ),
  candidates AS (
    SELECT
      p.*,
      pr.display_name,
      pr.avatar_url,
      u.username,
      u.tier,
      (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) AS is_verified,
      EXISTS (SELECT 1 FROM media_assets ma WHERE ma.post_id = p.id) AS has_media,
      CASE
        WHEN p_viewer_id IS NULL THEN FALSE
        ELSE EXISTS (SELECT 1 FROM post_interactions pi WHERE pi.post_id = p.id AND pi.user_id = p_viewer_id AND pi.interaction_type = 'like')
      END AS has_liked,
      CASE
        WHEN p_viewer_id IS NULL THEN FALSE
        ELSE EXISTS (SELECT 1 FROM post_interactions pi WHERE pi.post_id = p.id AND pi.user_id = p_viewer_id AND pi.interaction_type = 'repost')
      END AS has_reposted,
      CASE
        WHEN p_viewer_id IS NULL THEN FALSE
        ELSE EXISTS (SELECT 1 FROM bookmarks b WHERE b.post_id = p.id AND b.user_id = p_viewer_id)
      END AS has_bookmarked,
      CASE
        WHEN p_viewer_id IS NULL THEN NULL
        ELSE (
          SELECT pi.interaction_type
          FROM post_interactions pi
          WHERE pi.post_id = p.id
            AND pi.user_id = p_viewer_id
            AND pi.interaction_type IN ('interest_more', 'interest_less')
          LIMIT 1
        )
      END AS my_feedback,
      (fa.uid IS NOT NULL) AS is_followed,
      COALESCE(aa.aff, 0.0) AS affinity,
      COALESCE(af.author_delta, 0) AS author_delta,
      COALESCE(vd.total_ms, 0.0) AS dwell_ms
    FROM (
      SELECT p0.*
      FROM posts p0
      WHERE p0.visibility = 'public'
        AND COALESCE(p0.status, 'published') = 'published'
      ORDER BY p0.published_at DESC
      LIMIT 300
    ) p
    JOIN users u ON u.id = p.author_id
    LEFT JOIN profiles pr ON pr.user_id = u.id
    LEFT JOIN viewer_settings vs ON TRUE
    LEFT JOIN followed_authors fa ON fa.uid = p.author_id
    LEFT JOIN author_affinity aa ON aa.author_id = p.author_id
    LEFT JOIN author_feedback af ON af.author_id = p.author_id
    LEFT JOIN viewer_dwell vd ON vd.post_id = p.id
    WHERE (
      (p_viewer_id IS NOT NULL AND p.author_id = p_viewer_id)
      OR (
        NOT EXISTS (SELECT 1 FROM hidden_authors ha WHERE ha.uid = p.author_id)
        AND NOT (
          COALESCE(vs.hide_reposts, FALSE)
          AND COALESCE((to_jsonb(p)->>'is_repost')::boolean, FALSE)
        )
        AND NOT (
          COALESCE(array_length(vs.blocked_keywords, 1), 0) > 0
          AND EXISTS (
            SELECT 1 FROM unnest(vs.blocked_keywords) kw
            WHERE POSITION(kw IN LOWER(COALESCE(p.content, ''))) > 0
          )
        )
      )
    )
  ),
  scored AS (
    SELECT
      c.*,
      GREATEST(0.05, EXTRACT(EPOCH FROM (NOW() - c.published_at)) / 3600.0) AS age_hours,
      (
        COALESCE(c.likes_count, 0) * 1.0
        + COALESCE(c.reposts_count, 0) * 2.5
        + COALESCE(c.replies_count, 0) * 2.0
        + COALESCE(c.views_count, 0) * 0.1
      ) AS raw_eng,
      GREATEST(-1.0, LEAST(1.0,
        0.35 * (c.author_delta / 3.0) + 0.10 * LEAST(1.0, c.dwell_ms / 30000.0)
      )) AS interest_signal
    FROM candidates c
  ),
  ranked_raw AS (
    SELECT
      s.*,
      EXP((-LN(2.0) * s.age_hours) / 18.0) AS freshness_score,
      LEAST(1.0, LOG(10.0, s.raw_eng + 1.0) / 2.5) AS engagement_score,
      LEAST(1.0, s.raw_eng / GREATEST(0.5, s.age_hours) / 8.0) AS velocity_score,
      CASE
        WHEN s.is_followed THEN 0.7 + 0.3 * s.affinity
        ELSE 0.2 + 0.5 * s.affinity
      END AS proximity_score,
      GREATEST(0.0, 1.0 - COALESCE(s.toxicity_score, 0.0) * 2.5) AS safety_factor,
      (CASE WHEN s.is_verified THEN 1.15 ELSE 1.0 END) * (CASE WHEN s.has_media THEN 1.10 ELSE 1.0 END) AS boost_factor,
      (1.0 + 0.35 * s.interest_signal) AS interest_factor,
      CASE
        WHEN s.dwell_ms > 0 THEN LEAST(1.0, LOG(10.0, s.dwell_ms / 1000.0 + 1.0) / 1.5)
        ELSE 0.0
      END AS dwell_score
    FROM scored s
  ),
  final_scored AS (
    SELECT
      r.*,
      GREATEST(
        0,
        LEAST(
          100,
          ROUND(
            (
              0.30 * r.freshness_score
              + 0.22 * r.engagement_score
              + 0.09 * r.proximity_score
              + 0.18 * r.velocity_score
              + 0.08 * (1.0 - 0.6 * 0.4)
              + 0.13 * r.dwell_score
            ) * r.safety_factor * r.boost_factor * r.interest_factor * 100.0
          )
        )
      )::integer AS rec_score
    FROM ranked_raw r
  ),
  diversified AS (
    SELECT
      fs.*,
      ROW_NUMBER() OVER (PARTITION BY fs.author_id ORDER BY fs.rec_score DESC, fs.published_at DESC) AS author_rank
    FROM final_scored fs
  ),
  ordered_all AS (
    SELECT
      d.*,
      ROW_NUMBER() OVER (
        ORDER BY
          CASE WHEN d.author_rank <= 3 THEN 0 ELSE 1 END ASC,
          d.rec_score DESC,
          d.published_at DESC
      ) AS global_rank,
      COUNT(*) OVER () AS total_ranked
    FROM diversified d
  ),
  page_rows AS (
    SELECT *
    FROM ordered_all
    WHERE global_rank > v_offset AND global_rank <= v_offset + v_limit
    ORDER BY global_rank ASC
  )
  SELECT jsonb_build_object(
    'total', COALESCE((SELECT MAX(total_ranked) FROM page_rows), 0),
    'posts', COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', pr.id,
            'author_id', pr.author_id,
            'content', pr.content,
            'format', pr.format,
            'visibility', pr.visibility,
            'status', pr.status,
            'scheduled_at', pr.scheduled_at,
            'quoted_post_id', pr.quoted_post_id,
            'likes_count', pr.likes_count,
            'reposts_count', pr.reposts_count,
            'replies_count', pr.replies_count,
            'bookmarks_count', pr.bookmarks_count,
            'views_count', pr.views_count,
            'published_at', pr.published_at,
            'created_at', pr.created_at,
            'created_via', pr.created_via,
            'ai_generated', pr.ai_generated,
            'display_name', pr.display_name,
            'avatar_url', pr.avatar_url,
            'username', pr.username,
            'tier', pr.tier,
            'is_verified', pr.is_verified,
            'has_liked', pr.has_liked,
            'has_reposted', pr.has_reposted,
            'has_bookmarked', pr.has_bookmarked,
            'my_feedback', pr.my_feedback,
            'recommendationScore', pr.rec_score,
            'explanation', CASE
              WHEN pr.interest_signal >= 0.4 THEN ' Affiné d''après vos retours « Cela m''intéresse».'
              WHEN pr.interest_signal <= -0.4 THEN ' Moins mis en avant: retour « Cela ne m''intéresse pas».'
              WHEN pr.dwell_ms >= 8000 THEN ' Vous passez du temps sur ce type de contenu.'
              WHEN pr.is_followed THEN 'Publication d''un créateur que vous suivez.'
              WHEN pr.velocity_score > 0.6 THEN ' Publication en forte progression.'
              WHEN pr.is_verified AND pr.engagement_score > 0.5 THEN ' Publication populaire d''un compte vérifié.'
              WHEN pr.freshness_score > 0.8 THEN ' Publication récente.'
              ELSE 'Recommandé selon vos centres d''intérêt et l''engagement.'
            END,
            'scoreBreakdown', jsonb_build_object(
              'boostFactor', ROUND(pr.boost_factor::numeric, 2),
              'dwellScore', ROUND(pr.dwell_score * 100),
              'engagementScore', ROUND(pr.engagement_score * 100),
              'freshnessScore', ROUND(pr.freshness_score * 100),
              'graphProximityScore', ROUND(pr.proximity_score * 100),
              'interestFactor', ROUND(pr.interest_factor::numeric, 2),
              'safetyFactor', ROUND(pr.safety_factor::numeric, 2),
              'semanticScore', 60,
              'timeContextBoost', 0,
              'velocityScore', ROUND(pr.velocity_score * 100)
            ),
            'media_assets', COALESCE(
              (
                SELECT jsonb_agg(
                  jsonb_build_object('url', ma.url, 'media_type', ma.media_type, 'alt_text', ma.alt_text)
                  ORDER BY COALESCE(ma.position, 0) ASC, ma.created_at ASC
                )
                FROM media_assets ma
                WHERE ma.post_id = pr.id
              ),
              '[]'::jsonb
            ),
            'collaborators', COALESCE(
              (
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'avatar_url', cpr.avatar_url,
                    'display_name', cpr.display_name,
                    'status', pc.status,
                    'username', cu.username
                  )
                )
                FROM post_collaborators pc
                JOIN users cu ON cu.id = pc.user_id
                LEFT JOIN profiles cpr ON cpr.user_id = cu.id
                WHERE pc.post_id = pr.id
              ),
              '[]'::jsonb
            ),
            'poll', (
              SELECT jsonb_build_object(
                'id', pl.id,
                'post_id', pl.post_id,
                'question', pl.question,
                'ends_at', pl.ends_at,
                'total_votes', pl.total_votes,
                'created_at', pl.created_at,
                'expired', (pl.ends_at <= NOW()),
                'my_vote', CASE
                  WHEN p_viewer_id IS NULL THEN NULL
                  ELSE (
                    SELECT pv.option_id::text
                    FROM post_poll_votes pv
                    WHERE pv.poll_id = pl.id AND pv.user_id = p_viewer_id
                    LIMIT 1
                  )
                END,
                'options', COALESCE(
                  (
                    SELECT jsonb_agg(
                      jsonb_build_object(
                        'id', po.id,
                        'poll_id', po.poll_id,
                        'label', po.label,
                        'votes_count', po.votes_count,
                        'position', po.position
                      )
                      ORDER BY po.position ASC
                    )
                    FROM post_poll_options po
                    WHERE po.poll_id = pl.id
                  ),
                  '[]'::jsonb
                )
              )
              FROM post_polls pl
              WHERE pl.post_id = pr.id
              LIMIT 1
            ),
            'quoted_post', (
              SELECT jsonb_build_object(
                'id', qp.id,
                'author_id', qp.author_id,
                'content', qp.content,
                'format', qp.format,
                'likes_count', qp.likes_count,
                'replies_count', qp.replies_count,
                'published_at', qp.published_at,
                'created_via', qp.created_via,
                'ai_generated', qp.ai_generated,
                'username', qu.username,
                'display_name', qpr.display_name,
                'avatar_url', qpr.avatar_url,
                'is_verified', (COALESCE(qu.is_verified, FALSE) OR LOWER(COALESCE(qu.tier, '')) IN ('plus', 'pro', 'max')),
                'media_assets', COALESCE(
                  (
                    SELECT jsonb_agg(jsonb_build_object('url', qma.url, 'media_type', qma.media_type, 'alt_text', qma.alt_text))
                    FROM media_assets qma
                    WHERE qma.post_id = qp.id
                  ),
                  '[]'::jsonb
                )
              )
              FROM posts qp
              JOIN users qu ON qu.id = qp.author_id
              LEFT JOIN profiles qpr ON qpr.user_id = qu.id
              WHERE pr.quoted_post_id IS NOT NULL
                AND qp.id = pr.quoted_post_id
                AND COALESCE(qp.status, 'published') = 'published'
                AND (qp.scheduled_at IS NULL OR qp.scheduled_at <= NOW())
                AND (
                  (p_viewer_id IS NOT NULL AND qp.author_id = p_viewer_id)
                  OR (
                    NOT EXISTS (
                      SELECT 1 FROM blocked_users b
                      WHERE p_viewer_id IS NOT NULL
                        AND (
                          (b.user_id = p_viewer_id AND b.blocked_user_id = qp.author_id)
                          OR (b.user_id = qp.author_id AND b.blocked_user_id = p_viewer_id)
                        )
                    )
                    AND (
                      qp.visibility = 'public'
                      OR (p_viewer_id IS NOT NULL AND qp.visibility = 'followers' AND EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = p_viewer_id AND f.following_id = qp.author_id))
                      OR (p_viewer_id IS NOT NULL AND qp.visibility = 'circle' AND EXISTS (SELECT 1 FROM circle_members cm WHERE cm.user_id = qp.author_id AND cm.member_user_id = p_viewer_id))
                    )
                  )
                )
              LIMIT 1
            ),
            'book_refs', COALESCE(
              (
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'can_view', (
                      COALESCE(vb.is_public, FALSE)
                      OR (p_viewer_id IS NOT NULL AND (vb.user_id = p_viewer_id OR EXISTS (SELECT 1 FROM vibe_book_members vbm WHERE vbm.book_id = vb.id AND vbm.user_id = p_viewer_id)))
                    ),
                    'icon', vb.icon,
                    'id', vb.id::text,
                    'items_count', (SELECT COUNT(*)::int FROM vibe_book_items vbi WHERE vbi.book_id = vb.id),
                    'members_count', (SELECT COUNT(*)::int FROM vibe_book_members vbm2 WHERE vbm2.book_id = vb.id),
                    'owner_display_name', vpr.display_name,
                    'owner_username', vu.username,
                    'title', vb.title
                  )
                )
                FROM post_book_refs pbr
                JOIN vibe_books vb ON vb.id = pbr.book_id
                JOIN users vu ON vu.id = vb.user_id
                LEFT JOIN profiles vpr ON vpr.user_id = vu.id
                WHERE pbr.post_id = pr.id
              ),
              '[]'::jsonb
            )
          )
          ORDER BY pr.global_rank ASC
        )
        FROM page_rows pr
      ),
      '[]'::jsonb
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION vibe_realtime_poll(
  p_user_id bigint,
  p_last_event_id bigint DEFAULT 0,
  p_notif_since timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_since timestamptz := COALESCE(p_notif_since, NOW() - INTERVAL '30 seconds');
  v_result jsonb;
BEGIN
  SELECT jsonb_build_object(
    'events', COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object('id', e.id, 'type', e.type, 'payload', COALESCE(e.payload, '{}'::jsonb))
          ORDER BY e.id ASC
        )
        FROM (
          SELECT id, type, payload
          FROM realtime_events
          WHERE user_id = p_user_id AND id > COALESCE(p_last_event_id, 0)
          ORDER BY id ASC
          LIMIT 50
        ) e
      ),
      '[]'::jsonb
    ),
    'notifications', COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', n.id,
            'type', n.type,
            'post_id', n.post_id,
            'comment_id', n.comment_id,
            'message', n.message,
            'is_read', n.is_read,
            'created_at', n.created_at,
            'actor_username', n.actor_username,
            'actor_display_name', n.actor_display_name,
            'actor_avatar_url', n.actor_avatar_url
          )
          ORDER BY n.created_at ASC
        )
        FROM (
          SELECT
            no.id,
            no.type,
            no.post_id,
            no.comment_id,
            no.message,
            no.is_read,
            no.created_at,
            a.username AS actor_username,
            p.display_name AS actor_display_name,
            p.avatar_url AS actor_avatar_url
          FROM notifications no
          LEFT JOIN users a ON a.id = no.actor_id
          LEFT JOIN profiles p ON p.user_id = no.actor_id
          WHERE no.recipient_id = p_user_id AND no.created_at > v_since
          ORDER BY no.created_at ASC
          LIMIT 20
        ) n
      ),
      '[]'::jsonb
    ),
    'unread_counts', jsonb_build_object(
      'unread_notifications', (
        SELECT COUNT(*)::int FROM notifications WHERE recipient_id = p_user_id AND is_read = FALSE
      ),
      'unread_messages', (
        (
          SELECT COUNT(*)::int FROM direct_messages m
          WHERE m.recipient_id = p_user_id AND m.is_read = FALSE
            AND NOT EXISTS (
              SELECT 1 FROM dm_conv_meta meta
              WHERE meta.user_id = p_user_id
                AND meta.partner_id = m.sender_id
                AND meta.deleted_before IS NOT NULL
                AND m.created_at <= meta.deleted_before
            )
        ) + (
          SELECT COUNT(*)::int FROM direct_messages m
          JOIN dm_group_members gm ON gm.conversation_id = m.conversation_id AND gm.user_id = p_user_id
          WHERE m.sender_id <> p_user_id
            AND NOT COALESCE((m.read_by ? p_user_id::text), FALSE)
        )
      )
    ),
    'server_time', NOW()
  ) INTO v_result;

  RETURN v_result;
END;
$$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION replicate_vibe_notifications_set(
  p_email text DEFAULT NULL,
  p_limit integer DEFAULT 5000
)
RETURNS TABLE (
  inserted_count integer,
  marked_read_count integer,
  inserted_rows jsonb
)
LANGUAGE plpgsql
AS $$
DECLARE
  v_email text := NULLIF(LOWER(BTRIM(COALESCE(p_email, ''))), '');
  v_inserted_count integer := 0;
  v_marked_count integer := 0;
  v_inserted_rows jsonb := '[]'::jsonb;
BEGIN
  IF to_regclass('notifications') IS NULL OR to_regclass('"Notification"') IS NULL THEN
    RETURN QUERY SELECT 0, 0, '[]'::jsonb;
    RETURN;
  END IF;

  WITH mapped AS (
    SELECT
      dest.id::text AS host_user_id,
      CASE n.type
        WHEN 'ai_digest' THEN 'vibe_ai_digest'
        WHEN 'book_join' THEN 'vibe_system'
        WHEN 'dm' THEN 'vibe_dm'
        WHEN 'follow' THEN 'vibe_follow'
        WHEN 'follow_accept' THEN 'vibe_follow'
        WHEN 'follow_request' THEN 'vibe_follow'
        WHEN 'like' THEN 'vibe_like'
        WHEN 'mai_system' THEN 'vibe_system'
        WHEN 'mention' THEN 'vibe_mention'
        WHEN 'post' THEN 'vibe_system'
        WHEN 'quote' THEN 'vibe_quote'
        WHEN 'reaction' THEN 'vibe_like'
        WHEN 'reply' THEN 'vibe_reply'
        WHEN 'repost' THEN 'vibe_repost'
        ELSE NULL
      END AS host_type,
      CASE
        WHEN NULLIF(BTRIM(COALESCE(n.message, '')), '') IS NOT NULL THEN
          CASE
            WHEN char_length(BTRIM(n.message)) > 120 THEN left(BTRIM(n.message), 117) || '…'
            ELSE BTRIM(n.message)
          END
        WHEN n.type IN ('like', 'reaction') THEN 'Quelqu''un a aimé votre publication'
        WHEN n.type = 'repost' THEN 'Quelqu''un a repartagé votre publication'
        WHEN n.type = 'reply' THEN 'Nouvelle réponse à votre publication'
        WHEN n.type = 'mention' THEN 'Vous avez été mentionné'
        WHEN n.type = 'quote' THEN 'Votre publication a été citée'
        WHEN n.type IN ('follow', 'follow_request', 'follow_accept') THEN 'Un nouveau compte vous suit'
        WHEN n.type = 'dm' THEN 'Nouveau message privé'
        ELSE 'Activité sur Vibe'
      END AS title,
      n.message AS body,
      CASE
        WHEN n.post_id IS NOT NULL THEN '/vibe/post/' || n.post_id::text
        WHEN actor.username IS NOT NULL THEN '/vibe/u/' || actor.username
        WHEN n.type = 'dm' THEN '/vibe/messages'
        ELSE '/vibe/notifications'
      END AS link,
      n.id::text AS source_id,
      jsonb_build_object(
        'actor_avatar_url', COALESCE(actor.avatar_url, pr.avatar_url),
        'actor_username', actor.username,
        'post_id', n.post_id,
        'type', COALESCE(n.type, '')
      ) AS source_meta,
      COALESCE(n.created_at, NOW()) AS created_at
    FROM notifications n
    JOIN users dest ON dest.id = n.recipient_id
    LEFT JOIN users actor ON actor.id = n.actor_id
    LEFT JOIN profiles pr ON pr.user_id = actor.id
    WHERE NOT n.is_read
      AND (v_email IS NULL OR LOWER(dest.email) = v_email)
    ORDER BY n.created_at DESC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 5000), 10000))
  ),
  ins AS (
    INSERT INTO "Notification" ("userId", "type", "title", "body", "link", "origin", "sourceId", "sourceMeta", "createdAt")
    SELECT
      m.host_user_id,
      m.host_type,
      m.title,
      m.body,
      m.link,
      'vibe',
      m.source_id,
      m.source_meta,
      m.created_at
    FROM mapped m
    WHERE m.host_type IS NOT NULL
    ON CONFLICT ("origin", "sourceId") WHERE "sourceId" IS NOT NULL DO NOTHING
    RETURNING "id", "userId", "title", "body", "link"
  )
  SELECT
    COUNT(*)::integer,
    COALESCE(
      jsonb_agg(
        jsonb_build_object('id', id, 'userId', "userId", 'title', title, 'body', body, 'link', link)
      ),
      '[]'::jsonb
    )
  INTO v_inserted_count, v_inserted_rows
  FROM ins;

  WITH updated AS (
    UPDATE "Notification" h
    SET "isRead" = TRUE
    FROM notifications v
    JOIN users dest ON dest.id = v.recipient_id
    WHERE h."origin" = 'vibe'
      AND h."isRead" = FALSE
      AND h."sourceId" = v.id::text
      AND h."userId" = dest.id::text
      AND v.is_read = TRUE
      AND (v_email IS NULL OR LOWER(dest.email) = v_email)
    RETURNING h."id"
  )
  SELECT COUNT(*)::integer INTO v_marked_count FROM updated;

  RETURN QUERY SELECT v_inserted_count, v_marked_count, v_inserted_rows;
END;
$$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION get_user_usage_stats_json(
  p_user_ids text[],
  p_from timestamptz,
  p_to timestamptz,
  p_heatmap_from timestamptz,
  p_model text DEFAULT NULL,
  p_mode text DEFAULT NULL,
  p_project_id uuid DEFAULT NULL,
  p_consumption_gran text DEFAULT 'week',
  p_conversations_gran text DEFAULT 'month'
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_c_gran text := CASE WHEN p_consumption_gran = 'month' THEN 'month' ELSE 'week' END;
  v_conv_gran text := CASE WHEN p_conversations_gran = 'week' THEN 'week' ELSE 'month' END;
  v_result jsonb;
BEGIN
  SELECT jsonb_build_object(
    'unattributedTokens', CASE
      WHEN p_mode IS NULL AND p_project_id IS NULL THEN 0
      ELSE COALESCE((
        SELECT SUM(ue."totalTokens")::bigint
        FROM "UsageEvent" ue
        WHERE ue."userId" = ANY(p_user_ids)
          AND ue."isGhostMode" = FALSE
          AND ue."createdAt" >= p_from
          AND ue."createdAt" <= p_to
          AND ue."chatId" IS NOT NULL
          AND ue."chatMode" IS NULL
      ), 0)
    END,
    'models', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('model', m.model, 'tokens', m.tokens) ORDER BY m.tokens DESC)
      FROM (
        SELECT
          COALESCE(ue."model", 'inconnu') AS model,
          COALESCE(SUM(ue."totalTokens"), 0)::bigint AS tokens
        FROM "UsageEvent" ue
        WHERE ue."userId" = ANY(p_user_ids)
          AND ue."isGhostMode" = FALSE
          AND ue."createdAt" >= p_from
          AND ue."createdAt" <= p_to
          AND (p_model IS NULL OR ue."model" = p_model)
          AND (p_mode IS NULL OR ue."chatMode" = p_mode)
          AND (p_project_id IS NULL OR ue."chatProjectId" = p_project_id)
        GROUP BY COALESCE(ue."model", 'inconnu')
      ) m
    ), '[]'::jsonb),
    'textSeries', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('bucket', s.bucket, 'tokens', s.tokens) ORDER BY s.bucket ASC)
      FROM (
        SELECT
          to_char(date_trunc(v_c_gran, ue."createdAt"), 'YYYY-MM-DD') AS bucket,
          COALESCE(SUM(ue."totalTokens"), 0)::bigint AS tokens
        FROM "UsageEvent" ue
        WHERE ue."userId" = ANY(p_user_ids)
          AND ue."isGhostMode" = FALSE
          AND ue."createdAt" >= p_from
          AND ue."createdAt" <= p_to
          AND (p_model IS NULL OR ue."model" = p_model)
          AND (p_mode IS NULL OR ue."chatMode" = p_mode)
          AND (p_project_id IS NULL OR ue."chatProjectId" = p_project_id)
        GROUP BY date_trunc(v_c_gran, ue."createdAt")
      ) s
    ), '[]'::jsonb),
    'audioSeries', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('bucket', s.bucket, 'tokens', s.tokens))
      FROM (
        SELECT
          to_char(date_trunc(v_c_gran, sp.created_at), 'YYYY-MM-DD') AS bucket,
          COALESCE(SUM(sp.tokens_count), 0)::bigint AS tokens
        FROM mprojects_speech_generations sp
        WHERE sp.user_id = ANY(p_user_ids)
          AND sp.created_at >= p_from
          AND sp.created_at <= p_to
        GROUP BY date_trunc(v_c_gran, sp.created_at)
      ) s
    ), '[]'::jsonb),
    'imageSeries', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('bucket', s.bucket, 'count', s.cnt))
      FROM (
        SELECT
          to_char(date_trunc(v_c_gran, im.created_at), 'YYYY-MM-DD') AS bucket,
          COUNT(*)::bigint AS cnt
        FROM mprojects_image_generations im
        WHERE im.user_id = ANY(p_user_ids)
          AND im.created_at >= p_from
          AND im.created_at <= p_to
        GROUP BY date_trunc(v_c_gran, im.created_at)
      ) s
    ), '[]'::jsonb),
    'chatSeries', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('bucket', s.bucket, 'chat', s.chat_cnt, 'agent', s.agent_cnt) ORDER BY s.bucket ASC)
      FROM (
        SELECT
          to_char(date_trunc(v_conv_gran, c."createdAt"), 'YYYY-MM-DD') AS bucket,
          COUNT(*) FILTER (WHERE c."mode" = 'chat')::bigint AS chat_cnt,
          COUNT(*) FILTER (WHERE c."mode" = 'agent')::bigint AS agent_cnt
        FROM "Chat" c
        WHERE c."userId" = ANY(p_user_ids)
          AND c."createdAt" >= p_from
          AND c."createdAt" <= p_to
          AND (p_mode IS NULL OR c."mode" = p_mode)
          AND (p_project_id IS NULL OR c."projectId" = p_project_id)
        GROUP BY date_trunc(v_conv_gran, c."createdAt")
      ) s
    ), '[]'::jsonb),
    'filterModels', COALESCE((
      SELECT jsonb_agg(m.model ORDER BY m.model ASC)
      FROM (
        SELECT DISTINCT ue."model" AS model
        FROM "UsageEvent" ue
        WHERE ue."userId" = ANY(p_user_ids)
          AND ue."isGhostMode" = FALSE
          AND ue."createdAt" >= p_from
          AND ue."createdAt" <= p_to
          AND ue."model" IS NOT NULL
      ) m
    ), '[]'::jsonb),
    'filterProjects', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) ORDER BY p.name ASC)
      FROM "Project" p
      WHERE p."userId" = ANY(p_user_ids) AND p."isArchived" = FALSE
    ), '[]'::jsonb),
    'overview', jsonb_build_object(
      'totalConversations', COALESCE((
        SELECT COUNT(*)::bigint FROM "Chat" c
        WHERE c."userId" = ANY(p_user_ids)
          AND c."createdAt" >= p_from
          AND c."createdAt" <= p_to
          AND (p_mode IS NULL OR c."mode" = p_mode)
          AND (p_project_id IS NULL OR c."projectId" = p_project_id)
      ), 0),
      'totalImages', COALESCE((
        SELECT COUNT(*)::bigint FROM mprojects_image_generations im
        WHERE im.user_id = ANY(p_user_ids) AND im.created_at >= p_from AND im.created_at <= p_to
      ), 0),
      'totalAudioTokens', COALESCE((
        SELECT COALESCE(SUM(sp.tokens_count), 0)::bigint FROM mprojects_speech_generations sp
        WHERE sp.user_id = ANY(p_user_ids) AND sp.created_at >= p_from AND sp.created_at <= p_to
      ), 0)
    ),
    'daily', jsonb_build_object(
      'text', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('day', d.day, 'tokens', d.tokens))
        FROM (
          SELECT to_char(date_trunc('day', ue."createdAt"), 'YYYY-MM-DD') AS day, COALESCE(SUM(ue."totalTokens"), 0)::bigint AS tokens
          FROM "UsageEvent" ue
          WHERE ue."userId" = ANY(p_user_ids) AND ue."isGhostMode" = FALSE AND ue."createdAt" >= p_heatmap_from AND ue."createdAt" <= p_to
          GROUP BY date_trunc('day', ue."createdAt")
        ) d
      ), '[]'::jsonb),
      'audio', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('day', d.day, 'tokens', d.tokens))
        FROM (
          SELECT to_char(date_trunc('day', sp.created_at), 'YYYY-MM-DD') AS day, COALESCE(SUM(sp.tokens_count), 0)::bigint AS tokens
          FROM mprojects_speech_generations sp
          WHERE sp.user_id = ANY(p_user_ids) AND sp.created_at >= p_heatmap_from AND sp.created_at <= p_to
          GROUP BY date_trunc('day', sp.created_at)
        ) d
      ), '[]'::jsonb),
      'images', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('day', d.day, 'count', d.cnt))
        FROM (
          SELECT to_char(date_trunc('day', im.created_at), 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS cnt
          FROM mprojects_image_generations im
          WHERE im.user_id = ANY(p_user_ids) AND im.created_at >= p_heatmap_from AND im.created_at <= p_to
          GROUP BY date_trunc('day', im.created_at)
        ) d
      ), '[]'::jsonb),
      'chats', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('day', d.day, 'total', d.cnt))
        FROM (
          SELECT to_char(date_trunc('day', c."createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS cnt
          FROM "Chat" c
          WHERE c."userId" = ANY(p_user_ids) AND c."createdAt" >= p_heatmap_from AND c."createdAt" <= p_to
          GROUP BY date_trunc('day', c."createdAt")
        ) d
      ), '[]'::jsonb),
      'deletedChats', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('day', d.day, 'total', d.cnt))
        FROM (
          SELECT to_char(date_trunc('day', ue."createdAt"), 'YYYY-MM-DD') AS day, COUNT(DISTINCT ue."chatId")::bigint AS cnt
          FROM "UsageEvent" ue
          LEFT JOIN "Chat" c ON ue."chatId" = c."id"
          WHERE ue."userId" = ANY(p_user_ids)
            AND ue."isGhostMode" = FALSE
            AND ue."createdAt" >= p_heatmap_from
            AND ue."createdAt" <= p_to
            AND ue."chatId" IS NOT NULL
            AND c."id" IS NULL
          GROUP BY date_trunc('day', ue."createdAt")
        ) d
      ), '[]'::jsonb),
      'runs', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('day', d.day, 'total', d.cnt))
        FROM (
          SELECT to_char(date_trunc('day', ar."createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::bigint AS cnt
          FROM "AgentRun" ar
          WHERE ar."userId" = ANY(p_user_ids) AND ar."createdAt" >= p_heatmap_from AND ar."createdAt" <= p_to
          GROUP BY date_trunc('day', ar."createdAt")
        ) d
      ), '[]'::jsonb)
    ),
    'activity', jsonb_build_object(
      'peakWeek', (
        SELECT jsonb_build_object('weekStart', to_char(date_trunc('week', ue."createdAt"), 'YYYY-MM-DD'), 'tokens', COALESCE(SUM(ue."totalTokens"), 0)::bigint)
        FROM "UsageEvent" ue
        WHERE ue."userId" = ANY(p_user_ids) AND ue."isGhostMode" = FALSE AND ue."createdAt" >= p_from AND ue."createdAt" <= p_to
        GROUP BY date_trunc('week', ue."createdAt")
        ORDER BY SUM(ue."totalTokens") DESC
        LIMIT 1
      ),
      'longestAgentTaskMs', COALESCE((
        SELECT GREATEST(0, ROUND(MAX(EXTRACT(EPOCH FROM (ar."completedAt" - ar."startedAt")) * 1000)))::bigint
        FROM "AgentRun" ar
        WHERE ar."userId" = ANY(p_user_ids)
          AND ar."createdAt" >= p_from
          AND ar."createdAt" <= p_to
          AND ar."completedAt" IS NOT NULL
          AND ar."startedAt" IS NOT NULL
      ), 0),
      'reasoning', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('level', r.level, 'total', r.cnt) ORDER BY r.cnt DESC)
        FROM (
          SELECT ar."reasoningLevel" AS level, COUNT(*)::bigint AS cnt
          FROM "AgentRun" ar
          WHERE ar."userId" = ANY(p_user_ids) AND ar."createdAt" >= p_from AND ar."createdAt" <= p_to
          GROUP BY ar."reasoningLevel"
        ) r
      ), '[]'::jsonb),
      'totals', jsonb_build_object(
        'liveChats', COALESCE((SELECT COUNT(*)::bigint FROM "Chat" c WHERE c."userId" = ANY(p_user_ids)), 0),
        'deletedChats', COALESCE((
          SELECT COUNT(DISTINCT ue."chatId")::bigint
          FROM "UsageEvent" ue
          LEFT JOIN "Chat" c ON ue."chatId" = c."id"
          WHERE ue."userId" = ANY(p_user_ids) AND ue."isGhostMode" = FALSE AND ue."chatId" IS NOT NULL AND c."id" IS NULL
        ), 0),
        'totalMessages', COALESCE((
          SELECT COUNT(*)::bigint
          FROM "Message_v2" m
          JOIN "Chat" c ON m."chatId" = c."id"
          WHERE c."userId" = ANY(p_user_ids)
        ), 0),
        'distinctSkillsUsed', COALESCE((
          SELECT COUNT(DISTINCT su."skillId")::bigint FROM "SkillUsage" su WHERE su."userId" = ANY(p_user_ids)
        ), 0),
        'totalSkillInvocations', COALESCE((
          SELECT COALESCE(SUM(su."invocationCount"), 0)::bigint FROM "SkillUsage" su WHERE su."userId" = ANY(p_user_ids)
        ), 0)
      ),
      'modeSplit', jsonb_build_object(
        'liveTotal', COALESCE((
          SELECT COUNT(*)::bigint FROM "Chat" c WHERE c."userId" = ANY(p_user_ids) AND c."createdAt" >= p_from AND c."createdAt" <= p_to
        ), 0),
        'liveAgent', COALESCE((
          SELECT COUNT(*) FILTER (WHERE c."mode" = 'agent')::bigint FROM "Chat" c WHERE c."userId" = ANY(p_user_ids) AND c."createdAt" >= p_from AND c."createdAt" <= p_to
        ), 0),
        'deletedTotal', COALESCE((
          SELECT COUNT(DISTINCT ue."chatId")::bigint
          FROM "UsageEvent" ue
          LEFT JOIN "Chat" c ON ue."chatId" = c."id"
          WHERE ue."userId" = ANY(p_user_ids) AND ue."isGhostMode" = FALSE AND ue."createdAt" >= p_from AND ue."createdAt" <= p_to AND ue."chatId" IS NOT NULL AND c."id" IS NULL
        ), 0),
        'deletedAgent', COALESCE((
          SELECT COUNT(DISTINCT ue."chatId") FILTER (WHERE ue."chatMode" = 'agent')::bigint
          FROM "UsageEvent" ue
          LEFT JOIN "Chat" c ON ue."chatId" = c."id"
          WHERE ue."userId" = ANY(p_user_ids) AND ue."isGhostMode" = FALSE AND ue."createdAt" >= p_from AND ue."createdAt" <= p_to AND ue."chatId" IS NOT NULL AND c."id" IS NULL
        ), 0)
      ),
      'tools', jsonb_build_object(
        'agent', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('category', t.category, 'toolId', t."toolId", 'count', t.cnt))
          FROM (
            SELECT te."category", te."toolId", COUNT(*)::bigint AS cnt
            FROM "ToolExecution" te
            JOIN "AgentRun" ar ON te."runId" = ar."id"
            WHERE ar."userId" = ANY(p_user_ids)
              AND te."category" IN ('mcp', 'plugins')
              AND te."createdAt" >= p_from
              AND te."createdAt" <= p_to
            GROUP BY te."category", te."toolId"
          ) t
        ), '[]'::jsonb),
        'chatPlugins', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('toolId', t."toolId", 'count', t.cnt))
          FROM (
            SELECT te."toolId", COUNT(*)::bigint AS cnt
            FROM "ToolExecution" te
            WHERE te."userId" = ANY(p_user_ids)
              AND te."runId" IS NULL
              AND te."category" = 'plugins'
              AND te."createdAt" >= p_from
              AND te."createdAt" <= p_to
            GROUP BY te."toolId"
          ) t
        ), '[]'::jsonb),
        'chatMcp', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('serverId', t."serverId", 'serverName', t."serverName", 'count', t.cnt))
          FROM (
            SELECT ml."serverId", ml."serverName", COUNT(*)::bigint AS cnt
            FROM "McpLog" ml
            WHERE ml."userId" = ANY(p_user_ids)
              AND ml."createdAt" >= p_from
              AND ml."createdAt" <= p_to
            GROUP BY ml."serverId", ml."serverName"
          ) t
        ), '[]'::jsonb)
      )
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;
