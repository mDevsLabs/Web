// @ts-nocheck
// ---------------------------------------------------------------------------
// PORTAGE HÔTE — copie adaptée de realtime.ts (backend Val Town).
// Transformations : imports .ts sans extension, npm:hono -> hono,
// Deno.env -> process.env, KV SQLite remplacé par un stub (config.ts).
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
import { getRedisClient, subscribeRedisChannel } from "@/lib/cache/redis-client";
import { extractToken, getDb, verifyToken } from "./config";
import { createRegisterMulti } from "./vibe-common";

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
 *   - < 30 s : 1 s
 *   - 30 s à 2 min : 5 s
 *   - >= 2 min : 15 s
 */
export function computeRealtimePollDelayMs(idleDurationMs: number): number {
  if (idleDurationMs < 30_000) {
    return 1000;
  }
  if (idleDurationMs < 120_000) {
    return 5000;
  }
  return 15_000;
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
const MAX_STREAM_DURATION_MS = 300_000; // 5 minutes avant fermeture propre
const REDIS_CONN_TTL_SECONDS = 360;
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
    const token = extractToken(c.req.raw) || c.req.query("token") || "";
    if (!token) return c.json({ error: "Non authentifié." }, 401);

    let userId: number;
    try {
      const payload = await verifyToken(token);
      userId = Number(payload.sub || (payload as any).id);
      if (!userId || Number.isNaN(userId)) throw new Error("no user");
    } catch {
      return c.json({ error: "Token invalide." }, 401);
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
    let notifCursor = new Date(Date.now() - 3000).toISOString();
    let lastEventId = 0;

    return streamSSE(c, async (sse: any) => {
      let aborted = false;
      const streamStartedAt = Date.now();
      let lastEventAt = streamStartedAt;
      let lastNotifPollAt = 0;
      let lastUnreadPollAt = streamStartedAt;
      let lastHeartbeatAt = streamStartedAt;
      let unsubscribeTyping: () => Promise<void> = async () => {};

      sse.onAbort(() => {
        aborted = true;
      });

      const pushUnreadCounts = async () => {
        try {
          const counts = await sql`
            SELECT
              (SELECT COUNT(*) FROM notifications WHERE recipient_id = ${userId} AND is_read = FALSE) AS unread_notifications,
              (
                (SELECT COUNT(*) FROM direct_messages WHERE recipient_id = ${userId} AND is_read = FALSE) +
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
          await sse.sleep(Math.min(delayMs, Math.max(250, remainingMs)));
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

          try {
            // 1. Événements transitoires poussés (dm_message, post_stats, etc.)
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
              });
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
        await unsubscribeTyping().catch(() => {});
        await releaseConnectionSlot(key, slot.viaRedis);
      }
    });
  };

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

  // Indicateur de frappe : diffusé uniquement par Redis pub/sub (aucune écriture DB).
  const handleTyping = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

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
        const memberRows = await sql`
          SELECT user_id FROM dm_group_members WHERE conversation_id = ${groupId}::uuid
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
