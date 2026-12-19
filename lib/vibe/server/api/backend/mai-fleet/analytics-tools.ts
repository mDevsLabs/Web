// @ts-nocheck
import { isAllowedVibeMediaUrlServer } from "@/lib/vibe/server/media-url";
import {
  getDb,
  getTierDailyImageLimit,
  getTierMaiTokenLimit,
  getWeekData,
} from "../config";
import { assertDmRecipientAllowed } from "../vibe-dms-core";
import {
  canInteractWithPost,
  canViewPost,
  visibilityFilter,
} from "../vibe-posts-core";
import { executeWebSearch } from "../web";
import { UNHANDLED_TOOL } from "./social-tools";

function parsePeriodDays(period: unknown): number {
  return period === "7d"
    ? 7
    : period === "90d"
      ? 90
      : period === "12m"
        ? 365
        : 30;
}

const WEEKDAY_NAMES = [
  "dimanche",
  "lundi",
  "mardi",
  "mercredi",
  "jeudi",
  "vendredi",
  "samedi",
];


export async function executeAnalyticsTool(params: {
  args: Record<string, any>;
  sql: any;
  toolName: string;
  uid: number;
}): Promise<any> {
  const { args, sql, toolName, uid } = params;
  let resultData: any = null;
  switch (toolName) {
        case "get_post_stats": {
          const { post_id } = args;
          if (
            !post_id ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
              String(post_id)
            )
          ) {
            throw new Error("post_id UUID valide est requis.");
          }
          if (!(await canViewPost(uid, String(post_id)))) {
            throw new Error("Publication introuvable.");
          }
          const rows = await sql`
            SELECT p.id, p.content, p.likes_count, p.reposts_count, p.replies_count,
                   COALESCE(p.views_count,0) as views_count, COALESCE(p.bookmarks_count,0) as bookmarks_count,
                   p.published_at, u.username, pr.display_name
            FROM posts p
            JOIN users u ON u.id = p.author_id
            LEFT JOIN profiles pr ON pr.user_id = u.id
            WHERE p.id = ${String(post_id)}::uuid LIMIT 1
          `;
          if (rows.length === 0) throw new Error("Publication introuvable.");
          const p = rows[0];
          const likes = Number(p.likes_count || 0),
            reposts = Number(p.reposts_count || 0);
          const replies = Number(p.replies_count || 0),
            views = Number(p.views_count || 0);
          const engagement = likes + reposts * 2.5 + replies * 2 + views * 0.1;
          const rate =
            views > 0
              ? Math.round(((likes + reposts + replies) / views) * 1000) / 10
              : 0;
          resultData = {
            author: p.username,
            bookmarks: Number(p.bookmarks_count || 0),
            content: String(p.content || "").slice(0, 300),
            engagement: Math.round(engagement * 10) / 10,
            engagement_rate_percent: rate,
            likes,
            message: "Analyse du post récupérée.",
            post_id,
            published_at: p.published_at,
            replies,
            reposts,
            views,
          };
          break;
        }

        case "analyze_audience": {
          const days = parsePeriodDays(args.period);
          const sinceIso = new Date(
            Date.now() - days * 86_400_000
          ).toISOString();
          const [sourcesRows, uniqueRows, hoursRows, followerRows] =
            await Promise.all([
              sql`
              SELECT COALESCE(pv.source, 'feed') AS source, COUNT(*) AS views
              FROM post_views pv JOIN posts p ON p.id = pv.post_id
              WHERE p.author_id = ${uid} AND pv.created_at >= ${sinceIso}::timestamptz
              GROUP BY 1 ORDER BY views DESC LIMIT 8
            `,
              sql`
              SELECT COUNT(DISTINCT pv.user_id) AS unique_viewers
              FROM post_views pv JOIN posts p ON p.id = pv.post_id
              WHERE p.author_id = ${uid} AND pv.created_at >= ${sinceIso}::timestamptz AND pv.user_id IS NOT NULL
            `,
              sql`
              SELECT EXTRACT(HOUR FROM pv.created_at) AS hour, COUNT(*) AS views
              FROM post_views pv JOIN posts p ON p.id = pv.post_id
              WHERE p.author_id = ${uid} AND pv.created_at >= ${sinceIso}::timestamptz
              GROUP BY 1 ORDER BY views DESC LIMIT 5
            `,
              sql`
              SELECT u.username, pr.display_name, COUNT(*) AS views
              FROM post_views pv
              JOIN posts p ON p.id = pv.post_id
              JOIN follows f ON f.follower_id = pv.user_id AND f.following_id = ${uid}
              JOIN users u ON u.id = pv.user_id
              LEFT JOIN profiles pr ON pr.user_id = u.id
              WHERE p.author_id = ${uid} AND pv.created_at >= ${sinceIso}::timestamptz
              GROUP BY u.username, pr.display_name ORDER BY views DESC LIMIT 5
            `,
            ]);
          const totalViews = (sourcesRows as any[]).reduce(
            (s, r) => s + Number(r.views || 0),
            0
          );
          resultData = {
            message: `Audience analysée sur ${days} jours.`,
            peak_hours: (hoursRows as any[]).map((r) => ({
              hour: Number(r.hour),
              views: Number(r.views || 0),
            })),
            period_days: days,
            sources: (sourcesRows as any[]).map((r) => ({
              percent:
                totalViews > 0
                  ? Math.round((Number(r.views || 0) / totalViews) * 100)
                  : 0,
              source: String(r.source),
              views: Number(r.views || 0),
            })),
            top_engaged_followers: (followerRows as any[]).map((r) => ({
              display_name: r.display_name,
              username: r.username,
              views: Number(r.views || 0),
            })),
            total_views: totalViews,
            unique_viewers: Number(uniqueRows[0]?.unique_viewers || 0),
          };
          break;
        }

        case "best_time_to_post": {
          const days = parsePeriodDays(args.period);
          const sinceIso = new Date(
            Date.now() - days * 86_400_000
          ).toISOString();
          const [slotRows, hourRows, totalRows] = await Promise.all([
            sql`
              SELECT EXTRACT(DOW FROM p.published_at) AS dow, EXTRACT(HOUR FROM p.published_at) AS hour,
                     COUNT(*) AS posts_count, AVG(COALESCE(p.views_count,0)) AS avg_views,
                     AVG(COALESCE(p.likes_count,0) + COALESCE(p.reposts_count,0) * 2 + COALESCE(p.replies_count,0) * 2) AS avg_engagement
              FROM posts p WHERE p.author_id = ${uid} AND p.published_at >= ${sinceIso}::timestamptz
              GROUP BY 1, 2
            `,
            sql`
              SELECT EXTRACT(HOUR FROM pv.created_at) AS hour, COUNT(*) AS views
              FROM post_views pv JOIN posts p ON p.id = pv.post_id
              WHERE p.author_id = ${uid} AND pv.created_at >= ${sinceIso}::timestamptz
              GROUP BY 1 ORDER BY views DESC LIMIT 6
            `,
            sql`SELECT COUNT(*) AS n FROM posts WHERE author_id = ${uid} AND published_at >= ${sinceIso}::timestamptz`,
          ]);
          const analyzedPosts = Number(totalRows[0]?.n || 0);
          const bestSlots = (slotRows as any[])
            .map((r) => ({
              avg_engagement:
                Math.round(Number(r.avg_engagement || 0) * 10) / 10,
              avg_views: Math.round(Number(r.avg_views || 0)),
              hour: Number(r.hour),
              posts_count: Number(r.posts_count || 0),
              weekday: WEEKDAY_NAMES[Number(r.dow)] || String(r.dow),
            }))
            .sort((a, b) => b.avg_engagement - a.avg_engagement)
            .slice(0, 3);
          resultData = {
            analyzed_posts: analyzedPosts,
            audience_peak_hours: (hourRows as any[]).map((r) => ({
              hour: Number(r.hour),
              views: Number(r.views || 0),
            })),
            best_slots: bestSlots,
            confidence:
              analyzedPosts >= 10
                ? "high"
                : analyzedPosts >= 4
                  ? "medium"
                  : "low",
            message:
              bestSlots.length > 0
                ? `Meilleur créneau: ${bestSlots[0].weekday} à ${bestSlots[0].hour}h (${
                    bestSlots[0].avg_views
                  } vues moyennes).`
                : "Pas encore assez de données de publication.",
            note:
              analyzedPosts === 0
                ? "Aucune publication sur la période — publiez quelques posts pour obtenir des recommandations."
                : undefined,
            period_days: days,
          };
          break;
        }

        case "compare_periods": {
          const days = parsePeriodDays(args.period);
          const nowMs = Date.now();
          const nowIso = new Date(nowMs).toISOString();
          const curSince = new Date(nowMs - days * 86_400_000).toISOString();
          const prevSince = new Date(
            nowMs - 2 * days * 86_400_000
          ).toISOString();
          const postAgg = (since: string, until: string) =>
            sql`
            SELECT COALESCE(SUM(views_count),0) AS views, COALESCE(SUM(likes_count),0) AS likes,
                   COALESCE(SUM(reposts_count),0) AS reposts, COALESCE(SUM(replies_count),0) AS replies,
                   COUNT(*) AS posts
            FROM posts WHERE author_id = ${uid} AND published_at >= ${since}::timestamptz AND published_at < ${until}::timestamptz
          `;
          const [curRows, prevRows, fCur, fPrev, pvCur, pvPrev] =
            await Promise.all([
              postAgg(curSince, nowIso),
              postAgg(prevSince, curSince),
              sql`SELECT COUNT(*) AS n FROM follows WHERE following_id = ${uid} AND created_at >= ${curSince}::timestamptz`,
              sql`SELECT COUNT(*) AS n FROM follows WHERE following_id = ${uid} AND created_at >= ${prevSince}::timestamptz AND created_at < ${curSince}::timestamptz`,
              sql`SELECT COUNT(*) AS n FROM profile_views WHERE profile_user_id = ${uid} AND created_at >= ${curSince}::timestamptz`,
              sql`SELECT COUNT(*) AS n FROM profile_views WHERE profile_user_id = ${uid} AND created_at >= ${prevSince}::timestamptz AND created_at < ${curSince}::timestamptz`,
            ]);
          const metric = (current: number, previous: number) => ({
            current,
            delta: current - previous,
            percent:
              previous > 0
                ? Math.round(((current - previous) / previous) * 1000) / 10
                : current > 0
                  ? 100
                  : 0,
            previous,
          });
          const c = curRows[0] || {};
          const p = prevRows[0] || {};
          resultData = {
            followers_gained: metric(
              Number(fCur[0]?.n || 0),
              Number(fPrev[0]?.n || 0)
            ),
            likes: metric(Number(c.likes || 0), Number(p.likes || 0)),
            message: `Comparaison des ${days} derniers jours vs les ${days} jours précédents.`,
            period_days: days,
            posts: metric(Number(c.posts || 0), Number(p.posts || 0)),
            profile_views: metric(
              Number(pvCur[0]?.n || 0),
              Number(pvPrev[0]?.n || 0)
            ),
            replies: metric(Number(c.replies || 0), Number(p.replies || 0)),
            reposts: metric(Number(c.reposts || 0), Number(p.reposts || 0)),
            views: metric(Number(c.views || 0), Number(p.views || 0)),
          };
          break;
        }

        case "predict_post_performance": {
          const content = String(args.content || "").trim();
          if (!content) {
            throw new Error("Le contenu du brouillon est obligatoire.");
          }
          const plannedFormat = String(args.format || "").trim() || null;
          const sinceIso = new Date(Date.now() - 90 * 86_400_000).toISOString();
          const [globalRows, formatRows, hourRows] = await Promise.all([
            sql`
              SELECT COUNT(*) AS n, AVG(COALESCE(views_count,0)) AS avg_views,
                     AVG(COALESCE(likes_count,0) + COALESCE(reposts_count,0) * 2 + COALESCE(replies_count,0) * 2) AS avg_engagement,
                     AVG(LENGTH(content)) AS avg_length
              FROM posts WHERE author_id = ${uid} AND published_at >= ${sinceIso}::timestamptz
            `,
            sql`
              SELECT COALESCE(format,'micro_text') AS format,
                     AVG(COALESCE(likes_count,0) + COALESCE(reposts_count,0) * 2 + COALESCE(replies_count,0) * 2) AS avg_engagement
              FROM posts WHERE author_id = ${uid} AND published_at >= ${sinceIso}::timestamptz GROUP BY 1
            `,
            sql`
              SELECT EXTRACT(HOUR FROM published_at) AS hour, AVG(COALESCE(views_count,0)) AS avg_views
              FROM posts WHERE author_id = ${uid} AND published_at >= ${sinceIso}::timestamptz GROUP BY 1
            `,
          ]);
          const hist = globalRows[0] || {};
          const sampleSize = Number(hist.n || 0);
          const avgViews = Number(hist.avg_views || 0);
          const avgEngagement = Number(hist.avg_engagement || 0);
          const avgLength = Number(hist.avg_length || 0);

          const breakdown: Array<{
            factor: string;
            impact: number;
            tip?: string;
          }> = [];
          let score = 50;

          if (sampleSize >= 3 && avgLength > 0) {
            const ratio = content.length / avgLength;
            if (ratio >= 0.5 && ratio <= 1.7) {
              score += 6;
              breakdown.push({
                factor: "Longueur proche de vos habitudes",
                impact: 6,
              });
            } else if (ratio > 1.7) {
              score -= 6;
              breakdown.push({
                factor: "Texte plus long que d'habitude",
                impact: -6,
                tip: "Raccourcis ou structure en paragraphes courts.",
              });
            } else {
              score += 2;
              breakdown.push({
                factor: "Texte plus court que d'habitude",
                impact: 2,
              });
            }
          }

          const hashtagCount = (content.match(/#[\p{L}\p{N}_]{2,30}/gu) || [])
            .length;
          if (hashtagCount >= 1 && hashtagCount <= 3) {
            score += 8;
            breakdown.push({
              factor: `${hashtagCount} hashtag(s) — dosage optimal`,
              impact: 8,
            });
          } else if (hashtagCount === 0) {
            breakdown.push({
              factor: "Aucun hashtag",
              impact: 0,
              tip: "Ajoutez 1 à 3 hashtags pertinents pour élargir la portée.",
            });
          } else {
            score -= 6;
            breakdown.push({
              factor: "Trop de hashtags",
              impact: -6,
              tip: "Limitez-vous à 1-3 hashtags pour éviter l'effet spam.",
            });
          }

          if (
            /\?|commentez|partagez|votre avis|selon vous|dites-moi|votez/i.test(
              content
            )
          ) {
            score += 6;
            breakdown.push({
              factor: "Question / appel à l'action présent",
              impact: 6,
            });
          } else {
            breakdown.push({
              factor: "Pas de question ni d'appel à l'action",
              impact: 0,
              tip: "Une question en fin de post stimule les réponses.",
            });
          }

          if (sampleSize >= 3) {
            const fmt = plannedFormat || "micro_text";
            const fmtRow = (formatRows as any[]).find(
              (r) => String(r.format) === fmt
            );
            if (fmtRow) {
              const fmtEng = Number(fmtRow.avg_engagement || 0);
              if (fmtEng > avgEngagement * 1.15) {
                score += 10;
                breakdown.push({
                  factor: `Format « ${fmt}» au-dessus de votre moyenne`,
                  impact: 10,
                });
              } else if (fmtEng < avgEngagement * 0.85) {
                score -= 8;
                breakdown.push({
                  factor: `Format « ${fmt}» sous votre moyenne`,
                  impact: -8,
                  tip: "Testez un autre format plus performant.",
                });
              }
            }
          }

          let plannedHour: number | null = null;
          if (args.scheduled_time) {
            const d = new Date(String(args.scheduled_time));
            if (Number.isNaN(d.getTime())) {
              const hm = String(args.scheduled_time).match(/^(\d{1,2})/);
              if (hm) plannedHour = Number(hm[1]);
            } else plannedHour = d.getHours();
          }
          if (plannedHour !== null && sampleSize >= 3) {
            const hourRow = (hourRows as any[]).find(
              (r) => Number(r.hour) === plannedHour
            );
            if (hourRow) {
              const hourViews = Number(hourRow.avg_views || 0);
              const hourLabel = `${String(plannedHour).padStart(2, "0")}h`;
              if (hourViews > avgViews * 1.15) {
                score += 8;
                breakdown.push({
                  factor: `Créneau ${hourLabel} au-dessus de votre moyenne`,
                  impact: 8,
                });
              } else if (hourViews < avgViews * 0.85) {
                score -= 6;
                breakdown.push({
                  factor: `Créneau ${hourLabel} sous votre moyenne`,
                  impact: -6,
                  tip: "Utilisez /besttime pour trouver vos meilleurs créneaux.",
                });
              }
            }
          }

          score = Math.max(0, Math.min(100, score));
          resultData = {
            based_on_posts: sampleSize,
            breakdown,
            cold_start: sampleSize < 3,
            estimated_engagement:
              Math.round(avgEngagement * (0.6 + score / 100) * 10) / 10,
            estimated_reach: Math.round(avgViews * (0.6 + score / 100)),
            message:
              sampleSize < 3
                ? "Pas assez d'historique (moins de 3 posts sur 90 jours) — estimation neutre."
                : `Score ${score}/100 basé sur ${sampleSize} posts récents.`,
            score,
          };
          break;
        }

        case "analyze_content_performance": {
          const days = parsePeriodDays(args.period);
          const sinceIso = new Date(
            Date.now() - days * 86_400_000
          ).toISOString();
          const rows = await sql`
            SELECT COALESCE(format,'micro_text') AS format, content,
                   COALESCE(views_count,0) AS views, COALESCE(likes_count,0) AS likes,
                   COALESCE(reposts_count,0) AS reposts, COALESCE(replies_count,0) AS replies
            FROM posts WHERE author_id = ${uid} AND published_at >= ${sinceIso}::timestamptz
            ORDER BY published_at DESC LIMIT 500
          `;
          const byFormat: Record<
            string,
            { posts: number; views: number; engagement: number }
          > = {};
          const byTag: Record<
            string,
            { posts: number; views: number; likes: number }
          > = {};
          for (const r of rows as any[]) {
            const engagement =
              Number(r.likes) + Number(r.reposts) * 2 + Number(r.replies) * 2;
            const f = String(r.format || "micro_text");
            byFormat[f] = byFormat[f] || { engagement: 0, posts: 0, views: 0 };
            byFormat[f].posts += 1;
            byFormat[f].views += Number(r.views);
            byFormat[f].engagement += engagement;
            for (const m of String(r.content || "").matchAll(
              /#([\p{L}\p{N}_]{2,30})/gu
            )) {
              const tag = m[1].toLowerCase();
              byTag[tag] = byTag[tag] || { likes: 0, posts: 0, views: 0 };
              byTag[tag].posts += 1;
              byTag[tag].views += Number(r.views);
              byTag[tag].likes += Number(r.likes);
            }
          }
          const formats = Object.entries(byFormat)
            .map(([format, s]) => ({
              avg_engagement:
                Math.round((s.engagement / Math.max(1, s.posts)) * 10) / 10,
              avg_views: Math.round(s.views / Math.max(1, s.posts)),
              engagement_rate_percent:
                s.views > 0
                  ? Math.round((s.engagement / s.views) * 1000) / 10
                  : 0,
              format,
              posts: s.posts,
            }))
            .sort((a, b) => b.avg_engagement - a.avg_engagement);
          const top_hashtags = Object.entries(byTag)
            .map(([tag, s]) => ({
              avg_likes: Math.round((s.likes / Math.max(1, s.posts)) * 10) / 10,
              avg_views: Math.round(s.views / Math.max(1, s.posts)),
              posts: s.posts,
              tag: `#${tag}`,
            }))
            .sort((a, b) => b.avg_views - a.avg_views)
            .slice(0, 10);
          resultData = {
            formats,
            message:
              formats.length > 0
                ? `Format le plus engageant: ${formats[0].format} (${
                    formats[0].avg_engagement
                  } engagement moyen).`
                : "Aucun post publié sur la période.",
            period_days: days,
            posts_analyzed: (rows as any[]).length,
            top_hashtags,
          };
          break;
        }

        case "analyze_dm_activity": {
          const days = parsePeriodDays(args.period);
          const sinceIso = new Date(
            Date.now() - days * 86_400_000
          ).toISOString();
          const msgs = await sql`
            SELECT dm.id, dm.conversation_id, dm.sender_id, dm.recipient_id, dm.created_at
            FROM direct_messages dm
            WHERE (dm.sender_id = ${uid} OR dm.recipient_id = ${uid})
              AND dm.created_at >= ${sinceIso}::timestamptz
            ORDER BY dm.conversation_id, dm.created_at ASC
            LIMIT 1000
          `;
          const rowsArr = msgs as any[];
          const sent = rowsArr.filter(
            (m) => Number(m.sender_id) === uid
          ).length;
          const received = rowsArr.length - sent;
          const convIds = new Set<string>(
            rowsArr.map((m) => String(m.conversation_id))
          );
          let replyDeltas = 0;
          let replyCount = 0;
          let prev: any = null;
          for (const m of rowsArr) {
            if (
              prev &&
              String(prev.conversation_id) === String(m.conversation_id) &&
              Number(prev.sender_id) !== Number(m.sender_id)
            ) {
              const delta =
                new Date(m.created_at).getTime() -
                new Date(prev.created_at).getTime();
              if (delta > 0 && delta < 24 * 3600 * 1000) {
                replyDeltas += delta;
                replyCount += 1;
              }
            }
            prev = m;
          }
          const perOther: Record<string, number> = {};
          for (const m of rowsArr) {
            const other =
              Number(m.sender_id) === uid
                ? Number(m.recipient_id || 0)
                : Number(m.sender_id);
            if (other && other !== uid) {
              perOther[other] = (perOther[other] || 0) + 1;
            }
          }
          const topIds = Object.entries(perOther)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([id]) => Number(id));
          let topCorrespondents: any[] = [];
          if (topIds.length > 0) {
            const users = await sql`
              SELECT u.id, u.username, pr.display_name FROM users u
              LEFT JOIN profiles pr ON pr.user_id = u.id
              WHERE u.id = ANY(${topIds})
            `;
            const byId = new Map(
              (users as any[]).map((u) => [Number(u.id), u])
            );
            topCorrespondents = topIds.map((id) => ({
              display_name: byId.get(id)?.display_name || null,
              messages: perOther[id],
              username: byId.get(id)?.username || null,
            }));
          }
          const groupsRows =
            await sql`SELECT COUNT(*) AS n FROM dm_group_members WHERE user_id = ${uid}`;
          resultData = {
            active_conversations: convIds.size,
            avg_reply_minutes:
              replyCount > 0
                ? Math.round((replyDeltas / replyCount / 60_000) * 10) / 10
                : null,
            groups: Number(groupsRows[0]?.n || 0),
            message: `${rowsArr.length} messages sur ${days} jours (${sent} envoyés, ${received} reçus).`,
            messages_total: rowsArr.length,
            note:
              rowsArr.length >= 1000
                ? "Analyse limitée aux 1000 derniers messages de la période."
                : undefined,
            period_days: days,
            received,
            replies_measured: replyCount,
            sent,
            top_correspondents: topCorrespondents,
          };
          break;
        }

        case "analyze_book_stats": {
          const days = parsePeriodDays(args.period);
          const sinceIso = new Date(
            Date.now() - days * 86_400_000
          ).toISOString();
          const books = await sql`
            SELECT b.id, b.title, b.icon,
                   (SELECT COUNT(*) FROM vibe_book_items bi WHERE bi.book_id = b.id) AS items_count,
                   (SELECT COUNT(DISTINCT bi.added_by) FROM vibe_book_items bi WHERE bi.book_id = b.id AND bi.added_by IS NOT NULL) AS contributors_count,
                   (SELECT COUNT(*) FROM vibe_book_members bm WHERE bm.book_id = b.id) AS members_count,
                   (SELECT COUNT(*) FROM vibe_book_items bi WHERE bi.book_id = b.id AND bi.added_at >= ${sinceIso}::timestamptz) AS recent_items,
                   (SELECT MAX(bi.added_at) FROM vibe_book_items bi WHERE bi.book_id = b.id) AS last_added_at
            FROM vibe_books b
            WHERE b.user_id = ${uid} OR EXISTS (SELECT 1 FROM vibe_book_members bm WHERE bm.book_id = b.id AND bm.user_id = ${uid})
            ORDER BY b.updated_at DESC NULLS LAST
            LIMIT 20
          `;
          const bookIds = (books as any[]).map((b) => String(b.id));
          let topPosts: any[] = [];
          if (bookIds.length > 0) {
            topPosts = (await sql`
              SELECT bi.book_id, p.id AS post_id, p.content, COALESCE(p.views_count,0) AS views, COALESCE(p.likes_count,0) AS likes
              FROM vibe_book_items bi
              JOIN posts p ON p.id = bi.post_id
              WHERE bi.book_id = ANY(${bookIds}::uuid[])
              ORDER BY COALESCE(p.views_count,0) DESC
              LIMIT 60
            `) as any[];
          }
          const topPerBook = new Map<string, any>();
          for (const r of topPosts) {
            const key = String(r.book_id);
            if (!topPerBook.has(key)) {
              topPerBook.set(key, {
                excerpt: String(r.content || "").slice(0, 120),
                likes: Number(r.likes || 0),
                post_id: r.post_id,
                views: Number(r.views || 0),
              });
            }
          }
          resultData = {
            books: (books as any[]).map((b) => ({
              contributors_count: Number(b.contributors_count || 0),
              icon: b.icon,
              id: b.id,
              items_count: Number(b.items_count || 0),
              last_added_at: b.last_added_at,
              members_count: Number(b.members_count || 0),
              recent_items: Number(b.recent_items || 0),
              title: b.title,
              top_post: topPerBook.get(String(b.id)) || null,
            })),
            books_count: (books as any[]).length,
            message: `${(books as any[]).length} livre(s) analysé(s).`,
          };
          break;
        }

        case "analyze_hashtags": {
          const days = parsePeriodDays(args.period);
          const sinceIso = new Date(
            Date.now() - days * 86_400_000
          ).toISOString();
          const [mine, trending] = await Promise.all([
            sql`
              SELECT content, COALESCE(views_count,0) AS views, COALESCE(likes_count,0) AS likes,
                     COALESCE(reposts_count,0) AS reposts, COALESCE(replies_count,0) AS replies
              FROM posts WHERE author_id = ${uid} AND published_at >= ${sinceIso}::timestamptz
              ORDER BY published_at DESC LIMIT 500
            `,
            sql`SELECT content FROM posts WHERE visibility = 'public' AND COALESCE(status, 'published') = 'published' AND published_at > NOW() - INTERVAL '7 days' ORDER BY published_at DESC LIMIT 200`,
          ]);
          const tagStats: Record<
            string,
            { posts: number; views: number; likes: number; engagement: number }
          > = {};
          for (const r of mine as any[]) {
            const eng =
              Number(r.likes) + Number(r.reposts) * 2 + Number(r.replies) * 2;
            for (const m of String(r.content || "").matchAll(
              /#([\p{L}\p{N}_]{2,30})/gu
            )) {
              const tag = m[1].toLowerCase();
              tagStats[tag] = tagStats[tag] || {
                engagement: 0,
                likes: 0,
                posts: 0,
                views: 0,
              };
              tagStats[tag].posts += 1;
              tagStats[tag].views += Number(r.views);
              tagStats[tag].likes += Number(r.likes);
              tagStats[tag].engagement += eng;
            }
          }
          const hashtags = Object.entries(tagStats)
            .map(([tag, s]) => ({
              avg_likes: Math.round((s.likes / Math.max(1, s.posts)) * 10) / 10,
              avg_views: Math.round(s.views / Math.max(1, s.posts)),
              engagement_rate_percent:
                s.views > 0
                  ? Math.round((s.engagement / s.views) * 1000) / 10
                  : 0,
              posts: s.posts,
              tag: `#${tag}`,
            }))
            .sort((a, b) => b.avg_views - a.avg_views);
          const used = new Set(hashtags.map((h) => h.tag.slice(1)));
          const trendCounts: Record<string, number> = {};
          for (const r of trending as any[]) {
            for (const m of String(r.content || "").matchAll(
              /#([\p{L}\p{N}_]{2,30})/gu
            )) {
              const tag = m[1].toLowerCase();
              trendCounts[tag] = (trendCounts[tag] || 0) + 1;
            }
          }
          const suggestions = Object.entries(trendCounts)
            .filter(([tag]) => !used.has(tag))
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6)
            .map(([tag, count]) => ({
              platform_posts_7d: count,
              tag: `#${tag}`,
            }));
          resultData = {
            best_hashtag: hashtags[0] || null,
            hashtags: hashtags.slice(0, 10),
            message:
              hashtags.length === 0
                ? "Aucun hashtag utilisé sur la période."
                : `Top hashtag: ${hashtags[0].tag} (${hashtags[0].avg_views} vues moyennes).`,
            period_days: days,
            suggestions,
          };
          break;
        }

    default:
      return UNHANDLED_TOOL;
  }
  return resultData;
}
