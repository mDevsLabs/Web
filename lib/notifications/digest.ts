import "server-only";

import { createHmac } from "node:crypto";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { readMaiJwtSecret } from "@/lib/auth/jwt-secret";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";
import { notification, userNotificationPrefs } from "@/lib/db/schema";
import { timingSafeCompare } from "@/lib/security/timing";
import { resolveCanonicalOrigin } from "@/lib/seo/canonical-origin";
import { sendHtmlEmail } from "@/lib/site/email";

/**
 * Digest e-mail opt-in des notifications non lues (quotidien ou hebdomadaire).
 *
 * - Réutilise `sendHtmlEmail` (`lib/site/email.ts`).
 * - Déduplication stricte via `(origin, sourceId)` et horodatage
 *   `lastDigestSentAt` : un rejeu du tick ne renvoie pas le même digest.
 * - Lien de désinscription en un clic signé HMAC-SHA256.
 */

const DAILY_MS = 24 * 60 * 60 * 1000;
const WEEKLY_MS = 7 * DAILY_MS;

function signUnsubscribe(userId: string): string | null {
  const secret = readMaiJwtSecret();
  if (!secret) {
    return null;
  }
  return createHmac("sha256", secret)
    .update(`notif-digest-unsub:${userId}`)
    .digest("base64url");
}

export function createDigestUnsubscribeToken(userId: string): string | null {
  const sig = signUnsubscribe(userId);
  if (!sig) {
    return null;
  }
  const encodedUser = Buffer.from(userId, "utf8").toString("base64url");
  return `${encodedUser}.${sig}`;
}

export function verifyDigestUnsubscribeToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }
  let userId: string;
  try {
    userId = Buffer.from(parts[0], "base64url").toString("utf8");
  } catch {
    return null;
  }
  if (!userId) {
    return null;
  }
  const expected = signUnsubscribe(userId);
  if (!expected) {
    return null;
  }
  return timingSafeCompare(parts[1], expected) ? userId : null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function sendPendingEmailDigests(options?: {
  now?: Date;
  sendEmailImpl?: typeof sendHtmlEmail;
}): Promise<{ checked: number; sent: number }> {
  const now = options?.now ?? new Date();
  const db = await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return { checked: 0, sent: 0 };
  }

  const optedIn = await db
    .select({
      emailDigestFrequency: userNotificationPrefs.emailDigestFrequency,
      lastDigestSentAt: userNotificationPrefs.lastDigestSentAt,
      userId: userNotificationPrefs.userId,
    })
    .from(userNotificationPrefs)
    .where(
      inArray(userNotificationPrefs.emailDigestFrequency, ["daily", "weekly"])
    )
    .limit(100);

  let sent = 0;
  const doSend = options?.sendEmailImpl ?? sendHtmlEmail;
  const origin = resolveCanonicalOrigin();

  for (const row of optedIn) {
    const intervalMs =
      row.emailDigestFrequency === "weekly" ? WEEKLY_MS : DAILY_MS;
    if (
      row.lastDigestSentAt &&
      now.getTime() - row.lastDigestSentAt.getTime() < intervalMs
    ) {
      continue;
    }

    const since = row.lastDigestSentAt ?? new Date(now.getTime() - intervalMs);
    const items = await db
      .select({
        body: notification.body,
        id: notification.id,
        origin: notification.origin,
        sourceId: notification.sourceId,
        title: notification.title,
      })
      .from(notification)
      .where(
        and(
          eq(notification.userId, row.userId),
          eq(notification.isRead, false),
          gt(notification.createdAt, since)
        )
      )
      .orderBy(desc(notification.createdAt))
      .limit(20);

    if (items.length === 0) {
      continue;
    }

    // Déduplication par (origin, sourceId) si présent, sinon par id.
    const seen = new Set<string>();
    const uniqueItems = items.filter((item) => {
      const key = item.sourceId ? `${item.origin}:${item.sourceId}` : item.id;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });

    const userRows = await sql<{ email: string }[]>`
      SELECT email FROM users WHERE id::text = ${row.userId}::text LIMIT 1
    `;
    const email = userRows[0]?.email;
    if (!email) {
      continue;
    }

    const unsubToken = createDigestUnsubscribeToken(row.userId);
    const unsubUrl = unsubToken
      ? `${origin}/api/notifications/digest/unsubscribe?token=${encodeURIComponent(unsubToken)}`
      : `${origin}/settings?tab=notifications`;

    const listHtml = uniqueItems
      .map(
        (item) =>
          `<li style="margin-bottom:8px;"><strong>${escapeHtml(item.title)}</strong>${
            item.body
              ? `<br/><span style="color:#555;">${escapeHtml(item.body.slice(0, 140))}</span>`
              : ""
          }</li>`
      )
      .join("");

    const html = `
      <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:16px;">
        <h2 style="font-size:18px;margin-bottom:12px;">Votre récapitulatif mAI (${uniqueItems.length} notification${uniqueItems.length > 1 ? "s" : ""})</h2>
        <ul style="padding-left:18px;line-height:1.5;">${listHtml}</ul>
        <p style="margin-top:20px;font-size:12px;color:#666;">
          <a href="${origin}/">Ouvrir mAI</a> ·
          <a href="${unsubUrl}">Se désinscrire du récapitulatif e-mail</a>
        </p>
      </div>
    `;

    try {
      await doSend({
        html,
        subject: `mAI — ${uniqueItems.length} nouvelle${uniqueItems.length > 1 ? "s" : ""} notification${uniqueItems.length > 1 ? "s" : ""}`,
        to: email,
      });
      await db
        .update(userNotificationPrefs)
        .set({ lastDigestSentAt: now })
        .where(eq(userNotificationPrefs.userId, row.userId));
      sent += 1;
    } catch (error) {
      console.warn(
        "[notifications/digest] Échec d'envoi du digest :",
        error instanceof Error ? error.name : "unknown"
      );
    }
  }

  return { checked: optedIn.length, sent };
}
