import "server-only";

import { createSign } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { mayDeviceToken, notification } from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import { sanitizeNotificationLink } from "@/lib/notifications/link";
import { sendWebPushToUser } from "@/lib/notifications/push";

/**
 * Notifications May — règle stricte :
 * - Push UNIQUEMENT pour l'urgent (approbation urgente, faille de sécurité ou
 *   permission élargie de plugin, tâche explicitement marquée urgente) et le
 *   rattrapage après absence prolongée.
 * - JAMAIS de push pour le briefing ordinaire, les résultats de tâches non
 *   urgents, les suggestions proactives ou les réactions emoji.
 * - JAMAIS de contenu du fil May dans la charge utile push (uniquement un
 *   libellé neutre et un lien profond `/may?message=...` ou `/may?approval=...`).
 */

export type MayNotificationUrgencyReason =
  | "urgent_approval"
  | "plugin_security"
  | "plugin_permission_expanded"
  | "urgent_task"
  | "catchup_after_absence"
  | "non_urgent";

export function isMayEventPushEligible(
  reason: MayNotificationUrgencyReason
): boolean {
  return (
    reason === "urgent_approval" ||
    reason === "plugin_security" ||
    reason === "plugin_permission_expanded" ||
    reason === "urgent_task" ||
    reason === "catchup_after_absence"
  );
}

type NativePushPayload = {
  approvalId?: string | null;
  body: string;
  link: string;
  messageId?: string | null;
  title: string;
};

function base64Url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function buildApnsJwt(): { bundleId: string; jwt: string } | null {
  const keyId = process.env.APNS_KEY_ID?.trim();
  const teamId = process.env.APNS_TEAM_ID?.trim();
  const bundleId = process.env.APNS_BUNDLE_ID?.trim();
  const privateKeyRaw = process.env.APNS_PRIVATE_KEY?.trim();
  if (!(keyId && teamId && bundleId && privateKeyRaw)) {
    return null;
  }

  const privateKey = privateKeyRaw.replaceAll("\\n", "\n");
  const header = base64Url(JSON.stringify({ alg: "ES256", kid: keyId }));
  const claims = base64Url(
    JSON.stringify({ iat: Math.floor(Date.now() / 1000), iss: teamId })
  );
  const signer = createSign("SHA256");
  signer.update(`${header}.${claims}`);
  const signature = signer.sign({
    dsaEncoding: "ieee-p1363",
    key: privateKey,
  });

  return {
    bundleId,
    jwt: `${header}.${claims}.${base64Url(signature)}`,
  };
}

async function getFcmAccessToken(): Promise<{
  accessToken: string;
  projectId: string;
} | null> {
  const projectId = process.env.FCM_PROJECT_ID?.trim();
  const clientEmail = process.env.FCM_CLIENT_EMAIL?.trim();
  const privateKeyRaw = process.env.FCM_PRIVATE_KEY?.trim();
  if (!(projectId && clientEmail && privateKeyRaw)) {
    return null;
  }

  const privateKey = privateKeyRaw.replaceAll("\\n", "\n");
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(
    JSON.stringify({
      aud: "https://oauth2.googleapis.com/token",
      exp: now + 3600,
      iat: now,
      iss: clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
    })
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const assertion = `${header}.${claims}.${base64Url(signer.sign(privateKey))}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    body: new URLSearchParams({
      assertion,
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    }),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    method: "POST",
    signal: AbortSignal.timeout(5000),
  });
  if (!tokenRes.ok) return null;
  const data = (await tokenRes.json()) as { access_token?: string };
  if (!data.access_token) return null;
  return { accessToken: data.access_token, projectId };
}

async function sendNativePushToUserDevices(params: {
  payload: NativePushPayload;
  userId: string;
}): Promise<{ revoked: number; sent: number }> {
  const db = await dbReady();
  const devices = await db
    .select()
    .from(mayDeviceToken)
    .where(
      and(
        eq(mayDeviceToken.userId, params.userId),
        isNull(mayDeviceToken.revokedAt)
      )
    )
    .limit(12);

  if (devices.length === 0) {
    return { revoked: 0, sent: 0 };
  }

  let sent = 0;
  let revoked = 0;

  const iosDevices = devices.filter((d) => d.platform === "ios");
  const androidDevices = devices.filter((d) => d.platform === "android");

  if (iosDevices.length > 0) {
    const apns = buildApnsJwt();
    if (apns) {
      const host =
        process.env.APNS_USE_SANDBOX === "true"
          ? "https://api.sandbox.push.apple.com"
          : "https://api.push.apple.com";
      const apnsBody = JSON.stringify({
        aps: {
          alert: {
            body: params.payload.body.slice(0, 140),
            title: params.payload.title.slice(0, 80),
          },
          sound: "default",
        },
        ...(params.payload.approvalId
          ? { approvalId: params.payload.approvalId }
          : {}),
        link: params.payload.link,
        ...(params.payload.messageId
          ? { messageId: params.payload.messageId }
          : {}),
      });

      for (const device of iosDevices) {
        try {
          const res = await fetch(`${host}/3/device/${device.token}`, {
            body: apnsBody,
            headers: {
              "apns-push-type": "alert",
              "apns-topic": apns.bundleId,
              authorization: `bearer ${apns.jwt}`,
              "content-type": "application/json",
            },
            method: "POST",
            signal: AbortSignal.timeout(5000),
          });
          if (res.ok) {
            sent += 1;
          } else if (res.status === 410 || res.status === 400) {
            await db
              .update(mayDeviceToken)
              .set({ revokedAt: new Date(), updatedAt: new Date() })
              .where(eq(mayDeviceToken.id, device.id));
            revoked += 1;
          }
        } catch {
          // Échec transport isolé : ne bloque jamais les autres appareils.
        }
      }
    }
  }

  if (androidDevices.length > 0) {
    const fcm = await getFcmAccessToken().catch(() => null);
    if (fcm) {
      for (const device of androidDevices) {
        try {
          const res = await fetch(
            `https://fcm.googleapis.com/v1/projects/${fcm.projectId}/messages:send`,
            {
              body: JSON.stringify({
                message: {
                  data: {
                    ...(params.payload.approvalId
                      ? { approvalId: params.payload.approvalId }
                      : {}),
                    link: params.payload.link,
                    ...(params.payload.messageId
                      ? { messageId: params.payload.messageId }
                      : {}),
                  },
                  notification: {
                    body: params.payload.body.slice(0, 140),
                    title: params.payload.title.slice(0, 80),
                  },
                  token: device.token,
                },
              }),
              headers: {
                Authorization: `Bearer ${fcm.accessToken}`,
                "Content-Type": "application/json",
              },
              method: "POST",
              signal: AbortSignal.timeout(5000),
            }
          );
          if (res.ok) {
            sent += 1;
          } else if (res.status === 404 || res.status === 410) {
            await db
              .update(mayDeviceToken)
              .set({ revokedAt: new Date(), updatedAt: new Date() })
              .where(eq(mayDeviceToken.id, device.id));
            revoked += 1;
          }
        } catch {
          // Échec isolé.
        }
      }
    }
  }

  return { revoked, sent };
}

export async function dispatchMayNotification(params: {
  approvalId?: string | null;
  body: string;
  dedupeKey?: string | null;
  messageId?: string | null;
  reason: MayNotificationUrgencyReason;
  title: string;
  userId: string;
}): Promise<{ inAppCreated: boolean; pushSent: number }> {
  const pushEligible = isMayEventPushEligible(params.reason);
  const link = params.approvalId
    ? `/may?approval=${encodeURIComponent(params.approvalId)}`
    : params.messageId
      ? `/may?message=${encodeURIComponent(params.messageId)}`
      : "/may";

  const safeLink = sanitizeNotificationLink(link) ?? "/may";

  const notifType =
    params.reason === "urgent_approval"
      ? "may_approval_required"
      : params.reason === "plugin_security" ||
          params.reason === "plugin_permission_expanded"
        ? "may_security_notice"
        : params.reason === "catchup_after_absence"
          ? "may_catchup"
          : "may_urgent_alert";

  // Texte neutre pour la charge utile push (jamais de contenu du fil).
  const safePushTitle =
    params.reason === "urgent_approval"
      ? "May — Approbation requise"
      : params.reason === "plugin_security" ||
          params.reason === "plugin_permission_expanded"
        ? "May — Alerte sécurité plugins"
        : params.reason === "catchup_after_absence"
          ? "May — Votre rattrapage est prêt"
          : "May — Notification urgente";

  const safePushBody =
    params.reason === "urgent_approval"
      ? "Une action attend votre confirmation explicite dans May."
      : params.reason === "plugin_security" ||
          params.reason === "plugin_permission_expanded"
        ? "Un changement de sécurité ou de permissions demande votre attention."
        : params.reason === "catchup_after_absence"
          ? "Ouvrez May pour consulter le résumé depuis votre dernière visite."
          : "Ouvrez May pour consulter ce message urgent.";

  let inAppCreated = false;
  try {
    const db = await dbReady();
    const inserted = await db
      .insert(notification)
      .values({
        body: params.body.slice(0, 280),
        dedupeKey: params.dedupeKey ?? null,
        link: safeLink,
        origin: "mai",
        sourceMeta: {
          approvalId: params.approvalId ?? null,
          mayUrgent: pushEligible,
          messageId: params.messageId ?? null,
          reason: params.reason,
        },
        title: params.title.slice(0, 120),
        type: notifType,
        userId: params.userId,
      })
      .onConflictDoNothing()
      .returning({ id: notification.id });
    inAppCreated = inserted.length > 0;
  } catch {
    inAppCreated = false;
  }

  let pushSent = 0;
  if (pushEligible) {
    const [webRes, nativeRes] = await Promise.all([
      sendWebPushToUser({
        body: safePushBody,
        link: safeLink,
        title: safePushTitle,
        userId: params.userId,
      }).catch(() => ({ disabled: 0, failed: 0, sent: 0 })),
      sendNativePushToUserDevices({
        payload: {
          approvalId: params.approvalId ?? null,
          body: safePushBody,
          link: safeLink,
          messageId: params.messageId ?? null,
          title: safePushTitle,
        },
        userId: params.userId,
      }).catch(() => ({ revoked: 0, sent: 0 })),
    ]);
    pushSent = webRes.sent + nativeRes.sent;

    await recordMayAuditEvent({
      action: "urgent_push_dispatched",
      detail: {
        nativeSent: nativeRes.sent,
        reason: params.reason,
        webSent: webRes.sent,
      },
      userId: params.userId,
    });
  }

  return { inAppCreated, pushSent };
}
