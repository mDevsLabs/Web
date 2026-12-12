import type { Hono } from "npm:hono@4";
import { classifyClientIp } from "./auth-login-security.ts";
import {
  blacklistDeviceRecord,
  clientIp,
  extractToken,
  getDb,
  hashSessionToken,
  parseUserAgent,
  readTokenJti,
  revokeAllUserSessions,
  tokenFingerprintLabel,
} from "./config.ts";

/**
 * Un jeton de session est un JWT (trois segments). Une clé API (`mai-…`) n'en
 * est pas un : elle identifie un programme, pas une session d'appareil.
 *
 * `GET /v1/devices` insérait la clé API en clair dans `connected_devices` quand
 * l'appelant s'authentifiait avec une clé : la table exposait alors une clé
 * utilisable pour toutes les routes. De même, `DELETE /v1/devices/others`
 * comparait `token != NULL`, condition toujours UNKNOWN en SQL : aucun autre
 * appareil n'était déconnecté.
 */
function isSessionJwt(token: string | null): token is string {
  return Boolean(token && token.split(".").length === 3);
}

const SESSION_REQUIRED_ERROR =
  "Les routes appareils exigent une session utilisateur (JWT Authorization: Bearer).";

type DeviceSession =
  | {
      fingerprint: string;
      jti: string;
      ok: true;
      userId: string;
    }
  | { error: string; ok: false; status: 401 | 403 };

/**
 * Résout la session d'appareil d'une requête. Seul un JWT de session porteur
 * d'un `jti` est accepté : les routes de `devices.ts` manipulent des sessions
 * révocables, pas des identités de programme (`x-api-key`, `?token=`).
 */
async function requireDeviceSession(c: any): Promise<DeviceSession> {
  const userId = c.get("userId");
  if (!userId) {
    return { error: "Non authentifié.", ok: false, status: 401 };
  }

  const headerApiKey =
    c.req.header("x-api-key") || c.req.header("x-goog-api-key");
  const queryToken = c.req.query?.("token");
  const token = extractToken(c.req.raw);
  if (headerApiKey || queryToken || !isSessionJwt(token)) {
    return { error: SESSION_REQUIRED_ERROR, ok: false, status: 403 };
  }

  // BUG-H10 : un JWT sans `jti` ne peut pas être révoqué appareil par appareil.
  const jti = readTokenJti(token);
  if (!jti) {
    return {
      error: "Session sans identifiant d'appareil (jti). Reconnectez-vous.",
      ok: false,
      status: 403,
    };
  }

  return {
    fingerprint: tokenFingerprintLabel(await hashSessionToken(token)),
    jti,
    ok: true,
    userId: String(userId),
  };
}

export function registerDeviceRoutes(app: Hono) {
  // GET /v1/devices
  app.get("/v1/devices", async (c) => {
    const session = await requireDeviceSession(c);
    if (!session.ok) {
      return c.json({ error: session.error }, session.status);
    }
    const { fingerprint, jti, userId } = session;
    const sql = getDb();

    // Seules l'empreinte et le `jti` sont persistés : la table ne contient
    // jamais un JWT rejouable.
    const existing = await sql`
      SELECT id FROM connected_devices
      WHERE user_id = ${userId}::text
        AND (token_hash = ${fingerprint} OR token = ${fingerprint})
      LIMIT 1
    `;
    if (existing.length === 0) {
      const userAgent = c.req.header("user-agent") || "";
      // Même extraction validée que les routes de connexion : une valeur
      // d'en-tête falsifiée ou une IP privée n'est jamais persistée telle
      // quelle (`Local` / `Inconnue`).
      const ip = classifyClientIp(clientIp(c)).ip;
      const { os, device_model, device_version, device_name } =
        parseUserAgent(userAgent);
      try {
        await sql`
          INSERT INTO connected_devices (user_id, token, token_hash, token_jti, os, device_model, device_version, ip_address, device_name)
          VALUES (${userId}::text, ${fingerprint}, ${fingerprint}, ${jti}, ${os}, ${device_model}, ${device_version}, ${ip}, ${device_name})
        `;
      } catch (err) {
        console.error("Auto-insert device error:", err);
      }
    } else {
      try {
        await sql`
          UPDATE connected_devices
          SET last_active = NOW()
          WHERE user_id = ${userId}::text
            AND (token_hash = ${fingerprint} OR token = ${fingerprint})
        `;
      } catch (error) {
        // Auxiliaire (fraîcheur d'affichage) : on trace sans faire échouer la
        // liste des appareils.
        console.warn(
          "[devices] mise à jour de last_active impossible:",
          error instanceof Error ? error.message : String(error)
        );
      }
    }

    const rawDevices = await sql`
      SELECT id, token, token_hash, token_jti, os, device_model, device_version, ip_address, device_name, last_active, created_at
      FROM connected_devices
      WHERE user_id = ${userId}::text
      ORDER BY last_active DESC
    `;

    const devices = rawDevices.map((d: any) => ({
      created_at: d.created_at,
      device_model: d.device_model,
      device_name: d.device_name,
      device_version: d.device_version || "",
      id: d.id,
      ip_address: d.ip_address,
      // Comparaison sur l'empreinte : le jeton brut n'est plus stocké, ni
      // renvoyé au client.
      is_current: (d.token_hash || d.token) === fingerprint,
      last_active: d.last_active,
      os: d.os,
    }));

    return c.json({ devices, success: true });
  });

  // DELETE /v1/devices/others
  app.delete("/v1/devices/others", async (c) => {
    const session = await requireDeviceSession(c);
    if (!session.ok) {
      return c.json({ error: session.error }, session.status);
    }
    const { fingerprint, jti, userId } = session;
    const sql = getDb();

    // `IS DISTINCT FROM` traite NULL comme une valeur : une ligne sans
    // empreinte ni `jti` est bien un AUTRE appareil, alors que `<> NULL`
    // n'aurait jamais rien sélectionné (comportement historique du bug).
    const otherDevices = await sql`
      SELECT id, token, token_hash, token_jti FROM connected_devices
      WHERE user_id = ${userId}::text
        AND COALESCE(token_hash, token) IS DISTINCT FROM ${fingerprint}
        AND token_jti IS DISTINCT FROM ${jti}
    `;

    for (const row of otherDevices) {
      // Un seul point de révocation, partagé avec Next : empreinte + `jti`.
      await blacklistDeviceRecord(row.token_hash || row.token, row.token_jti);
    }

    await sql`
      DELETE FROM connected_devices
      WHERE user_id = ${userId}::text
        AND COALESCE(token_hash, token) IS DISTINCT FROM ${fingerprint}
        AND token_jti IS DISTINCT FROM ${jti}
    `;

    return c.json({
      message: "Tous les autres appareils ont été déconnectés.",
      success: true,
    });
  });

  // DELETE /v1/devices/all
  app.delete("/v1/devices/all", async (c) => {
    const session = await requireDeviceSession(c);
    if (!session.ok) {
      return c.json({ error: session.error }, session.status);
    }
    // `token_version` est incrémenté : un jeton absent de la table (inséré par
    // une autre instance, ou non enregistré) est révoqué lui aussi.
    await revokeAllUserSessions(session.userId);
    return c.json({
      message: "Tous les appareils ont été déconnectés.",
      success: true,
    });
  });

  // PUT /v1/devices/:id
  app.put("/v1/devices/:id", async (c) => {
    const session = await requireDeviceSession(c);
    if (!session.ok) {
      return c.json({ error: session.error }, session.status);
    }
    const deviceId = c.req.param("id");
    const { device_name } = await c.req.json();
    const sql = getDb();
    await sql`UPDATE connected_devices SET device_name = ${device_name} WHERE id = ${deviceId} AND user_id = ${session.userId}::text`;
    return c.json({ success: true });
  });

  // DELETE /v1/devices/:id
  app.delete("/v1/devices/:id", async (c) => {
    const session = await requireDeviceSession(c);
    if (!session.ok) {
      return c.json({ error: session.error }, session.status);
    }
    const deviceId = c.req.param("id");
    const sql = getDb();

    const devices = await sql`
      SELECT token, token_hash, token_jti FROM connected_devices
      WHERE id = ${deviceId} AND user_id = ${session.userId}::text
      LIMIT 1
    `;
    if (devices.length > 0) {
      await blacklistDeviceRecord(
        devices[0].token_hash || devices[0].token,
        devices[0].token_jti
      );
      await sql`DELETE FROM connected_devices WHERE id = ${deviceId} AND user_id = ${session.userId}::text`;
    }
    return c.json({ success: true });
  });
}
