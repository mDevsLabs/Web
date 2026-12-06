/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — REALTIME (realtime.ts)
 * Server-Sent Events : notifications, messages, indicateur de frappe et stats
 * de posts poussés en direct.
 * ============================================================================
 */

import { streamSSE } from "npm:hono/streaming";
import type { Hono } from "npm:hono@4";
import { extractToken, getDb, verifyToken } from "./config.ts";
import { createRegisterMulti } from "./vibe-common.ts";

const PURGE_INTERVAL_MS = 60_000;
let lastPurgeAt = 0;

function computePollDelayMs(idleDurationMs: number): number {
  if (idleDurationMs < 30_000) return 1000;
  if (idleDurationMs < 120_000) return 5000;
  return 15_000;
}

/**
 * Pousse un événement temps réel vers un utilisateur (consommé par son flux SSE).
 * Les événements `dm_typing` ne sont plus persistés en base Postgres.
 */
export async function pushRealtimeEvent(
  userId: number | string | null | undefined,
  type: string,
  payload: any
) {
  const target = Number(userId);
  if (!target || Number.isNaN(target)) return;
  if (type === "dm_typing") return;

  try {
    const sql = getDb();
    await sql`
      INSERT INTO realtime_events (user_id, type, payload)
      VALUES (${target}, ${type}, ${JSON.stringify(payload || {})}::jsonb)
    `;
    const now = Date.now();
    if (now - lastPurgeAt >= PURGE_INTERVAL_MS) {
      lastPurgeAt = now;
      await sql`DELETE FROM realtime_events WHERE created_at < NOW() - INTERVAL '2 minutes'`.catch(
        () => {}
      );
    }
  } catch (err) {
    console.warn("[realtime] pushRealtimeEvent failed:", (err as any)?.message);
  }
}

// ─────────────────────────────────────────────
// Limiteur de connexions simultanées par utilisateur (best-effort par isolate)
// ─────────────────────────────────────────────
const openConnections = new Map<string, number>();

const MAX_CONNECTIONS_PER_USER = 2;
const MAX_STREAM_DURATION_MS = 300_000;
const HEARTBEAT_INTERVAL_MS = 15_000;
const UNREAD_INTERVAL_MS = 30_000;
const NOTIF_MIN_INTERVAL_MS = 2000;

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
    const current = openConnections.get(key) || 0;
    if (current >= MAX_CONNECTIONS_PER_USER) {
      return c.json(
        { error: "Trop de connexions temps réel pour ce compte." },
        429
      );
    }
    openConnections.set(key, current + 1);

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

          const delayMs = computePollDelayMs(Date.now() - lastEventAt);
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
              (pollErr as any)?.message
            );
          }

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
                (notifErr as any)?.message
              );
            }
          }

          if (now - lastUnreadPollAt >= UNREAD_INTERVAL_MS) {
            lastUnreadPollAt = now;
            await pushUnreadCounts();
          }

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
        openConnections.set(
          key,
          Math.max(0, (openConnections.get(key) || 1) - 1)
        );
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

  // Indicateur de frappe : ignoré sans écriture Postgres côté Val Town legacy.
  const handleTyping = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

      const body = await c.req.json().catch(() => ({}) as any);
      const partnerId = Number(body?.partner_id);
      if (!partnerId || Number.isNaN(partnerId) || partnerId === userId) {
        return c.json({ error: "Partenaire requis." }, 400);
      }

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
