import "server-only";

import { and, desc, eq, isNull } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { pushSubscription } from "@/lib/db/schema";
import { decrypt, encrypt, isEncryptionConfigured } from "@/lib/mcp/encryption";
import { sanitizeNotificationLink } from "@/lib/notifications/link";
import {
  buildVapidAuthorizationHeader,
  encryptWebPushPayload,
  redactPushEndpoint,
  type ValidatedPushSubscription,
} from "@/lib/notifications/push-crypto";
import { safeFetchText } from "@/lib/web/safe-fetch";
import { validateAndResolveUrl } from "@/lib/web/ssrf";

/**
 * Transport Web Push serveur (RFC 8291/8292).
 *
 * - Les clés `p256dh`/`auth` sont chiffrées au repos via `MCP_ENCRYPTION_KEY`
 *   avec un contexte lié au compte (`push-sub:<userId>`).
 * - Si les variables VAPID ou le coffre manquent, le service reste
 *   explicitement « non configuré » (aucune simulation).
 * - Tout statut HTTP 404/410 du fournisseur push désactive la souscription.
 */

const PUSH_TIMEOUT_MS = 5000;
const PUSH_MAX_RESPONSE_BYTES = 4096;

function pushSubscriptionContext(userId: string): string {
  return `push-sub:${userId}`;
}

export function getVapidConfig(): {
  privateKey: string;
  publicKey: string;
  subject: string;
} | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  const subject =
    process.env.VAPID_SUBJECT?.trim() || "mailto:contact@mdevslabs.com";
  if (!publicKey || !privateKey) {
    return null;
  }
  return { privateKey, publicKey, subject };
}

export function isWebPushConfigured(): boolean {
  return Boolean(getVapidConfig() && isEncryptionConfigured());
}

export async function savePushSubscription(params: {
  subscription: ValidatedPushSubscription;
  userAgent?: string | null;
  userId: string;
}): Promise<{ id: string }> {
  const db = await dbReady();
  const keysEncrypted = encrypt(
    JSON.stringify(params.subscription.keys),
    pushSubscriptionContext(params.userId)
  );
  const now = new Date();
  const [saved] = await db
    .insert(pushSubscription)
    .values({
      disabledAt: null,
      endpoint: params.subscription.endpoint,
      keysEncrypted,
      lastSeenAt: now,
      userAgent: params.userAgent?.slice(0, 250) ?? null,
      userId: params.userId,
    })
    .onConflictDoUpdate({
      set: {
        disabledAt: null,
        keysEncrypted,
        lastSeenAt: now,
        userAgent: params.userAgent?.slice(0, 250) ?? null,
        userId: params.userId,
      },
      target: pushSubscription.endpoint,
    })
    .returning({ id: pushSubscription.id });
  return { id: saved.id };
}

export async function disablePushSubscription(params: {
  endpoint?: string;
  userId: string;
}): Promise<number> {
  const db = await dbReady();
  const condition = params.endpoint
    ? and(
        eq(pushSubscription.userId, params.userId),
        eq(pushSubscription.endpoint, params.endpoint)
      )
    : eq(pushSubscription.userId, params.userId);

  const updated = await db
    .update(pushSubscription)
    .set({ disabledAt: new Date() })
    .where(condition)
    .returning({ id: pushSubscription.id });
  return updated.length;
}

export async function countActivePushSubscriptions(
  userId: string
): Promise<number> {
  const db = await dbReady();
  const rows = await db
    .select({ id: pushSubscription.id })
    .from(pushSubscription)
    .where(
      and(
        eq(pushSubscription.userId, userId),
        isNull(pushSubscription.disabledAt)
      )
    );
  return rows.length;
}

export async function sendWebPushToUser(params: {
  body?: string | null;
  fetchImpl?: typeof fetch;
  isGhostMode?: boolean;
  link?: string | null;
  resolver?: (hostname: string) => Promise<string[]>;
  title: string;
  userId: string;
}): Promise<{ disabled: number; failed: number; sent: number }> {
  // Aucun push pour les conversations fantômes ou sans config VAPID complète.
  if (params.isGhostMode || !isWebPushConfigured()) {
    return { disabled: 0, failed: 0, sent: 0 };
  }

  const vapid = getVapidConfig();
  if (!vapid) {
    return { disabled: 0, failed: 0, sent: 0 };
  }

  const db = await dbReady();
  const subs = await db
    .select()
    .from(pushSubscription)
    .where(
      and(
        eq(pushSubscription.userId, params.userId),
        isNull(pushSubscription.disabledAt)
      )
    )
    // BUG-78 : cibler les appareils les plus récemment actifs.
    .orderBy(desc(pushSubscription.lastSeenAt))
    .limit(10);

  if (subs.length === 0) {
    return { disabled: 0, failed: 0, sent: 0 };
  }

  const payload = JSON.stringify({
    body: (params.body ?? "").slice(0, 180),
    link: sanitizeNotificationLink(params.link) ?? "/",
    title: params.title.slice(0, 100),
  });

  let sent = 0;
  let disabled = 0;
  let failed = 0;

  await Promise.all(
    subs.map(async (sub) => {
      try {
        const rawKeys = decrypt(
          sub.keysEncrypted,
          pushSubscriptionContext(params.userId)
        );
        if (!rawKeys) {
          failed += 1;
          return;
        }
        const keys = JSON.parse(rawKeys) as { auth: string; p256dh: string };
        const bodyBuf = encryptWebPushPayload({
          authBase64Url: keys.auth,
          p256dhBase64Url: keys.p256dh,
          payload,
        });
        const authHeader = buildVapidAuthorizationHeader({
          endpoint: sub.endpoint,
          privateKeyBase64Url: vapid.privateKey,
          publicKeyBase64Url: vapid.publicKey,
          subject: vapid.subject,
        });

        const requestHeaders: Record<string, string> = {
          Authorization: authHeader,
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: "3600",
        };

        let status: number | undefined;
        let ok = false;

        if (params.fetchImpl) {
          // Même avec un transport injecté (tests), on valide la résolution DNS
          // avant tout appel sortant pour empêcher les régressions SSRF.
          const resolved = await validateAndResolveUrl(sub.endpoint, {
            resolver: params.resolver,
          });
          if (
            resolved.error !== undefined ||
            resolved.host.url.protocol !== "https:"
          ) {
            failed += 1;
            return;
          }
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), PUSH_TIMEOUT_MS);
          try {
            const response = await params.fetchImpl(
              resolved.host.url.toString(),
              {
                body: new Uint8Array(bodyBuf),
                headers: requestHeaders,
                method: "POST",
                redirect: "manual",
                signal: controller.signal,
              }
            );
            status = response.status;
            ok = response.ok;
          } finally {
            clearTimeout(timer);
          }
        } else {
          // Transport de production durci : DNS résolu et épinglé, HTTPS seul,
          // zéro redirection, corps de réponse borné et délai strict.
          const endpointOrigin = new URL(sub.endpoint).origin;
          const result = await safeFetchText(sub.endpoint, {
            allowedProtocols: ["https:"],
            body: new Uint8Array(bodyBuf),
            headers: requestHeaders,
            maxBytes: PUSH_MAX_RESPONSE_BYTES,
            maxRedirects: 0,
            method: "POST",
            resolver: params.resolver,
            timeoutMs: PUSH_TIMEOUT_MS,
            tokenOriginAllowlist: [endpointOrigin],
          });
          if (result.ok) {
            status = result.status;
            ok = true;
          } else {
            status = result.status;
            ok = false;
          }
        }

        if (status === 404 || status === 410) {
          await db
            .update(pushSubscription)
            .set({ disabledAt: new Date() })
            .where(eq(pushSubscription.id, sub.id));
          disabled += 1;
          return;
        }
        if (ok) {
          sent += 1;
          return;
        }
        failed += 1;
        console.warn("[push] Échec envoi Web Push", {
          endpoint: redactPushEndpoint(sub.endpoint),
          status,
        });
      } catch (error) {
        failed += 1;
        console.warn("[push] Erreur envoi Web Push", {
          endpoint: redactPushEndpoint(sub.endpoint),
          reason: error instanceof Error ? error.name : "unknown",
        });
      }
    })
  );

  return { disabled, failed, sent };
}
