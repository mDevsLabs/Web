import "server-only";

import { eq } from "drizzle-orm";
import { getRedisClient } from "@/lib/cache/redis-client";
import { dbReady } from "@/lib/db/queries/connection";
import {
  type IntegrationConnection,
  integrationConnection,
} from "@/lib/db/schema";
import {
  persistRefreshedTokens,
  readAccessToken,
  readRefreshToken,
} from "@/lib/integrations/repository";
import { safeFetchText } from "@/lib/web/safe-fetch";
import { validateAndResolveUrl } from "@/lib/web/ssrf";

/**
 * Rafraîchissement atomique à la demande des jetons OAuth / GitHub App.
 *
 * Un verrou court Redis évite la course entre deux appels simultanés qui
 * consommeraient un `refresh_token` tournant. En cas d'échec définitif,
 * `needsReconnect = true` est persisté afin d'afficher un état clair sans
 * erreur technique brute.
 */

const REFRESH_LEEWAY_MS = 60_000;
const REFRESH_LOCK_TTL_S = 15;

export type RefreshConfig = {
  allowedHosts: readonly string[];
  clientId: string;
  clientSecret: string;
  tokenAuthMethod: "body" | "basic";
  tokenBodyFormat?: "form" | "json";
  tokenUrl: string;
};

export async function markConnectionNeedsReconnect(
  connectionId: string,
  reason = "Votre session a expiré ou a été révoquée. Veuillez reconnecter ce service."
): Promise<void> {
  const db = await dbReady();
  await db
    .update(integrationConnection)
    .set({
      lastSyncError: reason.slice(0, 300),
      needsReconnect: true,
      updatedAt: new Date(),
    })
    .where(eq(integrationConnection.id, connectionId))
    .catch(() => {});
}

export async function clearConnectionNeedsReconnect(
  connectionId: string
): Promise<void> {
  const db = await dbReady();
  await db
    .update(integrationConnection)
    .set({
      lastSyncError: null,
      needsReconnect: false,
      updatedAt: new Date(),
    })
    .where(eq(integrationConnection.id, connectionId))
    .catch(() => {});
}

export function isTokenExpiringSoon(row: IntegrationConnection): boolean {
  if (!row.expiresAt) {
    return false;
  }
  return row.expiresAt.getTime() - REFRESH_LEEWAY_MS <= Date.now();
}

export async function ensureFreshOAuthConnectionToken(params: {
  config: RefreshConfig | null;
  row: IntegrationConnection;
}): Promise<{ accessToken: string | null; needsReconnect: boolean }> {
  const { config, row } = params;
  const currentAccess = await readAccessToken(row);
  if (!currentAccess) {
    await markConnectionNeedsReconnect(row.id);
    return { accessToken: null, needsReconnect: true };
  }

  if (!isTokenExpiringSoon(row)) {
    return { accessToken: currentAccess, needsReconnect: row.needsReconnect };
  }

  const refreshToken = await readRefreshToken(row);
  if (!(refreshToken && config)) {
    await markConnectionNeedsReconnect(row.id);
    return { accessToken: null, needsReconnect: true };
  }

  const lockKey = `mai:conn:refresh:${row.id}`;
  const redis = await getRedisClient();
  let lockAcquired = true;
  if (redis) {
    const res = await redis
      .set(lockKey, "1", { EX: REFRESH_LOCK_TTL_S, NX: true })
      .catch(() => "OK");
    lockAcquired = res === "OK";
  }

  if (!lockAcquired) {
    // Une autre requête rafraîchit déjà : relecture rapide après une courte pause.
    await new Promise((resolve) => setTimeout(resolve, 400));
    const db = await dbReady();
    const [reloaded] = await db
      .select()
      .from(integrationConnection)
      .where(eq(integrationConnection.id, row.id))
      .limit(1);
    if (reloaded && !isTokenExpiringSoon(reloaded)) {
      const token = await readAccessToken(reloaded);
      return {
        accessToken: token,
        needsReconnect: !token || reloaded.needsReconnect,
      };
    }
    return { accessToken: currentAccess, needsReconnect: false };
  }

  try {
    const checked = await validateAndResolveUrl(config.tokenUrl);
    if (checked.error || !checked.host) {
      return { accessToken: currentAccess, needsReconnect: false };
    }
    const hostname = checked.host.url.hostname.toLowerCase();
    if (
      !config.allowedHosts.some(
        (allowed) => hostname === allowed || hostname.endsWith(`.${allowed}`)
      )
    ) {
      return { accessToken: currentAccess, needsReconnect: false };
    }

    const isJsonBody = config.tokenBodyFormat === "json";
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": isJsonBody
        ? "application/json"
        : "application/x-www-form-urlencoded",
    };

    let serializedBody: string;
    if (isJsonBody) {
      const jsonPayload: Record<string, string> = {
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      };
      if (config.tokenAuthMethod === "basic") {
        headers.Authorization = `Basic ${Buffer.from(
          `${config.clientId}:${config.clientSecret}`,
          "utf8"
        ).toString("base64")}`;
      } else {
        jsonPayload.client_id = config.clientId;
        jsonPayload.client_secret = config.clientSecret;
      }
      serializedBody = JSON.stringify(jsonPayload);
    } else {
      const body = new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      });
      if (config.tokenAuthMethod === "basic") {
        headers.Authorization = `Basic ${Buffer.from(
          `${config.clientId}:${config.clientSecret}`,
          "utf8"
        ).toString("base64")}`;
      } else {
        body.set("client_id", config.clientId);
        body.set("client_secret", config.clientSecret);
      }
      serializedBody = body.toString();
    }

    const response = await safeFetchText(checked.host.url.toString(), {
      allowedProtocols: ["https:"],
      body: serializedBody,
      headers,
      maxBytes: 64_000,
      maxRedirects: 0,
      method: "POST",
      timeoutMs: 12_000,
      tokenOriginAllowlist: [checked.host.url.origin],
    });

    if (!response.ok) {
      if (response.status === 400 || response.status === 401) {
        await markConnectionNeedsReconnect(row.id);
        return { accessToken: null, needsReconnect: true };
      }
      return { accessToken: currentAccess, needsReconnect: false };
    }

    const parsed = JSON.parse(response.text) as Record<string, unknown>;
    const newAccess =
      typeof parsed.access_token === "string" ? parsed.access_token : "";
    if (!newAccess) {
      await markConnectionNeedsReconnect(row.id);
      return { accessToken: null, needsReconnect: true };
    }
    const newRefresh =
      typeof parsed.refresh_token === "string"
        ? parsed.refresh_token
        : refreshToken;
    const expiresIn =
      typeof parsed.expires_in === "number" && parsed.expires_in > 0
        ? parsed.expires_in
        : 3600;
    const nextScopes =
      typeof parsed.scope === "string" && parsed.scope.trim()
        ? parsed.scope.trim()
        : row.scopes;

    await persistRefreshedTokens({
      accessToken: newAccess,
      connectionId: row.id,
      expectedAccessToken: row.accessToken,
      expiresAt: new Date(Date.now() + expiresIn * 1000),
      provider: row.provider,
      refreshToken: newRefresh,
      scopes: nextScopes,
      userId: row.userId,
    });
    await clearConnectionNeedsReconnect(row.id);
    return { accessToken: newAccess, needsReconnect: false };
  } catch {
    return { accessToken: currentAccess, needsReconnect: false };
  } finally {
    if (redis) {
      await redis.del(lockKey).catch(() => {});
    }
  }
}
