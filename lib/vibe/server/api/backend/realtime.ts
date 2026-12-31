// @ts-nocheck
// ---------------------------------------------------------------------------
// BACKEND VIBE HÔTE — exécuté côté serveur Next.js (`local-app.ts`).
// Optimisations Neon CU-hours : backoff adaptatif, fermeture à 5 min,
// purge throttlée 1×/min, dm_typing et limite connexions via Redis, zéro DDL.
// ---------------------------------------------------------------------------
/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — REALTIME (realtime.ts)
 * Server-Sent Events : notifications, messages, indicateur de frappe et stats
 * de posts poussés en direct.
 * ============================================================================
 */

import type { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { SignJWT, jwtVerify } from "jose";
import { getRedisClient, subscribeRedisChannel } from "@/lib/cache/redis-client";
import {
  extractToken,
  getDb,
  getJwtSecret,
  rateLimitShared,
  verifyToken,
} from "./config";
import { createRegisterMulti } from "./vibe-common";

// ─────────────────────────────────────────────
// Jeton SSE éphémère
// ─────────────────────────────────────────────
//
// `EventSource` ne peut pas envoyer d'en-tête `Authorization` : accepter le
// JWT de session en query string l'expose dans les journaux d'accès, l'URL et
// l'en-tête `Referer`. Le flux n'accepte donc que l'en-tête habituel ou un
// jeton dédié, 60 s, à usage unique, émis par `POST /v1/realtime/token`.
const SSE_TOKEN_TTL_SECONDS = 60;
const SSE_TOKEN_TYPE = "sse_stream";
const SSE_TOKEN_KEY_PREFIX = "sse:stream:token:";

// Repli par isolate quand Redis est absent : le jeton reste à usage unique et
// expire après 60 s, borné en taille et purgé à chaque ajout (BUG-76).
const MEMORY_SSE_TOKENS_MAX = 5_000;
const memorySseTokens = new Map<string, number>();

async function storeSseJti(jti: string, expiresAt: number): Promise<void> {
  try {
    const redis = await getRedisClient();
    if (redis?.isReady) {
      await redis.set(
        `${SSE_TOKEN_KEY_PREFIX}${jti}`,
        "1",
        "PX",
        SSE_TOKEN_TTL_SECONDS * 1000
      );
      return;
    }
  } catch {
    // Repli mémoire ci-dessous.
  }
  const now = Date.now();
  if (memorySseTokens.size >= MEMORY_SSE_TOKENS_MAX) {
    for (const [k, exp] of memorySseTokens) {
      if (exp <= now) {
        memorySseTokens.delete(k);
      }
    }
    if (memorySseTokens.size >= MEMORY_SSE_TOKENS_MAX) {
      const oldest = memorySseTokens.keys().next().value;
      if (oldest !== undefined) memorySseTokens.delete(oldest);
    }
  }
  memorySseTokens.set(jti, expiresAt);
}

async function consumeSseJti(jti: string): Promise<boolean> {
  try {
    const redis = await getRedisClient();
    if (redis?.isReady) {
      const removed = await redis.del(`${SSE_TOKEN_KEY_PREFIX}${jti}`);
      return removed === 1;
    }
  } catch {
    // Repli mémoire ci-dessous.
  }
  const expiresAt = memorySseTokens.get(jti);
  memorySseTokens.delete(jti);
  return expiresAt !== undefined && expiresAt > Date.now();
}

export async function issueSseStreamToken(
  userId: string
): Promise<string | null> {
  const allowed = await rateLimitShared(`sse-token:${userId}`, 20, 60_000);
  if (!allowed) return null;

  const jti = crypto.randomUUID();
  await storeSseJti(jti, Date.now() + SSE_TOKEN_TTL_SECONDS * 1000);

  return await new SignJWT({ typ: SSE_TOKEN_TYPE })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${SSE_TOKEN_TTL_SECONDS}s`)
    .sign(getJwtSecret());
}

export async function consumeSseStreamToken(
  token: string
): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ["HS256"],
      requiredClaims: ["exp", "iat"],
    });
    if (
      payload.typ !== SSE_TOKEN_TYPE ||
      typeof payload.sub !== "string" ||
      typeof payload.jti !== "string"
    ) {
      return null;
    }
    // Le jeton SSE ne vaut que 60 s. Vérifier la signature ne suffit pas : un
    // jeton signé avec un TTL plus long (ou sans TTL, donc retombé sur la
    // valeur par défaut du signataire) ne doit jamais ouvrir le flux.
    const issuedAt = Number(payload.iat);
    const expiresAt = Number(payload.exp);
    if (
      !Number.isFinite(issuedAt) ||
      !Number.isFinite(expiresAt) ||
      expiresAt <= issuedAt ||
      expiresAt - issuedAt > SSE_TOKEN_TTL_SECONDS
    ) {
      return null;
    }
    const consumed = await consumeSseJti(payload.jti);
    return consumed ? payload.sub : null;
  } catch {
    return null;
  }
}

const PURGE_INTERVAL_MS = 60_000;
let lastPurgeAt = 0;

/**
 * Retourne vrai au plus une fois par minute et par instance afin d'éviter un
 * `DELETE FROM realtime_events` à chaque événement poussé.
 */
export function shouldRunRealtimePurge(nowMs: number = Date.now()): boolean {
  if (nowMs - lastPurgeAt < PURGE_INTERVAL_MS) {
    return false;
  }
  lastPurgeAt = nowMs;
  return true;
}

export function resetRealtimePurgeForTests(): void {
  lastPurgeAt = 0;
}

/**
 * Calcule l'intervalle d'interrogation SSE selon le temps écoulé sans
 * événement :
 *   - < 30 s : 3 s
 *   - 30 s à 2 min : 8 s
 *   - >= 2 min : 20 s
 */
export function computeRealtimePollDelayMs(idleDurationMs: number): number {
  if (idleDurationMs < 30_000) {
    return 3000;
  }
  if (idleDurationMs < 120_000) {
    return 8000;
  }
  return 20_000;
}

const typingChannel = (userId: number | string) => `vibe:typing:${userId}`;
const connectionCounterKey = (userId: string) => `vibe:sse:conn:${userId}`;

/**
 * Pousse un événement temps réel vers un utilisateur (consommé par son flux SSE).
 * Les événements `dm_typing` ne touchent jamais Postgres : ils transitent
 * uniquement par Redis pub/sub (ignorés si Redis n'est pas configuré).
 */
export async function pushRealtimeEvent(
  userId: number | string | null | undefined,
  type: string,
  payload: unknown
) {
  const target = Number(userId);
  if (!target || Number.isNaN(target)) return;

  if (type === "dm_typing") {
    try {
      const redis = await getRedisClient();
      if (redis) {
        await redis.publish(
          typingChannel(target),
          JSON.stringify(payload ?? {})
        );
      }
    } catch (err) {
      console.warn(
        "[realtime] dm_typing publish failed:",
        err instanceof Error ? err.message : String(err)
      );
    }
    return;
  }

  try {
    const sql = getDb();
    await sql`
      INSERT INTO realtime_events (user_id, type, payload)
      VALUES (${target}, ${type}, ${JSON.stringify(payload || {})}::jsonb)
    `;
    // Purge opportuniste bornée à une exécution par minute et par instance.
    if (shouldRunRealtimePurge(Date.now())) {
      await sql`DELETE FROM realtime_events WHERE created_at < NOW() - INTERVAL '2 minutes'`.catch(
        () => {}
      );
    }
  } catch (err) {
    console.warn(
      "[realtime] pushRealtimeEvent failed:",
      err instanceof Error ? err.message : String(err)
    );
  }
}

// ─────────────────────────────────────────────
// Limiteur de connexions simultanées par utilisateur
// (Redis multi-instances avec TTL, repli mémoire si Redis absent)
// ─────────────────────────────────────────────
const openConnections = new Map<string, number>();

const MAX_CONNECTIONS_PER_USER = 6;
// Marge nette sous maxDuration (120 s) pour limiter la durée d'occupation
// Fluid Compute et éviter les flux orphelins prolongés.
const MAX_STREAM_DURATION_MS = 55_000;
const REDIS_CONN_TTL_SECONDS = 90;
const HEARTBEAT_INTERVAL_MS = 15_000;
const UNREAD_INTERVAL_MS = 30_000;
const NOTIF_MIN_INTERVAL_MS = 2_000;

async function acquireConnectionSlot(
  userKey: string
): Promise<{ allowed: boolean; viaRedis: boolean }> {
  const redis = await getRedisClient();
  if (redis) {
    try {
      const redisKey = connectionCounterKey(userKey);
      const next = await redis.incr(redisKey);
      await redis.expire(redisKey, REDIS_CONN_TTL_SECONDS);
      if (next > MAX_CONNECTIONS_PER_USER) {
        await redis.decr(redisKey).catch(() => {});
        return { allowed: false, viaRedis: true };
      }
      return { allowed: true, viaRedis: true };
    } catch {
      // Repli mémoire ci-dessous si Redis échoue ponctuellement
    }
  }

  const current = openConnections.get(userKey) || 0;
  if (current >= MAX_CONNECTIONS_PER_USER) {
    return { allowed: false, viaRedis: false };
  }
  openConnections.set(userKey, current + 1);
  return { allowed: true, viaRedis: false };
}

async function releaseConnectionSlot(
  userKey: string,
  viaRedis: boolean
): Promise<void> {
  if (viaRedis) {
    const redis = await getRedisClient();
    if (redis) {
      try {
        const redisKey = connectionCounterKey(userKey);
        const next = await redis.decr(redisKey);
        if (next <= 0) {
          await redis.del(redisKey);
        }
        return;
      } catch {
        // Ignore
      }
    }
  }
  openConnections.set(
    userKey,
    Math.max(0, (openConnections.get(userKey) || 1) - 1)
  );
}

export function registerRealtimeRoutes(app: Hono) {
  const registerMulti = createRegisterMulti(app);
  const handleStream = async (c: any) => {
    const headerToken = extractToken(c.req.raw);
    const queryToken = c.req.query("token") || "";

    let userId: number;
    if (queryToken) {
      // En query, SEUL un jeton SSE éphémère est accepté. Un JWT de session
      // classique est refusé : il ne doit jamais transiter par une URL.
      const subject = await consumeSseStreamToken(queryToken);
      userId = Number(subject);
      if (!subject || !userId || Number.isNaN(userId)) {
        return c.json({ error: "Jeton SSE invalide ou expiré." }, 401);
      }
    } else if (headerToken) {
      try {
        const payload = await verifyToken(headerToken);
        userId = Number(payload.sub || (payload as any).id);
        if (!userId || Number.isNaN(userId)) throw new Error("no user");
      } catch {
        return c.json({ error: "Token invalide." }, 401);
      }
    } else {
      return c.json({ error: "Non authentifié." }, 401);
    }

    const key = String(userId);
    const slot = await acquireConnectionSlot(key);
    if (!slot.allowed) {
      return c.json(
        { error: "Trop de connexions temps réel pour ce compte." },
        429
      );
    }

    const sql = getDb();

    const seenNotificationIds = new Set<string>();
    // BUG-38 : curseurs initialisés à `now` et au dernier `id` courant (ou
    // `Last-Event-ID` fourni à la reconnexion) pour éviter le rejeu et le
    // blocage au-delà de 50 événements.
    let notifCursor = new Date().toISOString();
    const rawLastEventId = Number(c.req.header("Last-Event-ID") ?? "");
    let lastEventId =
      Number.isSafeInteger(rawLastEventId) && rawLastEventId > 0
        ? rawLastEventId
        : 0;
    if (lastEventId === 0) {
      try {
        const maxRows = await sql`
          SELECT COALESCE(MAX(id), 0)::bigint AS max_id
          FROM realtime_events
          WHERE user_id = ${userId}
        `;
        lastEventId = Number(maxRows[0]?.max_id ?? 0);
      } catch (initErr) {
        console.warn(
          "[realtime] Lecture max(id) impossible:",
          initErr instanceof Error ? initErr.message : initErr
        );
      }
    }

    return streamSSE(c, async (sse: any) => {
      let aborted = Boolean(c.req.raw?.signal?.aborted);
      const streamStartedAt = Date.now();
      let lastEventAt = streamStartedAt;
      let lastNotifPollAt = 0;
      let lastUnreadPollAt = streamStartedAt;
      let lastHeartbeatAt = streamStartedAt;
      let unsubscribeTyping: () => Promise<void> = async () => {};
      let wakeSleep: (() => void) | null = null;

      const markAborted = () => {
        aborted = true;
        wakeSleep?.();
      };

      sse.onAbort(markAborted);
      const reqSignal: AbortSignal | undefined = c.req.raw?.signal;
      if (reqSignal) {
        if (reqSignal.aborted) {
          aborted = true;
        } else {
          reqSignal.addEventListener("abort", markAborted, { once: true });
        }
      }

      const sleepInterruptible = (ms: number) =>
        aborted
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              const timer = setTimeout(() => {
                wakeSleep = null;
                resolve();
              }, ms);
              wakeSleep = () => {
                clearTimeout(timer);
                wakeSleep = null;
                resolve();
              };
            });

      const pushUnreadCounts = async () => {
        try {
          const counts = await sql`
            SELECT
              (SELECT COUNT(*) FROM notifications WHERE recipient_id = ${userId} AND is_read = FALSE) AS unread_notifications,
              (
                (SELECT COUNT(*) FROM direct_messages m
                  WHERE m.recipient_id = ${userId} AND m.is_read = FALSE
                    AND NOT EXISTS (
                      SELECT 1 FROM dm_conv_meta meta
                      WHERE meta.user_id = ${userId}
                        AND meta.partner_id = m.sender_id
                        AND meta.deleted_before IS NOT NULL
                        AND m.created_at <= meta.deleted_before
                    )) +
                (SELECT COUNT(*) FROM direct_messages m
                  JOIN dm_group_members gm ON gm.conversation_id = m.conversation_id AND gm.user_id = ${userId}
                  WHERE m.sender_id <> ${userId}
                    AND NOT COALESCE((m.read_by ? ${userId}::text), FALSE))
              ) AS unread_messages
          `;
          await sse.writeSSE({
            data: JSON.stringify({
              unread_messages: Number(counts[0]?.unread_messages || 0),
              unread_notifications: Number(
                counts[0]?.unread_notifications || 0
              ),
            }),
            event: "unread_counts",
          });
        } catch {}
      };

      try {
        unsubscribeTyping = await subscribeRedisChannel(
          typingChannel(userId),
          (rawMessage) => {
            if (aborted) {
              return;
            }
            lastEventAt = Date.now();
            void sse
              .writeSSE({
                data: rawMessage,
                event: "dm_typing",
              })
              .catch(() => {
                aborted = true;
              });
          }
        );

        try {
          await sse.writeSSE({
            data: JSON.stringify({
              at: new Date().toISOString(),
              user_id: userId,
            }),
            event: "connected",
          });
          await pushUnreadCounts();
        } catch {
          aborted = true;
        }

        while (!aborted) {
          const elapsedMs = Date.now() - streamStartedAt;
          if (elapsedMs >= MAX_STREAM_DURATION_MS) {
            await sse
              .writeSSE({
                data: JSON.stringify({ reason: "max_duration" }),
                event: "stream_end",
              })
              .catch(() => {});
            break;
          }

          const delayMs = computeRealtimePollDelayMs(Date.now() - lastEventAt);
          const remainingMs = MAX_STREAM_DURATION_MS - elapsedMs;
          await sleepInterruptible(Math.min(delayMs, Math.max(250, remainingMs)));
          if (aborted) break;

          const now = Date.now();
          if (now - streamStartedAt >= MAX_STREAM_DURATION_MS) {
            await sse
              .writeSSE({
                data: JSON.stringify({ reason: "max_duration" }),
                event: "stream_end",
              })
              .catch(() => {});
            break;
          }

          // Requête SQL unique (`vibe_realtime_poll`, migration 0159) : regroupe
          // événements, notifications et compteurs en un seul aller-retour.
          let usedUnifiedPoll = false;
          try {
            const unifiedRows = await sql`
              SELECT vibe_realtime_poll(
                ${userId}::bigint,
                ${lastEventId}::bigint,
                ${notifCursor}::timestamptz
              ) AS payload
            `;
            const unified = unifiedRows?.[0]?.payload;
            if (unified && typeof unified === "object") {
              usedUnifiedPoll = true;
              const events = Array.isArray(unified.events)
                ? unified.events
                : [];
              for (const ev of events) {
                lastEventId = Number(ev.id);
                lastEventAt = Date.now();
                await sse.writeSSE({
                  data: JSON.stringify(ev.payload ?? {}),
                  event: ev.type,
                  id: String(ev.id),
                });
              }

              const notifs = Array.isArray(unified.notifications)
                ? unified.notifications
                : [];
              let maxNotifAt: string | null = null;
              for (const n of notifs) {
                if (seenNotificationIds.has(String(n.id))) continue;
                seenNotificationIds.add(String(n.id));
                if (!maxNotifAt || String(n.created_at) > maxNotifAt) {
                  maxNotifAt = String(n.created_at);
                }
                lastEventAt = Date.now();
                await sse.writeSSE({
                  data: JSON.stringify(n),
                  event: "notification",
                });
              }
              if (maxNotifAt) notifCursor = maxNotifAt;

              if (
                unified.unread_counts &&
                now - lastUnreadPollAt >= UNREAD_INTERVAL_MS
              ) {
                lastUnreadPollAt = now;
                await sse.writeSSE({
                  data: JSON.stringify({
                    unread_messages: Number(
                      unified.unread_counts.unread_messages || 0
                    ),
                    unread_notifications: Number(
                      unified.unread_counts.unread_notifications || 0
                    ),
                  }),
                  event: "unread_counts",
                });
              }
            }
          } catch {
            // Repli transparent vers les requêtes unitaires si la fonction SQL
            // `vibe_realtime_poll` n'est pas encore disponible.
          }

          if (!usedUnifiedPoll) {
            try {
              // 1. Événements transitoires poussés (paginés par curseur id, BUG-38)
              while (!aborted) {
                const events = await sql`
                  SELECT id, type, payload FROM realtime_events
                  WHERE user_id = ${userId} AND id > ${lastEventId}
                  ORDER BY id ASC LIMIT 50
                `;
                for (const ev of events) {
                  lastEventId = Number(ev.id);
                  lastEventAt = Date.now();
                  await sse.writeSSE({
                    data: JSON.stringify(ev.payload ?? {}),
                    event: ev.type,
                    id: String(ev.id),
                  });
                }
                if (events.length < 50) break;
              }
            } catch (pollErr) {
              console.warn(
                "[realtime] events poll error:",
                pollErr instanceof Error ? pollErr.message : String(pollErr)
              );
            }

            // 2. Nouvelles notifications (intervalle minimal 2 s, suit le backoff)
            if (now - lastNotifPollAt >= NOTIF_MIN_INTERVAL_MS) {
              lastNotifPollAt = now;
              try {
                const notifs = await sql`
                  SELECT n.id, n.type, n.post_id, n.comment_id, n.message, n.is_read, n.created_at,
                         a.username AS actor_username, p.display_name AS actor_display_name, p.avatar_url AS actor_avatar_url
                  FROM notifications n
                  LEFT JOIN users a ON a.id = n.actor_id
                  LEFT JOIN profiles p ON p.user_id = n.actor_id
                  WHERE n.recipient_id = ${userId} AND n.created_at > ${notifCursor}
                  ORDER BY n.created_at ASC LIMIT 20
                `;
                let maxNotifAt: string | null = null;
                for (const n of notifs) {
                  if (seenNotificationIds.has(String(n.id))) continue;
                  seenNotificationIds.add(String(n.id));
                  if (!maxNotifAt || String(n.created_at) > maxNotifAt) {
                    maxNotifAt = String(n.created_at);
                  }
                  lastEventAt = Date.now();
                  await sse.writeSSE({
                    data: JSON.stringify(n),
                    event: "notification",
                  });
                }
                if (maxNotifAt) notifCursor = maxNotifAt;
              } catch (notifErr) {
                console.warn(
                  "[realtime] notifications poll error:",
                  notifErr instanceof Error ? notifErr.message : String(notifErr)
                );
              }
            }

            // 3. Rattrapage périodique des badges (toutes les 30 s)
            if (now - lastUnreadPollAt >= UNREAD_INTERVAL_MS) {
              lastUnreadPollAt = now;
              await pushUnreadCounts();
            }
          }

          // 4. Heartbeat (keep-alive proxies)
          if (now - lastHeartbeatAt >= HEARTBEAT_INTERVAL_MS) {
            lastHeartbeatAt = now;
            try {
              await sse.writeSSE({ data: String(Date.now()), event: "ping" });
            } catch {
              break;
            }
          }
        }
      } finally {
        reqSignal?.removeEventListener("abort", markAborted);
        await unsubscribeTyping().catch(() => {});
        await releaseConnectionSlot(key, slot.viaRedis);
      }
    });
  };

  // POST /v1/realtime/token — jeton SSE éphémère (60 s, usage unique) pour un
  // client `EventSource` authentifié par en-tête.
  const handleSseToken = async (c: any) => {
    const token = extractToken(c.req.raw);
    if (!token) {
      return c.json({ error: "Non authentifié." }, 401);
    }
    let userId = "";
    try {
      const payload = await verifyToken(token);
      userId = String(payload.sub || (payload as any).id || "");
    } catch {
      return c.json({ error: "Token invalide." }, 401);
    }
    if (!userId) {
      return c.json({ error: "Non authentifié." }, 401);
    }
    const sseToken = await issueSseStreamToken(userId);
    if (!sseToken) {
      return c.json({ error: "Trop de demandes de jeton SSE." }, 429);
    }
    return c.json({ expires_in: SSE_TOKEN_TTL_SECONDS, token: sseToken });
  };

  app.post("/v1/realtime/token", handleSseToken);
  app.post("/api/vibe/realtime/token", handleSseToken);
  app.post("/realtime/token", handleSseToken);

  registerMulti(
    "get",
    [
      "/api/vibe/realtime/stream",
      "/vibe/realtime/stream",
      "/v1/realtime/stream",
      "/realtime/stream",
    ],
    handleStream
  );

  // GET /v1/realtime/poll — Polling adaptatif ultra-court (1 requête SQL
  // `vibe_realtime_poll`) remplaçant les connexions SSE longues de 55 s afin
  // d'éliminer l'occupation Fluid Compute active/mémoire par onglet ouvert.
  const handlePoll = async (c: any) => {
    const token = extractToken(c.req.raw);
    if (!token) {
      return c.json({ error: "Non authentifié." }, 401);
    }
    let userId: number;
    try {
      const payload = await verifyToken(token);
      userId = Number(payload.sub || (payload as any).id);
      if (!userId || Number.isNaN(userId)) {
        return c.json({ error: "Token invalide." }, 401);
      }
    } catch {
      return c.json({ error: "Token invalide." }, 401);
    }

    const rawLastEventId = Number(c.req.query("last_event_id") || 0);
    const lastEventId =
      Number.isFinite(rawLastEventId) && rawLastEventId > 0
        ? Math.floor(rawLastEventId)
        : 0;
    const rawNotifSince = (c.req.query("notif_since") || "").trim();
    const notifSince =
      rawNotifSince && !Number.isNaN(Date.parse(rawNotifSince))
        ? new Date(rawNotifSince).toISOString()
        : null;

    const sql = getDb();
    try {
      const rows = await sql`
        SELECT vibe_realtime_poll(
          ${userId}::bigint,
          ${lastEventId}::bigint,
          ${notifSince}::timestamptz
        ) AS payload
      `;
      const payload = rows?.[0]?.payload;
      if (payload && typeof payload === "object") {
        return c.json(payload);
      }
    } catch {
      // Repli transparent vers les requêtes parallèles si la fonction SQL
      // `vibe_realtime_poll` n'est pas encore déployée.
    }

    try {
      const fallbackSince =
        notifSince ?? new Date(Date.now() - 30_000).toISOString();
      const [events, notifications, counts] = await Promise.all([
        sql`
          SELECT id, type, payload FROM realtime_events
          WHERE user_id = ${userId} AND id > ${lastEventId}
          ORDER BY id ASC LIMIT 50
        `.catch(() => []),
        sql`
          SELECT n.id, n.type, n.post_id, n.comment_id, n.message, n.is_read, n.created_at,
                 a.username AS actor_username, p.display_name AS actor_display_name, p.avatar_url AS actor_avatar_url
          FROM notifications n
          LEFT JOIN users a ON a.id = n.actor_id
          LEFT JOIN profiles p ON p.user_id = n.actor_id
          WHERE n.recipient_id = ${userId} AND n.created_at > ${fallbackSince}
          ORDER BY n.created_at ASC LIMIT 20
        `.catch(() => []),
        sql`
          SELECT
            (SELECT COUNT(*) FROM notifications WHERE recipient_id = ${userId} AND is_read = FALSE) AS unread_notifications,
            (
              (SELECT COUNT(*) FROM direct_messages m
                WHERE m.recipient_id = ${userId} AND m.is_read = FALSE
                  AND NOT EXISTS (
                    SELECT 1 FROM dm_conv_meta meta
                    WHERE meta.user_id = ${userId}
                      AND meta.partner_id = m.sender_id
                      AND meta.deleted_before IS NOT NULL
                      AND m.created_at <= meta.deleted_before
                  )) +
              (SELECT COUNT(*) FROM direct_messages m
                JOIN dm_group_members gm ON gm.conversation_id = m.conversation_id AND gm.user_id = ${userId}
                WHERE m.sender_id <> ${userId}
                  AND NOT COALESCE((m.read_by ? ${userId}::text), FALSE))
            ) AS unread_messages
        `.catch(() => [{ unread_messages: 0, unread_notifications: 0 }]),
      ]);

      return c.json({
        events,
        notifications,
        server_time: new Date().toISOString(),
        unread_counts: {
          unread_messages: Number(counts[0]?.unread_messages || 0),
          unread_notifications: Number(counts[0]?.unread_notifications || 0),
        },
      });
    } catch (err: any) {
      return c.json(
        { error: err?.message || "Erreur synchronisation temps réel." },
        500
      );
    }
  };

  registerMulti(
    "get",
    [
      "/api/vibe/realtime/poll",
      "/vibe/realtime/poll",
      "/v1/realtime/poll",
      "/realtime/poll",
    ],
    handlePoll
  );

  // Indicateur de frappe : diffusé uniquement par Redis pub/sub (aucune écriture DB).
  const handleTyping = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);
      if (!userId || Number.isNaN(userId)) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      // Fréquence : le client émet au plus toutes les 2,5 s ; ce seau borne un
      // client modifié qui martèlerait le flux d'un tiers.
      if (!(await rateLimitShared(`typing:${userId}`, 60, 60_000))) {
        return c.json({ error: "Trop d'événements de frappe." }, 429);
      }

      // Si Redis n'est pas configuré, on ignore immédiatement sans réveiller Neon.
      if (!process.env.REDIS_URL?.trim()) {
        return c.json({ success: true });
      }

      const body = await c.req.json().catch(() => ({}) as any);
      const partnerId = Number(body?.partner_id);
      const typing = body?.typing !== false;
      const rawConv =
        typeof body?.conversation_id === "string" ? body.conversation_id : "";
      const isGroup = rawConv.startsWith("group:");
      const groupId = isGroup ? rawConv.slice(6) : null;

      const sql = getDb();
      let actor: any = {};
      try {
        const rows = await sql`
          SELECT u.username, p.display_name
          FROM users u LEFT JOIN profiles p ON p.user_id = u.id
          WHERE u.id = ${userId} LIMIT 1
        `;
        actor = rows[0] || {};
      } catch {}

      // ── Groupe : diffusion à tous les membres sauf l'émetteur ──
      if (isGroup && groupId) {
        if (
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            groupId
          )
        ) {
          return c.json({ error: "Conversation introuvable." }, 404);
        }
        // L'émetteur doit être MEMBRE du groupe : sans ce contrôle, n'importe
        // quel compte connaissant un UUID diffusait vers tous les participants.
        const membership = await sql`
          SELECT 1 FROM dm_group_members
          WHERE conversation_id = ${groupId}::uuid AND user_id = ${userId}
          LIMIT 1
        `;
        if (membership.length === 0) {
          return c.json({ error: "Conversation introuvable." }, 403);
        }
        // Destinataires filtrés : un bloqueur (dans un sens ou l'autre) ne
        // reçoit pas non plus l'indicateur de frappe.
        const memberRows = await sql`
          SELECT m.user_id FROM dm_group_members m
          WHERE m.conversation_id = ${groupId}::uuid
            AND NOT EXISTS (
              SELECT 1 FROM blocked_users b
              WHERE (b.user_id = ${userId} AND b.blocked_user_id = m.user_id)
                 OR (b.user_id = m.user_id AND b.blocked_user_id = ${userId})
            )
        `;
        const recipients = memberRows
          .map((r: any) => Number(r.user_id))
          .filter((id: number) => id && id !== userId);
        for (const rid of recipients) {
          await pushRealtimeEvent(rid, "dm_typing", {
            conversation_id: rawConv,
            display_name: actor.display_name || null,
            typing,
            user_id: userId,
            username: actor.username || null,
          });
        }
        return c.json({ success: true });
      }

      // ── 1-à-1 : partenaire unique ──
      if (!partnerId || Number.isNaN(partnerId) || partnerId === userId) {
        return c.json({ error: "Partenaire requis." }, 400);
      }

      // Un blocage, dans un sens ou l'autre, interdit l'événement : sinon un
      // compte bloqué continuerait à « voir » son bloqueur écrire.
      const blocked = await sql`
        SELECT 1 FROM blocked_users
        WHERE (user_id = ${userId} AND blocked_user_id = ${partnerId})
           OR (user_id = ${partnerId} AND blocked_user_id = ${userId})
        LIMIT 1
      `;
      if (blocked.length > 0) {
        return c.json({ error: "Conversation non autorisée." }, 403);
      }

      // Les préférences de réception du partenaire s'appliquent aussi à
      // l'indicateur de frappe : DM désactivés ou « abonnements seulement »
      // ferment le canal, exactement comme pour l'envoi d'un message.
      let partnerSettings: any[] = [];
      try {
        partnerSettings = await sql`
          SELECT allow_dms, dms_enabled FROM user_settings
          WHERE user_id = ${partnerId} LIMIT 1
        `;
      } catch {}
      if (partnerSettings.length > 0) {
        const policy = partnerSettings[0].allow_dms || "everyone";
        if (partnerSettings[0].dms_enabled === false || policy === "nobody") {
          return c.json({ error: "Conversation non autorisée." }, 403);
        }
        if (policy === "following") {
          const follows = await sql`
            SELECT 1 FROM follows
            WHERE follower_id = ${partnerId} AND following_id = ${userId}
            LIMIT 1
          `;
          if (follows.length === 0) {
            return c.json({ error: "Conversation non autorisée." }, 403);
          }
        }
      }

      await pushRealtimeEvent(partnerId, "dm_typing", {
        display_name: actor.display_name || null,
        partner_id: partnerId,
        typing,
        user_id: userId,
        username: actor.username || null,
      });

      return c.json({ success: true });
    } catch (err: any) {
      return c.json(
        { error: err?.message || "Erreur indicateur de frappe." },
        500
      );
    }
  };

  registerMulti(
    "post",
    ["/api/vibe/dms/typing", "/vibe/dms/typing", "/v1/dms/typing"],
    handleTyping
  );
}
