import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import {
  PUBLIC_CHAT_TOKEN_RE,
  type PublicChatMessage,
  sanitizePublicChatMessages,
} from "@/lib/chat/public-share-policy";
import { dbReady } from "@/lib/db/queries/connection";
import { chat, chatSecurity, message } from "@/lib/db/schema";

/**
 * Partage public lecture seule d'une conversation (Lot H).
 *
 * - Jeton aléatoire ≥ 32 octets, retourné en clair UNE SEULE FOIS à la
 *   création ; seule son empreinte SHA-256 (`publicTokenHash`) est stockée.
 * - Exclusions dures : conversations fantômes (non persistées), verrouillées
 *   par PIN (`ChatSecurity`) ou archivées.
 */

export function generatePublicChatToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashPublicChatToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export type PublicChatSnapshot = {
  createdAt: string;
  messages: PublicChatMessage[];
  title: string;
};

export async function getChatPublicShareStatus(params: {
  chatId: string;
  userId: string;
}): Promise<{
  active: boolean;
  blockedByPin: boolean;
  createdAt: string | null;
} | null> {
  const db = await dbReady();
  const [row] = await db
    .select({
      id: chat.id,
      publicCreatedAt: chat.publicCreatedAt,
      publicRevokedAt: chat.publicRevokedAt,
      publicTokenHash: chat.publicTokenHash,
      userId: chat.userId,
    })
    .from(chat)
    .where(and(eq(chat.id, params.chatId), eq(chat.userId, params.userId)))
    .limit(1);

  if (!row) {
    return null;
  }

  const [sec] = await db
    .select({ chatId: chatSecurity.chatId })
    .from(chatSecurity)
    .where(eq(chatSecurity.chatId, row.id))
    .limit(1);

  return {
    active: Boolean(row.publicTokenHash && !row.publicRevokedAt && !sec),
    blockedByPin: Boolean(sec),
    createdAt: row.publicCreatedAt ? row.publicCreatedAt.toISOString() : null,
  };
}

export async function createOrRotatePublicChatShare(params: {
  chatId: string;
  userId: string;
}): Promise<
  | { createdAt: string; ok: true; token: string }
  | { message: string; ok: false; status: number }
> {
  const db = await dbReady();
  const [row] = await db
    .select({
      id: chat.id,
      isArchived: chat.isArchived,
      userId: chat.userId,
    })
    .from(chat)
    .where(and(eq(chat.id, params.chatId), eq(chat.userId, params.userId)))
    .limit(1);

  if (!row) {
    return { message: "Conversation introuvable.", ok: false, status: 404 };
  }
  if (row.isArchived) {
    return {
      message:
        "Une conversation archivée ne peut pas être partagée publiquement.",
      ok: false,
      status: 400,
    };
  }

  const [sec] = await db
    .select({ chatId: chatSecurity.chatId })
    .from(chatSecurity)
    .where(eq(chatSecurity.chatId, row.id))
    .limit(1);
  if (sec) {
    return {
      message:
        "Une conversation verrouillée par PIN ne peut pas recevoir de lien public.",
      ok: false,
      status: 403,
    };
  }

  const rawToken = generatePublicChatToken();
  const tokenHash = hashPublicChatToken(rawToken);
  const now = new Date();

  await db
    .update(chat)
    .set({
      publicCreatedAt: now,
      publicRevokedAt: null,
      publicTokenHash: tokenHash,
    })
    .where(eq(chat.id, row.id));

  return {
    createdAt: now.toISOString(),
    ok: true,
    token: rawToken,
  };
}

export async function revokePublicChatShare(params: {
  chatId: string;
  userId: string;
}): Promise<boolean> {
  const db = await dbReady();
  const updated = await db
    .update(chat)
    .set({
      publicRevokedAt: new Date(),
      publicTokenHash: null,
    })
    .where(and(eq(chat.id, params.chatId), eq(chat.userId, params.userId)))
    .returning({ id: chat.id });
  return updated.length > 0;
}

/**
 * Lecture anonyme publique d'une conversation par son jeton.
 * Ne renvoie AUCUNE donnée de compte (`userId`, e-mail, quotas, PIN, outils).
 */
export async function getPublicChatByToken(
  rawToken: string
): Promise<PublicChatSnapshot | null> {
  const clean = rawToken.trim();
  if (!PUBLIC_CHAT_TOKEN_RE.test(clean)) {
    return null;
  }

  const tokenHash = hashPublicChatToken(clean);
  const db = await dbReady();
  const [row] = await db
    .select({
      createdAt: chat.createdAt,
      id: chat.id,
      isArchived: chat.isArchived,
      title: chat.title,
    })
    .from(chat)
    .where(
      and(
        eq(chat.publicTokenHash, tokenHash),
        isNull(chat.publicRevokedAt),
        eq(chat.isArchived, false)
      )
    )
    .limit(1);

  if (!row) {
    return null;
  }

  // Exclusion dure : conversation verrouillée PIN -> 404 immédiat.
  const [sec] = await db
    .select({ chatId: chatSecurity.chatId })
    .from(chatSecurity)
    .where(eq(chatSecurity.chatId, row.id))
    .limit(1);
  if (sec) {
    return null;
  }

  const rawMessages = await db
    .select({
      createdAt: message.createdAt,
      id: message.id,
      parts: message.parts,
      role: message.role,
    })
    .from(message)
    .where(eq(message.chatId, row.id))
    .orderBy(asc(message.createdAt))
    .limit(200);

  return {
    createdAt: row.createdAt.toISOString(),
    messages: sanitizePublicChatMessages(rawMessages),
    title: row.title || "Conversation partagée",
  };
}
