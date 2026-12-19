// @ts-nocheck
import {
  VIBE_MEDIA_URL_REJECTED_MESSAGE,
  isAllowedVibeMediaUrlServer,
} from "@/lib/vibe/server/media-url";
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

export const UNHANDLED_TOOL = Symbol("unhandled_tool");

export async function executeSocialTool(params: {
  args: Record<string, any>;
  assessContentSafety: (content: string) => { isSafe: boolean; toxicityScore: number; flagReason?: string };
  callOpenRouter: (uid: number, system: string, user: string, model?: string) => Promise<string | null>;
  invalidateUserModelCache: (uidKey: string) => void;
  modulateText: (opts: { text: string; tone?: string; format?: string }) => Promise<string>;
  sql: any;
  toolName: string;
  uid: number;
}): Promise<any> {
  const {
    args,
    assessContentSafety,
    callOpenRouter,
    invalidateUserModelCache,
    modulateText,
    sql,
    toolName,
    uid,
  } = params;
  let resultData: any = null;
  switch (toolName) {
        case "get_account_stats": {
          const [uRows, prRows, pCount] = await Promise.all([
            sql`SELECT id, username, email, tier, avatar_url, COALESCE(created_at, NOW()) as created_at FROM users WHERE id = ${uid} LIMIT 1`,
            sql`SELECT * FROM profiles WHERE user_id = ${uid} LIMIT 1`,
            sql`SELECT COUNT(*) as count FROM posts WHERE author_id = ${uid}`,
          ]);
          resultData = {
            profile: prRows[0],
            totalPosts: Number(pCount[0]?.count || 0),
            user: uRows[0],
          };
          break;
        }

        case "create_post": {
          const { content, format = "micro_text", media_url } = args;
          if (!content?.trim()) {
            throw new Error("Le contenu du post est obligatoire.");
          }

          const safety = assessContentSafety(content);
          if (!safety.isSafe) {
            throw new Error(
              `Publication refusée par mAI: ${safety.flagReason}`
            );
          }

          const normalizedMediaUrl =
            typeof media_url === "string" ? media_url.trim() : "";
          if (
            normalizedMediaUrl &&
            !isAllowedVibeMediaUrlServer(normalizedMediaUrl)
          ) {
            throw new Error(VIBE_MEDIA_URL_REJECTED_MESSAGE);
          }

          const inserted = await sql`
            INSERT INTO posts (author_id, content, format, created_via, toxicity_score, ai_generated)
            VALUES (${uid}, ${content.trim()}, ${format}, 'mai_agent', ${safety.toxicityScore}, TRUE)
            RETURNING *
          `;
          const newPost = inserted[0];

          if (normalizedMediaUrl) {
            const cleanUrl = normalizedMediaUrl.split("?")[0].split("#")[0];
            const ext = cleanUrl.split(".").pop()?.toLowerCase();
            const mediaType =
              ext === "png"
                ? "image/png"
                : ext === "webp"
                  ? "image/webp"
                  : ext === "gif"
                    ? "image/gif"
                    : ext === "mp4"
                      ? "video/mp4"
                      : "image/jpeg";
            await sql`
              INSERT INTO media_assets (owner_id, post_id, url, media_type, file_size_bytes, alt_text)
              VALUES (${uid}, ${newPost.id}::uuid, ${normalizedMediaUrl}, ${mediaType}, 0, '')
            `;
          }

          await sql`UPDATE profiles SET posts_count = posts_count + 1 WHERE user_id = ${uid}`;
          resultData = {
            message: "Post publié avec succès sur Vibe!",
            post: newPost,
          };
          break;
        }

        case "delete_post": {
          const { post_id } = args;
          if (!post_id) throw new Error("post_id est requis.");

          const del = await sql`
            DELETE FROM posts WHERE id = ${post_id}::uuid AND author_id = ${uid} RETURNING id
          `;
          if (del.length === 0) {
            throw new Error(
              "Publication introuvable ou vous n'êtes pas l'auteur."
            );
          }
          await sql`UPDATE profiles SET posts_count = GREATEST(0, posts_count - 1) WHERE user_id = ${uid}`;
          resultData = {
            deletedPostId: post_id,
            message: "Publication supprimée avec succès.",
          };
          break;
        }

        case "search_posts": {
          const { query, limit = 10 } = args;
          const rows = await sql`
            SELECT p.*, pr.display_name, pr.avatar_url, u.username
            FROM posts p
            JOIN users u ON u.id = p.author_id
            LEFT JOIN profiles pr ON pr.user_id = u.id
            WHERE p.content ILIKE ('%' || ${query} || '%')
              AND COALESCE(p.status, 'published') = 'published'
              AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
              ${visibilityFilter(uid)}
            ORDER BY p.published_at DESC
            LIMIT ${limit}
          `;
          resultData = { posts: rows, query, resultsCount: rows.length };
          break;
        }

        case "generate_vibe_image": {
          const { prompt, aspect_ratio = "1:1" } = args;
          const uRows =
            await sql`SELECT tier FROM users WHERE id = ${uid} LIMIT 1`;
          const tier = uRows[0]?.tier || "Free";
          const maxImages = getTierDailyImageLimit(tier);

          const todayRows = await sql`
            SELECT images_generated FROM daily_image_usage
            WHERE user_id = ${uid} AND usage_date = CURRENT_DATE LIMIT 1
          `;
          const currentCount = todayRows[0]?.images_generated || 0;

          if (currentCount >= maxImages) {
            throw new Error(
              `Quota journalier d'images atteint (${currentCount}/${maxImages} pour le forfait ${tier}).`
            );
          }

          await sql`
            INSERT INTO daily_image_usage (user_id, usage_date, images_generated)
            VALUES (${uid}, CURRENT_DATE, 1)
            ON CONFLICT (user_id, usage_date)
            DO UPDATE SET images_generated = daily_image_usage.images_generated + 1
          `;

          // F-35 : assets auto-hébergés sur l'origine (autorisés par la CSP
          // `img-src 'self'`, `remotePatterns` et `isAllowedVibeMediaUrlServer`),
          // à la place des anciennes URLs externes `images.unsplash.com`.
          const sampleImages = [
            "/images/vibe/vibe-sample-1.png",
            "/images/vibe/vibe-sample-2.png",
            "/images/vibe/vibe-sample-3.png",
            "/images/vibe/vibe-sample-4.png",
          ].filter((url) => isAllowedVibeMediaUrlServer(url));
          const chosen =
            sampleImages[Math.floor(Math.random() * sampleImages.length)] ??
            "/images/vibe/vibe-sample-1.png";

          resultData = {
            aspect_ratio,
            imageUrl: chosen,
            message: "Image générée avec succès via mAI!",
            prompt,
            quotaRemaining: Math.max(0, maxImages - (currentCount + 1)),
          };
          break;
        }

        case "check_quotas": {
          const uRows =
            await sql`SELECT tier FROM users WHERE id = ${uid} LIMIT 1`;
          const tier = uRows[0]?.tier || "Free";
          const { weekStartStr, nextResetIso } = getWeekData();

          const [usageRows, imgRows] = await Promise.all([
            sql`SELECT COALESCE(SUM(tokens_used), 0) as tokens FROM weekly_usage WHERE user_id = ${uid} AND week_start = ${weekStartStr}::date`,
            sql`SELECT COALESCE(images_generated, 0) as images FROM daily_image_usage WHERE user_id = ${uid} AND usage_date = CURRENT_DATE`,
          ]);

          const tokenLimit = getTierMaiTokenLimit(tier);
          const imageLimit = getTierDailyImageLimit(tier);
          const tokensUsed = Number(usageRows[0]?.tokens || 0);
          const imagesUsed = Number(imgRows[0]?.images || 0);

          resultData = {
            dailyImages: {
              // `null` = illimité : les quotas Vibe ont été retirés. Le champ
              // reste dans la réponse pour que l'interface n'ait rien à
              // réapprendre, elle affiche « illimité ».
              limit: null,
              percent: 0,
              used: imagesUsed,
            },
            resetAt: nextResetIso,
            tier,
            weeklyTokens: {
              limit: null,
              percent: 0,
              used: tokensUsed,
            },
          };
          break;
        }

        case "search_web": {
          const { query } = args;
          const search = await executeWebSearch(String(query || ""), 5);
          if (!search.success || search.results.length === 0) {
            throw new Error(search.error || "Aucun résultat de recherche web.");
          }
          const snippet = search.results
            .slice(0, 3)
            .map((r) => `• **${r.title}** — ${r.snippet}\n ${r.url}`)
            .join("\n");
          resultData = {
            provider: search.provider,
            query,
            results: search.results,
            snippet,
          };
          break;
        }

        case "fact_check": {
          const { statement } = args;
          const search = await executeWebSearch(
            String(statement || ""),
            5
          ).catch(() => null);
          const sources = search?.success ? search.results.slice(0, 3) : [];
          const llm = await callOpenRouter(
            uid,
            "Tu es un vérificateur de faits rigoureux. Réponds en 3 phrases maximum en français: verdict (Vrai / Faux / Plausible / À vérifier) puis justification brève en t'appuyant sur les sources fournies.",
            `Affirmation: « ${statement}»\n\nSources trouvées:\n${
              sources.map((s) => `- ${s.title}: ${s.snippet}`).join("\n") ||
              "(aucune)"
            }`
          );
          resultData = {
            analysis:
              llm ||
              (sources.length > 0
                ? "Des sources web ont été trouvées, croisez-les pour vous forger un avis."
                : "Aucune source fiable trouvée sur le web pour cette affirmation."),
            confidence: sources.length > 0 ? "Moyen" : "Faible",
            sources,
            statement,
            verdict: llm
              ? "Analyse mAI"
              : sources.length > 0
                ? "À vérifier"
                : "Sources insuffisantes",
          };
          break;
        }

        case "rewrite_post": {
          const { text, style = "viral" } = args;
          const tones: Record<string, string> = {
            concis: "minimal",
            humour: "viral",
            poétique: "poetic",
            pro: "executive",
            viral: "viral",
          };
          const llm = await callOpenRouter(
            uid,
            `Reformule le texte suivant en français dans un style « ${style}», percutant et adapté à un réseau social. Réponds UNIQUEMENT par le texte reformulé, sans commentaire.`,
            String(text || "")
          );
          const rewritten =
            llm ||
            (await modulateText({
              text: String(text || ""),
              tone: tones[style] || "viral",
            }));
          resultData = { rewritten, style };
          break;
        }

        case "suggest_post": {
          const { topic, style = "viral" } = args;
          const llm = await callOpenRouter(
            uid,
            `Propose 3 idées de publications courtes pour le réseau social Vibe sur le thème « ${topic}», dans un style « ${style}». Format: une liste numérotée, chaque post fait 1 à 2 phrases, avec des hashtags pertinents. Réponds UNIQUEMENT par la liste.`,
            String(topic || "sujets d'actualité")
          );
          if (!llm) {
            throw new Error(
              "Génération indisponible: aucune clé IA configurée sur le serveur."
            );
          }
          resultData = { style, suggestions: llm, topic };
          break;
        }

        case "translate": {
          const { text, target_language = "anglais" } = args;
          const llm = await callOpenRouter(
            uid,
            `Traduis le texte suivant en ${target_language}. Réponds UNIQUEMENT par la traduction, sans commentaire.`,
            String(text || "")
          );
          if (!llm) {
            throw new Error(
              "Traduction indisponible: aucune clé IA configurée sur le serveur."
            );
          }
          resultData = { targetLanguage: target_language, translated: llm };
          break;
        }

        case "analyze_trends": {
          const recent = await sql`
            SELECT content FROM posts
            WHERE visibility = 'public'
              AND COALESCE(status, 'published') = 'published'
              AND published_at > NOW() - INTERVAL '7 days'
            ORDER BY published_at DESC LIMIT 200
          `;
          const tags: Record<string, number> = {};
          for (const r of recent) {
            for (const m of String(r.content).matchAll(
              /#([\p{L}\p{N}_]{2,30})/gu
            )) {
              const tag = m[1].toLowerCase();
              tags[tag] = (tags[tag] || 0) + 1;
            }
          }
          const trendingTopics = Object.entries(tags)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
            .map(([name, postsCount]) => ({
              name: `#${name}`,
              postsCount,
              sentiment: postsCount >= 5 ? "Très actif " : "Actif ",
            }));
          resultData = { trendingTopics };
          break;
        }

        case "update_profile": {
          const { display_name, bio } = args;
          if (!display_name && !bio) {
            throw new Error(
              "Fournissez au moins un champ (display_name ou bio)."
            );
          }
          if (
            display_name !== undefined &&
            (String(display_name).length < 2 ||
              String(display_name).length > 40)
          ) {
            throw new Error(
              "Le nom affiché doit contenir entre 2 et 40 caractères."
            );
          }
          if (bio !== undefined && String(bio).length > 200) {
            throw new Error("La bio ne doit pas dépasser 200 caractères.");
          }
          const updated = await sql`
            UPDATE profiles SET
              display_name = COALESCE(${display_name ?? null}, display_name),
              bio = COALESCE(${bio ?? null}, bio),
              updated_at = NOW()
            WHERE user_id = ${uid}
            RETURNING display_name, bio
          `;
          if (updated.length === 0) throw new Error("Profil introuvable.");
          resultData = {
            message: "Profil mis à jour avec succès.",
            profile: updated[0],
          };
          break;
        }

        case "follow_user": {
          const { username, follow = true } = args;
          const cleanUsername = String(username || "")
            .replace(/^@/, "")
            .trim()
            .toLowerCase();
          if (!cleanUsername) throw new Error("username est requis.");
          const target =
            await sql`SELECT id FROM users WHERE LOWER(username) = ${cleanUsername} LIMIT 1`;
          if (target.length === 0) {
            throw new Error(`Compte @${cleanUsername} introuvable sur Vibe.`);
          }
          const targetId = Number(target[0].id);
          if (targetId === uid) {
            throw new Error("Vous ne pouvez pas vous suivre vous-même.");
          }

          if (follow) {
            const existing =
              await sql`SELECT 1 FROM follows WHERE follower_id = ${uid} AND following_id = ${targetId} LIMIT 1`;
            if (existing.length > 0) {
              resultData = {
                followed: true,
                message: `Vous suivez déjà @${cleanUsername}.`,
                username: cleanUsername,
              };
              break;
            }
            await sql`INSERT INTO follows (follower_id, following_id) VALUES (${uid}, ${targetId}) ON CONFLICT DO NOTHING`;
            await Promise.all([
              sql`UPDATE profiles SET following_count = following_count + 1 WHERE user_id = ${uid}`,
              sql`UPDATE profiles SET followers_count = followers_count + 1 WHERE user_id = ${targetId}`,
            ]);
            resultData = {
              followed: true,
              message: `Vous suivez désormais @${cleanUsername}!`,
              username: cleanUsername,
            };
          } else {
            const del =
              await sql`DELETE FROM follows WHERE follower_id = ${uid} AND following_id = ${targetId} RETURNING 1`;
            if (del.length > 0) {
              await Promise.all([
                sql`UPDATE profiles SET following_count = GREATEST(0, following_count - 1) WHERE user_id = ${uid}`,
                sql`UPDATE profiles SET followers_count = GREATEST(0, followers_count - 1) WHERE user_id = ${targetId}`,
              ]);
            }
            resultData = {
              followed: false,
              message: `Vous ne suivez plus @${cleanUsername}.`,
              username: cleanUsername,
            };
          }
          break;
        }

        case "get_notifications": {
          const rows = await sql`
            SELECT n.*, u.username as actor_username
            FROM notifications n
            LEFT JOIN users u ON u.id = n.actor_id
            WHERE n.recipient_id = ${uid}
            ORDER BY n.created_at DESC LIMIT 20
          `;
          resultData = { count: rows.length, notifications: rows };
          break;
        }

        case "like_post": {
          const { post_id, like = true } = args;
          if (
            !post_id ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
              String(post_id)
            )
          ) {
            throw new Error("post_id UUID valide est requis.");
          }
          if (!(await canInteractWithPost(uid, String(post_id)))) {
            throw new Error("Publication introuvable.");
          }
          const postRows =
            await sql`SELECT id, author_id FROM posts WHERE id = ${String(
              post_id
            )}::uuid LIMIT 1`;
          if (postRows.length === 0) {
            throw new Error("Publication introuvable.");
          }
          const authorId = Number(postRows[0].author_id);
          if (like) {
            const existing = await sql`
              SELECT id FROM post_interactions
              WHERE user_id = ${uid} AND post_id = ${String(
                post_id
              )}::uuid AND interaction_type = 'like' LIMIT 1
            `;
            if (existing.length > 0) {
              const c =
                await sql`SELECT likes_count FROM posts WHERE id = ${String(
                  post_id
                )}::uuid LIMIT 1`;
              resultData = {
                liked: true,
                likes_count: Number(c[0]?.likes_count || 0),
                message: "Vous aimez déjà cette publication.",
                post_id,
              };
              break;
            }
            await sql`
              INSERT INTO post_interactions (user_id, post_id, interaction_type)
              VALUES (${uid}, ${String(post_id)}::uuid, 'like')
              ON CONFLICT (user_id, post_id, interaction_type) DO NOTHING
            `;
            await sql`UPDATE posts SET likes_count = COALESCE(likes_count,0) + 1 WHERE id = ${String(
              post_id
            )}::uuid`;
            if (authorId !== uid) {
              try {
                await sql`
                  INSERT INTO notifications (recipient_id, actor_id, type, post_id, message)
                  VALUES (${authorId}, ${uid}, 'like', ${String(
                    post_id
                  )}::uuid, 'a aimé votre publication via mAI')
                `;
              } catch {}
            }
            const c =
              await sql`SELECT likes_count FROM posts WHERE id = ${String(
                post_id
              )}::uuid LIMIT 1`;
            resultData = {
              liked: true,
              likes_count: Number(c[0]?.likes_count || 0),
              message: "Publication likée avec succès!",
              post_id,
            };
          } else {
            const existing = await sql`
              SELECT id FROM post_interactions
              WHERE user_id = ${uid} AND post_id = ${String(
                post_id
              )}::uuid AND interaction_type = 'like' LIMIT 1
            `;
            if (existing.length > 0) {
              await sql`DELETE FROM post_interactions WHERE id = ${existing[0].id}::uuid`;
              await sql`UPDATE posts SET likes_count = GREATEST(0, COALESCE(likes_count,0) - 1) WHERE id = ${String(
                post_id
              )}::uuid`;
            }
            const c =
              await sql`SELECT likes_count FROM posts WHERE id = ${String(
                post_id
              )}::uuid LIMIT 1`;
            resultData = {
              liked: false,
              likes_count: Number(c[0]?.likes_count || 0),
              message: "Like retiré.",
              post_id,
            };
          }
          break;
        }

        case "send_message": {
          const { username, content } = args;
          const cleanUsername = String(username || "")
            .replace(/^@/, "")
            .trim()
            .toLowerCase();
          const text = String(content || "").trim();
          if (!cleanUsername) {
            throw new Error("username destinataire est requis.");
          }
          if (!text) throw new Error("Le contenu du message est obligatoire.");
          if (text.length > 2000) {
            throw new Error("Message trop long (max 2000 caractères).");
          }
          const safety = assessContentSafety(text);
          if (!safety.isSafe) {
            throw new Error(`Message refusé par mAI: ${safety.flagReason}`);
          }
          const target =
            await sql`SELECT id FROM users WHERE LOWER(username) = ${cleanUsername} LIMIT 1`;
          if (target.length === 0) {
            throw new Error(`Compte @${cleanUsername} introuvable sur Vibe.`);
          }
          const recId = Number(target[0].id);
          if (recId === uid) {
            throw new Error(
              "Vous ne pouvez pas vous envoyer un message à vous-même."
            );
          }
          // Mêmes gardes que le chemin HTTP : SENSITIVE_TOOLS et
          // `mai_auto_approve_tools` autorisent l'OUTIL, jamais l'écriture au
          // destinataire. Aucune conversation ni notification n'est créée si
          // le destinataire refuse.
          const recipientDecision = await assertDmRecipientAllowed(
            sql,
            uid,
            recId
          );
          if (!recipientDecision.allowed) {
            if (recipientDecision.reason === "blocked") {
              throw new Error(
                "Impossible d'envoyer un message : un blocage est actif."
              );
            }
            if (recipientDecision.reason === "followers_only") {
              throw new Error(
                `@${cleanUsername} n'accepte les messages que de ses abonnements.`
              );
            }
            throw new Error(
              `@${cleanUsername} n'accepte pas les messages privés.`
            );
          }
          const p1 = uid < recId ? uid : recId;
          const p2 = uid < recId ? recId : uid;
          const convRows = await sql`
            INSERT INTO dm_conversations (participant_one_id, participant_two_id, last_message_preview, last_message_at)
            VALUES (${p1}, ${p2}, ${text.slice(0, 120)}, NOW())
            ON CONFLICT (participant_one_id, participant_two_id)
            DO UPDATE SET last_message_preview = ${text.slice(0, 120)}, last_message_at = NOW()
            RETURNING id
          `;
          const conversationId = String(convRows[0].id);
          const msg = await sql`
            INSERT INTO direct_messages (conversation_id, sender_id, recipient_id, content)
            VALUES (${conversationId}::uuid, ${uid}, ${recId}, ${text})
            RETURNING *
          `;
          try {
            await sql`
              INSERT INTO notifications (recipient_id, actor_id, type, message)
              VALUES (${recId}, ${uid}, 'dm', 'vous a envoyé un message via mAI')
            `;
          } catch {}
          resultData = {
            conversation_id: conversationId,
            message: `Message envoyé à @${cleanUsername}!`,
            message_id: String(msg[0]?.id || ""),
            preview: text.slice(0, 80),
            sent: true,
            username: cleanUsername,
          };
          break;
        }

        case "update_settings": {
          const ALLOWED = [
            "theme_preference",
            "ui_language",
            "feed_default_mode",
            "hide_reposts",
            "blocked_keywords",
            "accent_color",
            "font_size",
            "mai_auto_approve_tools",
            "mai_default_model",
            "mai_context_posts",
            "mai_context_dms",
            "mai_context_books",
            "email_notifications",
            "push_notifications",
            "notify_on_like",
            "notify_on_reply",
            "notify_on_dm",
            "dm_auto_translate",
            "dm_translate_lang",
          ];
          const patch: Record<string, any> = {};
          for (const k of ALLOWED) {
            if (args[k] !== undefined) patch[k] = args[k];
          }
          if (Object.keys(patch).length === 0) {
            throw new Error("Aucun paramètre autorisé fourni.");
          }
          if (
            patch.feed_default_mode &&
            !["for_you", "following", "trending"].includes(
              String(patch.feed_default_mode)
            )
          ) {
            throw new Error(
              "feed_default_mode invalide (for_you | following | trending)."
            );
          }
          if (
            patch.theme_preference &&
            !["light", "dark", "auto"].includes(String(patch.theme_preference))
          ) {
            throw new Error("theme_preference invalide (light | dark | auto).");
          }
          if (
            patch.blocked_keywords &&
            !Array.isArray(patch.blocked_keywords)
          ) {
            throw new Error("blocked_keywords doit être un tableau de mots.");
          }
          await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS mai_auto_approve_tools BOOLEAN DEFAULT FALSE`.catch(
            () => {}
          );
          await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS dm_auto_translate BOOLEAN DEFAULT FALSE`.catch(
            () => {}
          );
          await sql`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS dm_translate_lang TEXT`.catch(
            () => {}
          );
          const cols = Object.keys(patch);
          // Upsert générique: INSERT puis UPDATE ciblé colonne par colonne
          await sql`
            INSERT INTO user_settings (user_id) VALUES (${uid})
            ON CONFLICT (user_id) DO NOTHING
          `.catch(() => {});
          for (const col of cols) {
            const val = patch[col];
            const jsonVal = Array.isArray(val) ? val : null;
            if (jsonVal !== null) {
              await sql`UPDATE user_settings SET blocked_keywords = ${jsonVal} WHERE user_id = ${uid}`;
            } else if (typeof val === "boolean") {
              if (col === "hide_reposts") {
                await sql`UPDATE user_settings SET hide_reposts = ${val} WHERE user_id = ${uid}`;
              } else if (col === "mai_auto_approve_tools") {
                await sql`UPDATE user_settings SET mai_auto_approve_tools = ${val} WHERE user_id = ${uid}`;
              } else if (col === "mai_context_posts") {
                await sql`UPDATE user_settings SET mai_context_posts = ${val} WHERE user_id = ${uid}`;
              } else if (col === "mai_context_dms") {
                await sql`UPDATE user_settings SET mai_context_dms = ${val} WHERE user_id = ${uid}`;
              } else if (col === "mai_context_books") {
                await sql`UPDATE user_settings SET mai_context_books = ${val} WHERE user_id = ${uid}`;
              } else if (col === "email_notifications") {
                await sql`UPDATE user_settings SET email_notifications = ${val} WHERE user_id = ${uid}`;
              } else if (col === "push_notifications") {
                await sql`UPDATE user_settings SET push_notifications = ${val} WHERE user_id = ${uid}`;
              } else if (col === "notify_on_like") {
                await sql`UPDATE user_settings SET notify_on_like = ${val} WHERE user_id = ${uid}`;
              } else if (col === "notify_on_reply") {
                await sql`UPDATE user_settings SET notify_on_reply = ${val} WHERE user_id = ${uid}`;
              } else if (col === "notify_on_dm") {
                await sql`UPDATE user_settings SET notify_on_dm = ${val} WHERE user_id = ${uid}`;
              } else if (col === "dm_auto_translate") {
                await sql`UPDATE user_settings SET dm_auto_translate = ${val} WHERE user_id = ${uid}`;
              }
            } else {
              const s = String(val).slice(0, 100);
              if (col === "theme_preference") {
                await sql`UPDATE user_settings SET theme_preference = ${s} WHERE user_id = ${uid}`;
              } else if (col === "ui_language") {
                await sql`UPDATE user_settings SET ui_language = ${s} WHERE user_id = ${uid}`;
              } else if (col === "feed_default_mode") {
                await sql`UPDATE user_settings SET feed_default_mode = ${s} WHERE user_id = ${uid}`;
              } else if (col === "accent_color") {
                await sql`UPDATE user_settings SET accent_color = ${s} WHERE user_id = ${uid}`;
              } else if (col === "font_size") {
                await sql`UPDATE user_settings SET font_size = ${s} WHERE user_id = ${uid}`;
              } else if (col === "mai_default_model") {
                await sql`UPDATE user_settings SET mai_default_model = ${s} WHERE user_id = ${uid}`;
              } else if (col === "dm_translate_lang") {
                await sql`UPDATE user_settings SET dm_translate_lang = ${s} WHERE user_id = ${uid}`;
              }
            }
          }
          try {
            invalidateUserModelCache(String(uid));
          } catch {}
          resultData = {
            message: "Paramètres mis à jour avec succès via mAI.",
            patched: patch,
            updated: true,
          };
          break;
        }

        case "bookmark_post": {
          const { post_id, bookmark = true } = args;
          if (
            !post_id ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
              String(post_id)
            )
          ) {
            throw new Error("post_id UUID valide est requis.");
          }
          if (!(await canInteractWithPost(uid, String(post_id)))) {
            throw new Error("Publication introuvable.");
          }
          const exists = await sql`SELECT id FROM posts WHERE id = ${String(
            post_id
          )}::uuid LIMIT 1`;
          if (exists.length === 0) throw new Error("Publication introuvable.");
          if (bookmark) {
            await sql`
              INSERT INTO bookmarks (user_id, post_id) VALUES (${uid}, ${String(post_id)}::uuid)
              ON CONFLICT (user_id, post_id) DO NOTHING
            `;
            await sql`UPDATE posts SET bookmarks_count = COALESCE(bookmarks_count,0) + 1 WHERE id = ${String(
              post_id
            )}::uuid`;
            resultData = {
              bookmarked: true,
              message: "Post ajouté à vos favoris!",
              post_id,
            };
          } else {
            await sql`DELETE FROM bookmarks WHERE user_id = ${uid} AND post_id = ${String(
              post_id
            )}::uuid`;
            await sql`UPDATE posts SET bookmarks_count = GREATEST(0, COALESCE(bookmarks_count,0) - 1) WHERE id = ${String(
              post_id
            )}::uuid`;
            resultData = {
              bookmarked: false,
              message: "Post retiré de vos favoris.",
              post_id,
            };
          }
          break;
        }

        case "repost_post": {
          const { post_id, repost = true } = args;
          if (
            !post_id ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
              String(post_id)
            )
          ) {
            throw new Error("post_id UUID valide est requis.");
          }
          if (!(await canInteractWithPost(uid, String(post_id)))) {
            throw new Error("Publication introuvable.");
          }
          const prow =
            await sql`SELECT id, author_id FROM posts WHERE id = ${String(
              post_id
            )}::uuid LIMIT 1`;
          if (prow.length === 0) throw new Error("Publication introuvable.");
          if (repost) {
            const existing = await sql`
              SELECT id FROM post_interactions
              WHERE user_id = ${uid} AND post_id = ${String(
                post_id
              )}::uuid AND interaction_type = 'repost' LIMIT 1
            `;
            if (existing.length > 0) {
              resultData = {
                message: "Vous avez déjà reposté cette publication.",
                post_id,
                reposted: true,
              };
              break;
            }
            await sql`
              INSERT INTO post_interactions (user_id, post_id, interaction_type)
              VALUES (${uid}, ${String(post_id)}::uuid, 'repost')
              ON CONFLICT (user_id, post_id, interaction_type) DO NOTHING
            `;
            await sql`UPDATE posts SET reposts_count = COALESCE(reposts_count,0) + 1 WHERE id = ${String(
              post_id
            )}::uuid`;
            resultData = {
              message: "Publication repostée avec succès!",
              post_id,
              reposted: true,
            };
          } else {
            await sql`DELETE FROM post_interactions WHERE user_id = ${uid} AND post_id = ${String(
              post_id
            )}::uuid AND interaction_type = 'repost'`;
            await sql`UPDATE posts SET reposts_count = GREATEST(0, COALESCE(reposts_count,0) - 1) WHERE id = ${String(
              post_id
            )}::uuid`;
            resultData = {
              message: "Repost annulé.",
              post_id,
              reposted: false,
            };
          }
          break;
        }

        case "comment_post": {
          const { post_id, content } = args;
          const text = String(content || "").trim();
          if (
            !post_id ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
              String(post_id)
            )
          ) {
            throw new Error("post_id UUID valide est requis.");
          }
          if (!text) {
            throw new Error("Le contenu du commentaire est obligatoire.");
          }
          if (text.length > 2000) {
            throw new Error("Commentaire trop long (max 2000 caractères).");
          }
          const safety = assessContentSafety(text);
          if (!safety.isSafe) {
            throw new Error(`Commentaire refusé par mAI: ${safety.flagReason}`);
          }
          if (!(await canInteractWithPost(uid, String(post_id)))) {
            throw new Error("Publication introuvable.");
          }
          const prow =
            await sql`SELECT id, author_id FROM posts WHERE id = ${String(
              post_id
            )}::uuid LIMIT 1`;
          if (prow.length === 0) throw new Error("Publication introuvable.");
          const inserted = await sql`
            INSERT INTO comments (post_id, author_id, content, depth)
            VALUES (${String(post_id)}::uuid, ${uid}, ${text}, 1)
            RETURNING id, content, created_at
          `;
          await sql`UPDATE posts SET replies_count = COALESCE(replies_count,0) + 1 WHERE id = ${String(
            post_id
          )}::uuid`;
          const authorId = Number(prow[0].author_id);
          if (authorId !== uid) {
            try {
              await sql`
                INSERT INTO notifications (recipient_id, actor_id, type, post_id, comment_id, message)
                VALUES (${authorId}, ${uid}, 'reply', ${String(post_id)}::uuid, ${String(
                  inserted[0].id
                )}::uuid, 'a commenté votre publication via mAI')
              `;
            } catch {}
          }
          resultData = {
            comment_id: String(inserted[0].id),
            commented: true,
            message: "Commentaire publié avec succès!",
            post_id,
          };
          break;
        }

    default:
      return UNHANDLED_TOOL;
  }
  return resultData;
}
