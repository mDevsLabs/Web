import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { mayMessageShare, message } from "@/lib/db/schema";
import { extractSearchTextFromParts } from "@/lib/may/contracts";
import { getMayChat } from "@/lib/may/thread";

/**
 * Partage public lecture seule d'un message de May (`/may/s/[token]`).
 *
 * - Jeton aléatoire 32 octets (base64url), retourné en clair UNE SEULE FOIS à
 *   la création ; seule son empreinte SHA-256 (`tokenHash`) est persistée.
 * - Révocation immédiate : toute URL révoquée renvoie 404.
 * - Aucune donnée de compte (`userId`, e-mail, outils internes, pièces jointes
 *   privées) n'est jamais renvoyée au visiteur anonyme.
 */

export const MAY_MESSAGE_SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;

export function generateMayMessageShareToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashMayMessageShareToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export type PublicMayMessageSnapshot = {
  createdAt: string;
  role: "assistant" | "user";
  sources: Array<{ title: string; url: string }>;
  text: string;
};

export async function getMayMessageShareStatus(params: {
  messageId: string;
  userId: string;
}): Promise<{ active: boolean; createdAt: string | null }> {
  const db = await dbReady();
  const [row] = await db
    .select({
      createdAt: mayMessageShare.createdAt,
      revokedAt: mayMessageShare.revokedAt,
    })
    .from(mayMessageShare)
    .where(
      and(
        eq(mayMessageShare.userId, params.userId),
        eq(mayMessageShare.messageId, params.messageId),
        isNull(mayMessageShare.revokedAt)
      )
    )
    .orderBy(desc(mayMessageShare.createdAt))
    .limit(1);

  if (!row) {
    return { active: false, createdAt: null };
  }
  return {
    active: true,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function createOrRotateMayMessageShare(params: {
  messageId: string;
  userId: string;
}): Promise<
  | { createdAt: string; ok: true; path: string; token: string }
  | { message: string; ok: false; status: number }
> {
  const chatRow = await getMayChat(params.userId);
  if (!chatRow) {
    return { message: "Fil May introuvable.", ok: false, status: 404 };
  }

  const db = await dbReady();
  const [msg] = await db
    .select({ id: message.id, parts: message.parts })
    .from(message)
    .where(
      and(eq(message.id, params.messageId), eq(message.chatId, chatRow.id))
    )
    .limit(1);

  if (!msg) {
    return { message: "Message introuvable.", ok: false, status: 404 };
  }

  const text = extractSearchTextFromParts(msg.parts);
  if (!text) {
    return {
      message: "Ce message ne contient aucun texte partageable.",
      ok: false,
      status: 400,
    };
  }

  const now = new Date();
  const rawToken = generateMayMessageShareToken();
  const tokenHash = hashMayMessageShareToken(rawToken);

  await db.transaction(async (tx) => {
    await tx
      .update(mayMessageShare)
      .set({ revokedAt: now })
      .where(
        and(
          eq(mayMessageShare.userId, params.userId),
          eq(mayMessageShare.messageId, params.messageId),
          isNull(mayMessageShare.revokedAt)
        )
      );
    await tx.insert(mayMessageShare).values({
      chatId: chatRow.id,
      createdAt: now,
      messageId: params.messageId,
      tokenHash,
      userId: params.userId,
    });
  });

  return {
    createdAt: now.toISOString(),
    ok: true,
    path: `/may/s/${rawToken}`,
    token: rawToken,
  };
}

export async function revokeMayMessageShare(params: {
  messageId: string;
  userId: string;
}): Promise<boolean> {
  const db = await dbReady();
  const updated = await db
    .update(mayMessageShare)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(mayMessageShare.userId, params.userId),
        eq(mayMessageShare.messageId, params.messageId),
        isNull(mayMessageShare.revokedAt)
      )
    )
    .returning({ id: mayMessageShare.id });
  return updated.length > 0;
}

/**
 * Lecture anonyme publique d'un message de May par son jeton.
 * Ne renvoie que le texte Markdown, les sources publiques éventuelles et la date.
 */
export async function getPublicMayMessageByToken(
  rawToken: string
): Promise<PublicMayMessageSnapshot | null> {
  const clean = rawToken.trim();
  if (!MAY_MESSAGE_SHARE_TOKEN_RE.test(clean)) {
    return null;
  }

  const tokenHash = hashMayMessageShareToken(clean);
  const db = await dbReady();
  const [share] = await db
    .select({
      chatId: mayMessageShare.chatId,
      messageId: mayMessageShare.messageId,
    })
    .from(mayMessageShare)
    .where(
      and(
        eq(mayMessageShare.tokenHash, tokenHash),
        isNull(mayMessageShare.revokedAt)
      )
    )
    .limit(1);

  if (!share) {
    return null;
  }

  const [msg] = await db
    .select({
      createdAt: message.createdAt,
      parts: message.parts,
      role: message.role,
    })
    .from(message)
    .where(
      and(eq(message.id, share.messageId), eq(message.chatId, share.chatId))
    )
    .limit(1);

  if (!msg) {
    return null;
  }

  const rawParts = Array.isArray(msg.parts)
    ? (msg.parts as Record<string, unknown>[])
    : [];
  const textChunks: string[] = [];
  const sources: Array<{ title: string; url: string }> = [];

  for (const part of rawParts) {
    if (!part || typeof part !== "object") continue;
    if (part.type === "text" && typeof part.text === "string") {
      textChunks.push(part.text);
    } else if (part.type === "source-url" && typeof part.url === "string") {
      if (/^https?:\/\//i.test(part.url)) {
        sources.push({
          title: typeof part.title === "string" ? part.title : part.url,
          url: part.url,
        });
      }
    } else if (
      part.type === "data-may-card" &&
      typeof part.summary === "string" &&
      part.cardKind !== "approval" &&
      part.cardKind !== "frozen" &&
      part.cardKind !== "quota_exhausted"
    ) {
      textChunks.push(part.summary);
    }
  }

  const text = textChunks.join("\n\n").trim();
  if (!text) {
    return null;
  }

  return {
    createdAt: msg.createdAt.toISOString(),
    role: msg.role === "user" ? "user" : "assistant",
    sources: sources.slice(0, 12),
    text,
  };
}
