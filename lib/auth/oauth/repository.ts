import "server-only";

import { and, count, eq, sql } from "drizzle-orm";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";
import { type UserOAuthAccount, userOAuthAccount } from "@/lib/db/schema";
import type { AuthOAuthProviderId } from "./providers";

export type PublicLinkedOAuthAccount = {
  createdAt: string;
  emailVerified: boolean;
  lastUsedAt: string | null;
  provider: AuthOAuthProviderId;
  providerEmail: string | null;
  providerLabel: string | null;
};

export function extractPgErrorInfo(error: unknown): {
  code?: string;
  constraint?: string;
} {
  if (!error || typeof error !== "object") {
    return {};
  }
  const direct = error as {
    cause?: { code?: unknown; constraint?: unknown; constraint_name?: unknown };
    code?: unknown;
    constraint?: unknown;
    constraint_name?: unknown;
  };
  const code =
    typeof direct.code === "string"
      ? direct.code
      : typeof direct.cause?.code === "string"
        ? direct.cause.code
        : undefined;
  const constraint =
    typeof direct.constraint === "string"
      ? direct.constraint
      : typeof direct.constraint_name === "string"
        ? direct.constraint_name
        : typeof direct.cause?.constraint === "string"
          ? direct.cause.constraint
          : typeof direct.cause?.constraint_name === "string"
            ? direct.cause.constraint_name
            : undefined;
  return { code, constraint };
}

export async function findOAuthAccount(
  provider: AuthOAuthProviderId,
  providerAccountId: string
): Promise<UserOAuthAccount | null> {
  const db = await dbReady();
  const rows = await db
    .select()
    .from(userOAuthAccount)
    .where(
      and(
        eq(userOAuthAccount.provider, provider),
        eq(userOAuthAccount.providerAccountId, providerAccountId)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function listUserOAuthAccounts(
  userId: string
): Promise<PublicLinkedOAuthAccount[]> {
  const db = await dbReady();
  const rows = await db
    .select({
      createdAt: userOAuthAccount.createdAt,
      emailVerified: userOAuthAccount.emailVerified,
      lastUsedAt: userOAuthAccount.lastUsedAt,
      provider: userOAuthAccount.provider,
      providerEmail: userOAuthAccount.providerEmail,
      providerLabel: userOAuthAccount.providerLabel,
    })
    .from(userOAuthAccount)
    .where(eq(userOAuthAccount.userId, userId));

  return rows.map((row) => ({
    createdAt: row.createdAt.toISOString(),
    emailVerified: row.emailVerified,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    provider: row.provider,
    providerEmail: row.providerEmail ?? null,
    providerLabel: row.providerLabel ?? null,
  }));
}

export async function hasLocalPassword(userId: string): Promise<boolean> {
  await dbReady();
  const client = getRawClient();
  if (!client) {
    throw new Error("Service de base de données indisponible.");
  }
  const rows = await client<{ has_password: boolean }[]>`
    SELECT (password_hash IS NOT NULL AND password_hash <> '') AS has_password
    FROM users
    WHERE id::text = ${userId}::text
    LIMIT 1
  `;
  return rows[0]?.has_password === true;
}

export async function touchOAuthAccountLastUsed(id: string): Promise<void> {
  const db = await dbReady();
  await db
    .update(userOAuthAccount)
    .set({ lastUsedAt: new Date() })
    .where(eq(userOAuthAccount.id, id));
}

export type LinkOAuthAccountResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "already_linked_other_user"
        | "conflict"
        | "provider_already_linked";
    };

export async function linkOAuthAccount(params: {
  emailVerified: boolean;
  provider: AuthOAuthProviderId;
  providerAccountId: string;
  providerEmail: string | null;
  providerLabel: string;
  userId: string;
}): Promise<LinkOAuthAccountResult> {
  const db = await dbReady();
  try {
    await db.insert(userOAuthAccount).values({
      emailVerified: params.emailVerified,
      lastUsedAt: new Date(),
      provider: params.provider,
      providerAccountId: params.providerAccountId,
      providerEmail: params.providerEmail,
      providerLabel: params.providerLabel,
      userId: params.userId,
    });
    return { ok: true };
  } catch (error) {
    const info = extractPgErrorInfo(error);
    if (info.code !== "23505") {
      throw error;
    }
    if (info.constraint === "user_oauth_accounts_provider_account_key") {
      const existing = await findOAuthAccount(
        params.provider,
        params.providerAccountId
      );
      if (existing?.userId === params.userId) {
        return { ok: true };
      }
      return { ok: false, reason: "already_linked_other_user" };
    }
    if (info.constraint === "user_oauth_accounts_user_provider_key") {
      return { ok: false, reason: "provider_already_linked" };
    }
    return { ok: false, reason: "conflict" };
  }
}

export type UnlinkOAuthAccountResult =
  { ok: true } | { ok: false; reason: "last_login_method" | "not_found" };

/**
 * Délie un fournisseur OAuth de façon atomique en empêchant le verrouillage :
 * sans mot de passe local, l'utilisateur doit conserver au moins 1 fournisseur lié.
 */
export async function unlinkOAuthAccount(params: {
  provider: AuthOAuthProviderId;
  userId: string;
}): Promise<UnlinkOAuthAccountResult> {
  const db = await dbReady();
  return await db.transaction(async (tx) => {
    const userRows = await tx.execute(sql`
      SELECT (password_hash IS NOT NULL AND password_hash <> '') AS has_password
      FROM users
      WHERE id::text = ${params.userId}::text
      FOR UPDATE
    `);
    const userRow = (
      userRows as unknown as Array<{ has_password?: unknown }>
    )[0];
    const userHasPassword = userRow?.has_password === true;

    const existing = await tx
      .select({ id: userOAuthAccount.id })
      .from(userOAuthAccount)
      .where(
        and(
          eq(userOAuthAccount.userId, params.userId),
          eq(userOAuthAccount.provider, params.provider)
        )
      )
      .limit(1);
    if (existing.length === 0) {
      return { ok: false, reason: "not_found" };
    }

    if (!userHasPassword) {
      const counted = await tx
        .select({ total: count() })
        .from(userOAuthAccount)
        .where(eq(userOAuthAccount.userId, params.userId));
      const total = Number(counted[0]?.total ?? 0);
      if (total <= 1) {
        return { ok: false, reason: "last_login_method" };
      }
    }

    await tx
      .delete(userOAuthAccount)
      .where(eq(userOAuthAccount.id, existing[0].id));
    return { ok: true };
  });
}
