/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — REALTIME (realtime.ts)
 * Server-Sent Events : notifications, messages, indicateur de frappe et stats
 * de posts poussés en direct.
 * ============================================================================
 */

import { streamSSE } from "npm:hono/streaming";
import type { Hono } from "npm:hono@4";
import { jwtVerify, SignJWT } from "npm:jose";
import {
  extractToken,
  getDb,
  getJwtSecret,
  initSQLite,
  rateLimitShared,
  sqlite,
  verifyToken,
} from "./config.ts";
import { createRegisterMulti } from "./vibe-common.ts";

// ─────────────────────────────────────────────
// Jeton SSE éphémère
// ─────────────────────────────────────────────
//
// `EventSource` ne peut pas envoyer d'en-tête `Authorization` : la version
// précédente acceptait donc le JWT de session (7 jours) en query string, où il
// finit dans les journaux d'accès, l'historique navigateur et l'en-tête
// `Referer`. Le flux n'accepte plus que :
//   • l'en-tête `Authorization` habituel, ou
//   • un jeton SSE DÉDIÉ, 60 s, à usage unique, émis par
//     `POST /v1/realtime/token` avec une session valide.
const SSE_TOKEN_TTL_SECONDS = 60;
const SSE_TOKEN_TYPE = "sse_stream";

async function ensureSseTokenTable(): Promise<void> {
  await initSQLite();
  await sqlite.execute(
    `CREATE TABLE IF NOT EXISTS sse_stream_tokens (
       jti TEXT PRIMARY KEY,
       expires_at INTEGER NOT NULL
     )`
  );
}

export async function issueSseStreamToken(
  userId: string
): Promise<string | null> {
  // Un JWT de session permet d'émettre des jetons à volonté : borner par
  // compte évite d'en faire une machine à créer des lignes SQLite.
  const allowed = await rateLimitShared(`sse-token:${userId}`, 20, 60_000);
  if (!allowed) return null;

  await ensureSseTokenTable();
  const jti = crypto.randomUUID();
  const now = Date.now();
  await sqlite.execute({
    args: [jti, now + SSE_TOKEN_TTL_SECONDS * 1000],
    sql: "INSERT INTO sse_stream_tokens (jti, expires_at) VALUES (?, ?)",
  });
  await sqlite.execute({
    args: [now],
    sql: "DELETE FROM sse_stream_tokens WHERE expires_at < ?",
  });

  return await new SignJWT({ typ: SSE_TOKEN_TYPE })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${SSE_TOKEN_TTL_SECONDS}s`)
    .sign(getJwtSecret());
}

/**
 * Consomme un jeton SSE. Le `DELETE … RETURNING` est atomique : deux flux
 * concurrents présentant le même jeton ne peuvent pas le consommer deux fois.
 */
export async function consumeSseStreamToken(
  token: string
): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ["HS256"],
    });
    if (
      payload.typ !== SSE_TOKEN_TYPE ||
      typeof payload.sub !== "string" ||
      typeof payload.jti !== "string"
    ) {
      return null;
    }
    await ensureSseTokenTable();
    const removed = await sqlite.execute({
      args: [payload.jti, Date.now()],
      sql: "DELETE FROM sse_stream_tokens WHERE jti = ? AND expires_at > ? RETURNING jti",
    });
    return removed.rows && removed.rows.length > 0 ? payload.sub : null;
  } catch {
    return null;
  }
}

const PURGE_INTERVAL_MS = 60_000;
let lastPurgeAt = 0;

function computePollDelayMs(idleDurationMs: number): number {
  if (idleDurationMs < 30_000) return 1000;
  if (idleDurationMs < 120_000) return 5000;
  return 15_000;
}

/**
 * Lit l'en-tête standard `Last-Event-ID`. Toute valeur absente, non numérique,
 * nulle ou démesurée est ignorée : la connexion repart alors du curseur
 * courant, jamais de zéro (ce qui rejouait les événements des 2 dernières
 * minutes à chaque reconnexion).
 */
export function parseLastEventId(
  value: string | null | undefined
): number | null {
  const raw = String(value ?? "").trim();
  if (!/^\d{1,15}$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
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
// Limiteur de connexions simultanées par utilisateur
// (Redis multi-instances avec TTL, repli mémoire si Redis est absent)
// ─────────────────────────────────────────────
// Un compteur uniquement local se contourne en répartissant les connexions
// sur plusieurs isolates. Redis partage la limite, et le TTL (réarmé à chaque
// heartbeat) purge les connexions mortes qu'aucun `finally` n'a libérées.
const openConnections = new Map<string, number>();

const MAX_CONNECTIONS_PER_USER = 2;
const MAX_STREAM_DURATION_MS = 300_000;
const HEARTBEAT_INTERVAL_MS = 15_000;
const UNREAD_INTERVAL_MS = 30_000;
const NOTIF_MIN_INTERVAL_MS = 2000;

const LIVE_CONNECTIONS_KEY_PREFIX = "vibe:sse:conn:";
const LIVE_CONNECTIONS_TTL_SECONDS = 360;
const REDIS_CONNECT_TIMEOUT_MS = 1500;
const REDIS_RETRY_COOLDOWN_MS = 30_000;

type RealtimeRedisClient = {
  decr: (key: string) => Promise<number>;
  del: (key: string) => Promise<number>;
  expire: (key: string, seconds: number) => Promise<unknown>;
  incr: (key: string) => Promise<number>;
  isReady?: boolean;
};

let realtimeRedisPromise: Promise<RealtimeRedisClient | null> | null = null;
let realtimeRedisUrl: string | null = null;
let realtimeRedisCooldownUntil = 0;

function readBackendEnv(name: string): string | null {
  const denoValue =
    typeof (globalThis as any).Deno === "undefined"
      ? null
      : (globalThis as any).Deno.env?.get(name);
  const nodeValue = typeof process === "undefined" ? null : process.env?.[name];
  const value = String(denoValue || nodeValue || "").trim();
  return value || null;
}

/**
 * Client Redis partagé, créé à la première connexion SSE. Sans `REDIS_URL`,
 * après un échec (refroidissement de 30 s) ou si le client n'est plus prêt,
 * renvoie `null` : le limiteur retombe alors sur la mémoire locale.
 */
async function getRealtimeRedis(): Promise<RealtimeRedisClient | null> {
  const url = readBackendEnv("REDIS_URL");
  if (!url || Date.now() < realtimeRedisCooldownUntil) return null;

  if (realtimeRedisPromise && realtimeRedisUrl === url) {
    const existing = await realtimeRedisPromise;
    if (existing && existing.isReady !== false) return existing;
    realtimeRedisPromise = null;
    return null;
  }

  realtimeRedisUrl = url;
  realtimeRedisPromise = (async () => {
    try {
      const { createClient } = await import("npm:redis@6");
      const client = createClient({
        socket: {
          connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
          reconnectStrategy: false,
        },
        url,
      });
      client.on?.("error", () => {});
      await client.connect();
      return client as RealtimeRedisClient;
    } catch (err) {
      realtimeRedisCooldownUntil = Date.now() + REDIS_RETRY_COOLDOWN_MS;
      console.warn(
        "[realtime] Redis indisponible, compteur de connexions local:",
        err instanceof Error ? err.message : String(err)
      );
      return null;
    }
  })();

  return await realtimeRedisPromise;
}

async function acquireConnectionSlot(
  userKey: string
): Promise<{ allowed: boolean; viaRedis: boolean }> {
  const redis = await getRealtimeRedis();
  if (redis) {
    try {
      const key = `${LIVE_CONNECTIONS_KEY_PREFIX}${userKey}`;
      const next = await redis.incr(key);
      await redis.expire(key, LIVE_CONNECTIONS_TTL_SECONDS);
      if (next > MAX_CONNECTIONS_PER_USER) {
        await redis.decr(key).catch(() => {});
        return { allowed: false, viaRedis: true };
      }
      return { allowed: true, viaRedis: true };
    } catch {
      // Repli mémoire si Redis échoue ponctuellement.
    }
  }

  const current = openConnections.get(userKey) || 0;
  if (current >= MAX_CONNECTIONS_PER_USER) {
    return { allowed: false, viaRedis: false };
  }
  openConnections.set(userKey, current + 1);
  return { allowed: true, viaRedis: false };
}

/** Réarme le TTL : une connexion vivante garde son compteur, une morte expire. */
async function refreshConnectionSlot(
  userKey: string,
  viaRedis: boolean
): Promise<void> {
  if (!viaRedis) return;
  const redis = await getRealtimeRedis();
  if (!redis) return;
  try {
    await redis.expire(
      `${LIVE_CONNECTIONS_KEY_PREFIX}${userKey}`,
      LIVE_CONNECTIONS_TTL_SECONDS
    );
  } catch {}
}

async function releaseConnectionSlot(
  userKey: string,
  viaRedis: boolean
): Promise<void> {
  if (viaRedis) {
    const redis = await getRealtimeRedis();
    if (redis) {
      try {
        const key = `${LIVE_CONNECTIONS_KEY_PREFIX}${userKey}`;
        const next = await redis.decr(key);
        if (next <= 0) await redis.del(key);
        return;
      } catch {
        // Le TTL finira par nettoyer le compteur.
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

    // Une reconnexion doit reprendre À PARTIR de `Last-Event-ID`. Sans cet
    // en-tête, le curseur part du plus grand id déjà émis : le client ne reçoit
    // que les nouveaux événements au lieu de revoir les 2 dernières minutes.
    const requestedLastEventId = parseLastEventId(
      c.req.header("Last-Event-ID")
    );
    let initialEventId = requestedLastEventId ?? 0;
    if (requestedLastEventId === null) {
      try {
        const cursorRows = await sql`
          SELECT COALESCE(MAX(id), 0) AS max_id
          FROM realtime_events
          WHERE user_id = ${userId}
        `;
        initialEventId = Number(cursorRows[0]?.max_id ?? 0) || 0;
      } catch (cursorErr) {
        console.warn(
          "[realtime] initial cursor error:",
          (cursorErr as any)?.message
        );
        initialEventId = 0;
      }
    }

    const seenNotificationIds = new Set<string>();
    let notifCursor = new Date(Date.now() - 3000).toISOString();
    let lastEventId = initialEventId;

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
              // Le heartbeat réarme aussi le TTL du compteur partagé : une
              // connexion morte cesse de le rafraîchir et expire d'elle-même.
              await refreshConnectionSlot(key, slot.viaRedis);
            } catch {
              break;
            }
          }
        }
      } finally {
        await releaseConnectionSlot(key, slot.viaRedis);
      }
    });
  };

  // POST /v1/realtime/token — émet un jeton SSE éphémère (60 s, usage unique)
  // pour un client `EventSource` authentifié par en-tête.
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
