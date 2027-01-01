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
import type { RegisterMultiFn } from "../vibe-common";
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


export function registerVibeUsersWriteRoutes(_app: Hono, registerMulti: RegisterMultiFn) {
  // 5. UPDATE PROFILE
  const handleUpdateProfile = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

      const body = await c.req.json();
      const {
        username,
        displayName,
        bio,
        interests,
        avatarUrl,
        bannerUrl,
        website,
        location,
      } = body;

      // S-16 : une URL fournie par le client doit venir du stockage Vibe
      // autorisé (ou être explicitement effacée via null / ""). Refus avant
      // toute écriture SQL pour éviter une mise à jour partielle.
      let nextAvatarUrl: string | null | undefined;
      if (avatarUrl !== undefined) {
        if (
          avatarUrl === null ||
          (typeof avatarUrl === "string" && avatarUrl.trim() === "")
        ) {
          nextAvatarUrl = null;
        } else if (
          typeof avatarUrl !== "string" ||
          !isAllowedVibeMediaUrlServer(avatarUrl)
        ) {
          return c.json(
            {
              error:
                "URL d'avatar refusée : seuls les fichiers du stockage Vibe sont autorisés.",
            },
            400
          );
        } else {
          nextAvatarUrl = avatarUrl.trim();
        }
      }

      let nextBannerUrl: string | null | undefined;
      if (bannerUrl !== undefined) {
        if (
          bannerUrl === null ||
          (typeof bannerUrl === "string" && bannerUrl.trim() === "")
        ) {
          nextBannerUrl = null;
        } else if (
          typeof bannerUrl !== "string" ||
          !isAllowedVibeMediaUrlServer(bannerUrl)
        ) {
          return c.json(
            {
              error:
                "URL de bannière refusée : seuls les fichiers du stockage Vibe sont autorisés.",
            },
            400
          );
        } else {
          nextBannerUrl = bannerUrl.trim();
        }
      }

      const sql = getDb();

      // Vérifier et mettre à jour le nom d'utilisateur avec vérification stricte de non-duplication
      if (username !== undefined && username !== null) {
        const rawUser = String(username).trim();
        if (rawUser) {
          const cleanUser = rawUser.toLowerCase().replace(/^@/, "").trim();
          if (!/^(?=.*[a-z_])[a-z0-9_]{2,30}$/.test(cleanUser)) {
            return c.json(
              {
                error:
                  "Le nom d'utilisateur doit comporter entre 2 et 30 caractères (lettres minuscules, chiffres, _).",
              },
              400
            );
          }
          const taken = await sql`
            SELECT id FROM users
            WHERE LOWER(username) = ${cleanUser}
              AND id::text != ${String(userId)}
            LIMIT 1
          `;
          if (taken.length > 0) {
            return c.json(
              {
                error:
                  "Ce nom d'utilisateur est déjà pris par un autre compte.",
              },
              400
            );
          }
          await sql`UPDATE users SET username = ${cleanUser} WHERE id::text = ${String(userId)}`;
        }
      }

      if (nextAvatarUrl !== undefined) {
        await sql`UPDATE users SET avatar_url = ${nextAvatarUrl} WHERE id = ${userId}`;
      }

      // Écriture réelle des champs fournis (les champs vides sont bien enregistrés
      // comme vides au lieu d'être ignorés par l'ancien COALESCE).
      const nextDisplayName =
        displayName === undefined ? undefined : displayName || null;
      const rawBio = bio === undefined ? undefined : String(bio);
      if (rawBio !== undefined && rawBio.length > MAX_BIO_LENGTH) {
        return c.json(
          {
            error: `La biographie est limitée à ${MAX_BIO_LENGTH} caractères.`,
          },
          400
        );
      }
      const nextBio = rawBio === undefined ? undefined : rawBio || null;

      // Centres d'intérêt : tags normalisés (trim, sans #, dédupliqués, max 5×30).
      // Un format invalide renvoie 400 au lieu d'écraser silencieusement la liste.
      let nextInterests: string[] | undefined;
      if (interests !== undefined) {
        if (!Array.isArray(interests)) {
          return c.json(
            { error: "Format des centres d'intérêt invalide." },
            400
          );
        }
        const cleaned: string[] = [];
        const seen = new Set<string>();
        for (const raw of interests) {
          if (typeof raw !== "string") continue;
          const tag = raw.trim().replace(/^#+/, "").trim();
          if (!tag) continue;
          if (tag.length > MAX_INTEREST_LENGTH) {
            return c.json(
              {
                error: `Chaque centre d'intérêt est limité à ${MAX_INTEREST_LENGTH} caractères.`,
              },
              400
            );
          }
          const key = tag.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          cleaned.push(tag);
        }
        if (cleaned.length > MAX_INTERESTS) {
          return c.json(
            { error: `Maximum ${MAX_INTERESTS} centres d'intérêt.` },
            400
          );
        }
        nextInterests = cleaned;
      }

      // Site web : « https:// » ajouté si absent, validé par URL, vide → null
      let nextWebsite: string | null | undefined;
      if (website !== undefined) {
        const rawWebsite = String(website).trim();
        if (rawWebsite) {
          const withScheme = /^https?:\/\//i.test(rawWebsite)
            ? rawWebsite
            : `https://${rawWebsite}`;
          let valid = false;
          try {
            const parsed = new URL(withScheme);
            valid = Boolean(parsed.hostname?.includes("."));
          } catch {}
          if (!valid || withScheme.length > MAX_WEBSITE_LENGTH) {
            return c.json(
              { error: "Lien de site invalide (ex. https://exemple.com)." },
              400
            );
          }
          nextWebsite = withScheme;
        } else {
          nextWebsite = null;
        }
      }

      // Localisation : texte court, vide → null
      let nextLocation: string | null | undefined;
      if (location !== undefined) {
        const rawLocation = String(location).trim();
        if (rawLocation.length > MAX_LOCATION_LENGTH) {
          return c.json(
            {
              error: `La localisation est limitée à ${MAX_LOCATION_LENGTH} caractères.`,
            },
            400
          );
        }
        nextLocation = rawLocation || null;
      }

      await sql`
        INSERT INTO profiles (user_id, display_name, bio, interests, avatar_url, banner_url, website, location)
        VALUES (
          ${userId},
          ${nextDisplayName === undefined ? null : nextDisplayName},
          ${nextBio === undefined ? null : nextBio},
          ${nextInterests === undefined ? [] : (nextInterests as string[])},
          ${nextAvatarUrl === undefined ? null : nextAvatarUrl},
          ${nextBannerUrl === undefined ? null : nextBannerUrl},
          ${nextWebsite === undefined ? null : nextWebsite},
          ${nextLocation === undefined ? null : nextLocation}
        )
        ON CONFLICT (user_id)
        DO UPDATE SET
          display_name = ${
            nextDisplayName === undefined
              ? sql`profiles.display_name`
              : nextDisplayName
          },
          bio = ${nextBio === undefined ? sql`profiles.bio` : nextBio},
          interests = ${
            nextInterests === undefined
              ? sql`profiles.interests`
              : (nextInterests as string[])
          },
          avatar_url = ${nextAvatarUrl === undefined ? sql`profiles.avatar_url` : nextAvatarUrl},
          banner_url = ${nextBannerUrl === undefined ? sql`profiles.banner_url` : nextBannerUrl},
          website = ${nextWebsite === undefined ? sql`profiles.website` : nextWebsite},
          location = ${nextLocation === undefined ? sql`profiles.location` : nextLocation},
          updated_at = NOW()
      `;

      // Renvoyer le profil à jour (avec le username potentiellement modifié)
      const updated = await sql`
        SELECT u.username, u.avatar_url,
               (COALESCE(u.is_verified, FALSE) OR LOWER(COALESCE(u.tier, '')) IN ('plus', 'pro', 'max')) as is_verified,
               pr.display_name, pr.bio, pr.banner_url, pr.website, pr.location, pr.interests, pr.followers_count, pr.following_count, pr.posts_count
        FROM users u
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE u.id::text = ${String(userId)}
        LIMIT 1
      `;
      const r = updated[0] || {};

      return c.json({
        message: "Profil mis à jour.",
        profile: {
          avatarUrl: r.avatar_url,
          bannerUrl: r.banner_url,
          bio: r.bio || "",
          displayName: r.display_name || r.username,
          followersCount: r.followers_count || 0,
          followingCount: r.following_count || 0,
          interests: r.interests || [],
          is_verified: Boolean(r.is_verified),
          location: r.location || "",
          postsCount: r.posts_count || 0,
          username: r.username,
          website: r.website || "",
        },
        success: true,
      });
    } catch (err: any) {
      console.error("[Update Profile Error]:", err);
      return c.json({ error: "Erreur mise à jour profil." }, 500);
    }
  };

  registerMulti(
    "post",
    ["/api/vibe/profile/update", "/vibe/profile/update", "/v1/profile/update"],
    handleUpdateProfile
  );

  // 6. UPDATE AVATAR
  const handleUpdateAvatar = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);
      const sql = getDb();

      let avatarUrl = "";

      // Plafond strict, indépendant du forfait : un avatar n'a aucune raison
      // de peser plus que la photo d'un profil. Il est vérifié AVANT lecture.
      const MAX_PROFILE_AVATAR_BYTES = 10 * 1024 * 1024;

      try {
        const body = await c.req.parseBody();
        const file = body.avatar || body.file;
        if (file instanceof File && file.size > 0) {
          if (file.size > MAX_PROFILE_AVATAR_BYTES) {
            return c.json({ error: "Image trop volumineuse (max 10 MB)." }, 413);
          }
          const arrayBuffer = await file.arrayBuffer();
          // Le type déclaré ne suffit pas : signature binaire vérifiée, et
          // SVG/HTML refusés. L'extension vient du type VALIDÉ, jamais du nom.
          const decision = decidePublicUpload({
            bytes: new Uint8Array(arrayBuffer),
            declaredType: file.type,
            mode: "image",
          });
          if (!decision.ok) {
            return c.json(
              {
                error:
                  "Format d'image non pris en charge (JPEG, PNG, WebP ou GIF requis).",
              },
              400
            );
          }
          const filename = `avatars/${userId}-${Date.now()}.${extensionForMimeType(
            decision.contentType
          )}`;
          const primaryNode = selectStorageNode(`avatar-${userId}`);
          const uploadResult = await uploadWithFallback(
            primaryNode,
            filename,
            arrayBuffer,
            {
              acl: "public-read",
              contentDisposition: decision.disposition,
              contentType: decision.contentType,
            }
          );
          if (uploadResult.success) {
            avatarUrl = uploadResult.publicUrl;
          }
        }
      } catch {}

      if (!avatarUrl) {
        try {
          const json = await c.req.json();
          avatarUrl = json.avatarUrl || json.avatar_url || "";
        } catch {}
        // Une URL fournie par le client est une revendication, pas une preuve :
        // elle doit venir du pool média autorisé, sinon le profil sert de relais
        // à un contenu externe (fuite d'IP du visiteur incluse).
        if (avatarUrl && !isAllowedVibeMediaUrlServer(avatarUrl)) {
          return c.json(
            {
              error:
                "URL d'avatar refusée : seuls les fichiers du stockage Vibe sont autorisés.",
            },
            400
          );
        }
      }

      if (!avatarUrl) {
        return c.json({ error: "Fichier ou URL d'avatar requis." }, 400);
      }

      await sql`UPDATE users SET avatar_url = ${avatarUrl} WHERE id = ${userId}`;
      await sql`
        INSERT INTO profiles (user_id, avatar_url)
        VALUES (${userId}, ${avatarUrl})
        ON CONFLICT (user_id)
        DO UPDATE SET avatar_url = ${avatarUrl}, updated_at = NOW()
      `;

      return c.json({
        avatarUrl,
        message: "Avatar synchronisé avec succès.",
        success: true,
      });
    } catch (err: any) {
      console.error("[Update Avatar Error]:", err);
      return c.json(
        { error: "Erreur lors de la mise à jour de l'avatar." },
        500
      );
    }
  };

  // NB : /upload-avatar et /v1/upload-avatar sont gérés par registerStorageRoutes (storage.ts),
  // seule source de vérité pour l'upload d'avatar. Ici on ne garde que /profile/avatar
  // pour la mise à jour via URL JSON (multipart accepté aussi pour compat).
  registerMulti(
    "post",
    ["/api/vibe/profile/avatar", "/vibe/profile/avatar", "/v1/profile/avatar"],
    handleUpdateAvatar
  );

  // 7. FOLLOW / UNFOLLOW
  const handleFollow = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const currentUserId = Number(payload.sub || (payload as any).id);
      const rawParam = c.req.param("username") || "";
      const targetUsername = rawParam.toLowerCase().trim().replace(/^@/, "");

      const sql = getDb();
      const targetUser =
        await sql`SELECT id FROM users WHERE LOWER(username) = ${targetUsername} LIMIT 1`;
      if (targetUser.length === 0) {
        return c.json({ error: "Utilisateur introuvable." }, 404);
      }
      const targetId = Number(targetUser[0].id);

      if (targetId === currentUserId) {
        return c.json({ error: "Impossible de se suivre soi-même." }, 400);
      }

      const existing = await sql`
        SELECT 1 FROM follows WHERE follower_id = ${currentUserId} AND following_id = ${targetId}
      `;

      if (existing.length > 0) {
        await sql`DELETE FROM follows WHERE follower_id = ${currentUserId} AND following_id = ${targetId}`;
        await sql`UPDATE profiles SET following_count = GREATEST(0, following_count - 1) WHERE user_id = ${currentUserId}`;
        await sql`UPDATE profiles SET followers_count = GREATEST(0, followers_count - 1) WHERE user_id = ${targetId}`;
        return c.json({ following: false, success: true });
      }
      // Blocage (dans un sens ou l'autre) : interdit de s'abonner
      try {
        const blockRows = await sql`
            SELECT 1 FROM blocked_users
            WHERE (user_id = ${currentUserId} AND blocked_user_id = ${targetId})
               OR (user_id = ${targetId} AND blocked_user_id = ${currentUserId})
            LIMIT 1
          `;
        if (blockRows.length > 0) {
          return c.json(
            {
              blocked: true,
              error: "Impossible de suivre ce compte : un blocage est actif.",
            },
            403
          );
        }
      } catch {}

      await sql`INSERT INTO follows (follower_id, following_id) VALUES (${currentUserId}, ${targetId})`;
      await sql`UPDATE profiles SET following_count = following_count + 1 WHERE user_id = ${currentUserId}`;
      await sql`UPDATE profiles SET followers_count = followers_count + 1 WHERE user_id = ${targetId}`;

      try {
        await sql`
            INSERT INTO notifications (recipient_id, actor_id, type, message)
            VALUES (${targetId}, ${currentUserId}, 'follow', 'a commencé à vous suivre')
          `;
      } catch {}

      return c.json({ following: true, success: true });
    } catch {
      return c.json({ error: "Erreur follow." }, 500);
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/profiles/:username/follow",
      "/vibe/profiles/:username/follow",
      "/v1/profiles/:username/follow",
    ],
    handleFollow
  );

  // 7b. POST NOTIFICATIONS SUBSCRIPTION — être notifié des posts d'un compte
  const ensurePostSubscriptionsTable = async (sql: any) => {
    await sql`
      CREATE TABLE IF NOT EXISTS post_subscriptions (
        subscriber_id INTEGER NOT NULL,
        author_id INTEGER NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        PRIMARY KEY (subscriber_id, author_id)
      )
    `;
  };

  // Statut d'abonnement aux notifications de posts d'un compte
  const handleGetSubscription = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const currentUserId = Number(payload.sub || (payload as any).id);
      const rawParam = c.req.param("username") || "";
      const targetUsername = rawParam.toLowerCase().trim().replace(/^@/, "");

      const sql = getDb();
      await ensurePostSubscriptionsTable(sql);
      const targetUser =
        await sql`SELECT id FROM users WHERE LOWER(username) = ${targetUsername} LIMIT 1`;
      if (targetUser.length === 0) {
        return c.json({ error: "Utilisateur introuvable." }, 404);
      }

      const rows = await sql`
        SELECT 1 FROM post_subscriptions
        WHERE subscriber_id = ${currentUserId} AND author_id = ${Number(targetUser[0].id)}
      `;
      return c.json({ subscribed: rows.length > 0, success: true });
    } catch (err: any) {
      console.error("[vibe-users] Get subscription error:", err);
      return c.json({ error: "Erreur lecture abonnement." }, 500);
    }
  };
  registerMulti(
    "get",
    [
      "/api/vibe/profiles/:username/subscribe",
      "/vibe/profiles/:username/subscribe",
      "/v1/profiles/:username/subscribe",
    ],
    handleGetSubscription
  );

  // Toggle : s'abonner / se désabonner aux notifications de posts
  const handleToggleSubscription = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const currentUserId = Number(payload.sub || (payload as any).id);
      const rawParam = c.req.param("username") || "";
      const targetUsername = rawParam.toLowerCase().trim().replace(/^@/, "");

      const sql = getDb();
      await ensurePostSubscriptionsTable(sql);
      const targetUser =
        await sql`SELECT id FROM users WHERE LOWER(username) = ${targetUsername} LIMIT 1`;
      if (targetUser.length === 0) {
        return c.json({ error: "Utilisateur introuvable." }, 404);
      }
      const targetId = Number(targetUser[0].id);

      if (targetId === currentUserId) {
        return c.json(
          { error: "Impossible de s'abonner à ses propres posts." },
          400
        );
      }

      const existing = await sql`
        SELECT 1 FROM post_subscriptions WHERE subscriber_id = ${currentUserId} AND author_id = ${targetId}
      `;

      if (existing.length > 0) {
        await sql`DELETE FROM post_subscriptions WHERE subscriber_id = ${currentUserId} AND author_id = ${targetId}`;
        return c.json({ subscribed: false, success: true });
      }
      await sql`INSERT INTO post_subscriptions (subscriber_id, author_id) VALUES (${currentUserId}, ${targetId}) ON CONFLICT DO NOTHING`;
      return c.json({ subscribed: true, success: true });
    } catch (err: any) {
      console.error("[vibe-users] Toggle subscription error:", err);
      return c.json({ error: "Erreur abonnement." }, 500);
    }
  };
  registerMulti(
    "post",
    [
      "/api/vibe/profiles/:username/subscribe",
      "/vibe/profiles/:username/subscribe",
      "/v1/profiles/:username/subscribe",
    ],
    handleToggleSubscription
  );

  // 8. MUTE / UNMUTE — masquage silencieux (l'autre compte n'est pas informé)
  // Table créée paresseusement ici + en migration 009 (idempotent).
  let socialTablesReady = false;
  const ensureSocialTables = async () => {
    if (socialTablesReady) return;
    try {
      const sql = getDb();
      await sql`
        CREATE TABLE IF NOT EXISTS muted_users (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id BIGINT NOT NULL,
          muted_user_id BIGINT NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE (user_id, muted_user_id)
        )
      `;
      socialTablesReady = true;
    } catch (err) {
      console.warn(
        "[vibe-users] ensureSocialTables skipped:",
        (err as any)?.message
      );
    }
  };

  const handleMuteUser = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const currentUserId = Number(payload.sub || (payload as any).id);

      const rawParam = c.req.param("username") || "";
      const targetUsername = rawParam.toLowerCase().trim().replace(/^@/, "");
      const body = await c.req.json().catch(() => ({}) as any);
      const muted = body.muted !== false; // défaut : masquer

      await ensureSocialTables();
      const sql = getDb();
      const targetUser =
        await sql`SELECT id FROM users WHERE LOWER(username) = ${targetUsername} LIMIT 1`;
      if (targetUser.length === 0) {
        return c.json({ error: "Utilisateur introuvable." }, 404);
      }
      const targetId = Number(targetUser[0].id);
      if (targetId === currentUserId) {
        return c.json({ error: "Impossible de se masquer soi-même." }, 400);
      }

      if (muted) {
        await sql`
          INSERT INTO muted_users (user_id, muted_user_id)
          VALUES (${currentUserId}, ${targetId})
          ON CONFLICT (user_id, muted_user_id) DO NOTHING
        `;
      } else {
        await sql`DELETE FROM muted_users WHERE user_id = ${currentUserId} AND muted_user_id = ${targetId}`;
      }
      return c.json({ muted, success: true });
    } catch (err: any) {
      console.error("[Mute User Error]:", err);
      return c.json({ error: "Erreur lors du masquage du compte." }, 500);
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/users/:username/mute",
      "/vibe/users/:username/mute",
      "/v1/users/:username/mute",
    ],
    handleMuteUser
  );

  const handleListMuted = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const currentUserId = Number(payload.sub || (payload as any).id);

      await ensureSocialTables();
      const sql = getDb();
      const rows = await sql`
        SELECT m.id, m.muted_user_id, u.username AS muted_username,
               COALESCE(pr.display_name, u.username) AS muted_display_name,
               COALESCE(pr.avatar_url, u.avatar_url) AS muted_avatar_url,
               m.created_at
        FROM muted_users m
        JOIN users u ON u.id = m.muted_user_id
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE m.user_id = ${currentUserId}
        ORDER BY m.created_at DESC
      `;
      return c.json({ muted: rows });
    } catch (err: any) {
      console.error("[List Muted Error]:", err);
      return c.json({ muted: [] });
    }
  };

  registerMulti(
    "get",
    ["/api/vibe/users/muted", "/vibe/users/muted", "/v1/users/muted"],
    handleListMuted
  );

  // 9. VISITES PROFIL — tracking + série (isSelf uniquement pour la lecture)
  // Table créée paresseusement ici + migration 017 (idempotent).
  let profileViewsReady = false;
  const ensureProfileViewsTable = async () => {
    if (profileViewsReady) return;
    try {
      const sql = getDb();
      await sql`
        CREATE TABLE IF NOT EXISTS profile_views (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          profile_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          viewer_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
          source TEXT DEFAULT 'profile',
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS idx_profile_views_profile ON profile_views(profile_user_id, created_at DESC)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_profile_views_viewer ON profile_views(viewer_id, created_at DESC)`;
      profileViewsReady = true;
    } catch (err) {
      console.warn(
        "[vibe-users] ensureProfileViewsTable skipped:",
        (err as any)?.message
      );
    }
  };

  const handleTrackProfileView = async (c: any) => {
    try {
      const rawParam = c.req.param("username") || "";
      const targetUsername = rawParam.toLowerCase().trim().replace(/^@/, "");
      if (!targetUsername) {
        return c.json({ error: "Utilisateur introuvable." }, 404);
      }
      await ensureProfileViewsTable();
      const sql = getDb();
      const targetUser =
        await sql`SELECT id FROM users WHERE LOWER(username) = ${targetUsername} LIMIT 1`;
      if (targetUser.length === 0) {
        return c.json({ error: "Utilisateur introuvable." }, 404);
      }
      const targetId = Number(targetUser[0].id);
      let viewerId: number | null = null;
      try {
        const token = extractToken(c.req.raw);
        if (token) {
          const payload = await verifyToken(token);
          viewerId = Number(payload.sub || (payload as any).id) || null;
        }
      } catch {}
      // Pas d'auto-comptage
      if (viewerId && viewerId === targetId) {
        return c.json({ counted: false, success: true });
      }
      if (viewerId && !rateLimit(`pv:${viewerId}:${targetId}`, 1, 60_000)) {
        return c.json({ counted: false, success: true });
      }
      const body = await c.req.json().catch(() => ({}) as any);
      const source = String(body?.source || "profile")
        .toLowerCase()
        .slice(0, 20);
      // Anti-spam : 1 visite / viewer / 24h (anonymes toujours comptés, dédoublonnés côté client)
      if (viewerId) {
        const recent =
          await sql`SELECT 1 FROM profile_views WHERE profile_user_id = ${targetId} AND viewer_id = ${viewerId} AND created_at >= NOW() - INTERVAL '24 hours' LIMIT 1`;
        if (recent.length > 0) return c.json({ counted: false, success: true });
      }
      await sql`INSERT INTO profile_views (profile_user_id, viewer_id, source) VALUES (${targetId}, ${viewerId}, ${source})`;
      return c.json({ counted: true, success: true });
    } catch (err: any) {
      console.warn("[Profile View Error]:", err);
      return c.json({ success: false });
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/profiles/:username/view",
      "/vibe/profiles/:username/view",
      "/v1/profiles/:username/view",
    ],
    handleTrackProfileView
  );

  const handleProfileViewsStats = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);
      const periodParam = String(c.req.query("period") || "30d").toLowerCase();
      const periodDays =
        periodParam === "7d"
          ? 7
          : periodParam === "90d"
            ? 90
            : periodParam === "12m"
              ? 365
              : 30;
      const sinceIso = new Date(
        Date.now() - periodDays * 86_400_000
      ).toISOString();
      await ensureProfileViewsTable();
      const sql = getDb();
      const total =
        await sql`SELECT COUNT(*) AS n FROM profile_views WHERE profile_user_id = ${userId} AND created_at >= ${sinceIso}::timestamptz`;
      const rows =
        await sql`SELECT created_at::date AS day, COUNT(*) AS n FROM profile_views WHERE profile_user_id = ${userId} AND created_at >= ${sinceIso}::timestamptz GROUP BY created_at::date ORDER BY day ASC`;
      const byDay = new Map<string, number>();
      for (const r of rows as any[]) {
        byDay.set(String(r.day).slice(0, 10), Number(r.n || 0));
      }
      const series: Array<{ day: string; views: number }> = [];
      for (let i = periodDays - 1; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86_400_000)
          .toISOString()
          .slice(0, 10);
        series.push({ day: d, views: byDay.get(d) || 0 });
      }
      return c.json({
        period: periodParam,
        series,
        total: Number((total[0] as any)?.n || 0),
      });
    } catch {
      return c.json({ error: "Erreur visites profil." }, 500);
    }
  };

  registerMulti(
    "get",
    [
      "/api/vibe/users/me/profile-views",
      "/vibe/users/me/profile-views",
      "/v1/users/me/profile-views",
    ],
    handleProfileViewsStats
  );
}

