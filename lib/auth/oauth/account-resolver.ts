import "server-only";

import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { syncAccountState } from "@/lib/auth/account-state";
import { signUserToken } from "@/lib/auth/server/session";
import { PROFILE_USERNAME_PATTERN } from "@/lib/auth/server/validation";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";
import { userOAuthAccount } from "@/lib/db/schema";
import type { ResolvedAuthOAuthIdentity } from "./identity";
import type { AuthOAuthProviderId } from "./providers";
import {
  extractPgErrorInfo,
  findOAuthAccount,
  linkOAuthAccount,
  touchOAuthAccountLastUsed,
} from "./repository";

type DbUserRow = {
  avatar_url: string | null;
  email: string;
  id: string;
  is_blocked: boolean | null;
  phone: string | null;
  tier: string | null;
  token_version: number | string | null;
  username: string;
};

export type ResolveOAuthLoginResult =
  | {
      isNewUser: boolean;
      ok: true;
      tier: string;
      token: string;
      userId: string;
    }
  | {
      errorCode:
        | "account_blocked"
        | "conflict"
        | "email_not_verified"
        | "missing_email"
        | "service_unavailable";
      ok: false;
    };

/**
 * Normalise un nom d'utilisateur conforme à `PROFILE_USERNAME_PATTERN`
 * (`^(?=.*[a-z_])[a-z0-9_]{2,30}$`, jamais purement numérique).
 */
export function buildUsernameCandidate(seed: string, suffix = ""): string {
  let base = seed
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");

  if (!base || /^\d+$/.test(base)) {
    base = base ? `u_${base}` : "user";
  }
  const cleanSuffix = suffix.toLowerCase().replace(/[^a-z0-9_]/g, "");
  const maxBaseLen = Math.max(2, 30 - cleanSuffix.length);
  const candidate = `${base.slice(0, maxBaseLen)}${cleanSuffix}`;
  if (!PROFILE_USERNAME_PATTERN.test(candidate)) {
    return `user_${randomBytes(3).toString("hex")}`.slice(0, 30);
  }
  return candidate;
}

async function issueSessionForUser(user: DbUserRow): Promise<{
  tier: string;
  token: string;
  userId: string;
}> {
  const tier = user.tier || "Free";
  const tokenVersion = Number(user.token_version || 0);
  const token = await signUserToken(
    {
      avatarUrl: user.avatar_url || null,
      email: user.email,
      id: user.id,
      phone: user.phone || "",
      sub: user.id,
      tier,
      username: user.username,
    },
    { tokenVersion }
  );
  await syncAccountState(user.id, {
    blocked: false,
    tokenVersion,
  });
  return { tier, token, userId: user.id };
}

async function loadUserById(userId: string): Promise<DbUserRow | null> {
  const client = getRawClient();
  if (!client) {
    return null;
  }
  const rows = await client<DbUserRow[]>`
    SELECT id::text, email, username, tier, phone, avatar_url, is_blocked,
           COALESCE(token_version, 0) AS token_version
    FROM users
    WHERE id::text = ${userId}::text
    LIMIT 1
  `;
  return rows[0] ?? null;
}

async function loadUserByEmail(email: string): Promise<DbUserRow | null> {
  const client = getRawClient();
  if (!client) {
    return null;
  }
  const rows = await client<DbUserRow[]>`
    SELECT id::text, email, username, tier, phone, avatar_url, is_blocked,
           COALESCE(token_version, 0) AS token_version
    FROM users
    WHERE LOWER(email) = ${email}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

async function createUserWithOAuthLink(params: {
  email: string;
  identity: ResolvedAuthOAuthIdentity;
  provider: AuthOAuthProviderId;
}): Promise<{ ok: true; user: DbUserRow } | { ok: false; reason: "conflict" }> {
  const db = await dbReady();
  const seed = params.identity.label || params.email.split("@")[0] || "user";

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const suffix = attempt === 0 ? "" : `_${randomBytes(2).toString("hex")}`;
    const candidateUsername = buildUsernameCandidate(seed, suffix);
    try {
      const created = await db.transaction(async (tx) => {
        const inserted = await tx.execute(sql`
          INSERT INTO users (email, username, password_hash, tier, created_at)
          VALUES (${params.email}, ${candidateUsername}, NULL, 'Free', NOW())
          RETURNING id::text, email, username, tier, phone, avatar_url, is_blocked,
                    COALESCE(token_version, 0) AS token_version
        `);
        const userRow = (inserted as unknown as DbUserRow[])[0];
        if (!userRow?.id) {
          throw new Error("Insertion utilisateur OAuth échouée.");
        }
        await tx.insert(userOAuthAccount).values({
          emailVerified: params.identity.emailVerified,
          lastUsedAt: new Date(),
          provider: params.provider,
          providerAccountId: params.identity.providerAccountId,
          providerEmail: params.email,
          providerLabel: params.identity.label,
          userId: userRow.id,
        });
        return userRow;
      });
      return { ok: true, user: created };
    } catch (error) {
      const info = extractPgErrorInfo(error);
      if (info.code !== "23505") {
        throw error;
      }
      // Collision de pseudonyme : on retente avec un suffixe aléatoire.
      if (info.constraint?.toLowerCase().includes("username")) {
        continue;
      }
      return { ok: false, reason: "conflict" };
    }
  }
  return { ok: false, reason: "conflict" };
}

/**
 * Résout une connexion OAuth mAI :
 *  1. identité déjà liée → connexion directe (sans OTP e-mail ni 2FA TOTP) ;
 *  2. e-mail correspondant existant + `emailVerified === true` → liaison auto
 *     vers ce même compte puis connexion directe ;
 *  3. e-mail correspondant existant + non vérifié → refus explicite ;
 *  4. aucun compte existant → création automatique (`Free`, `password_hash = NULL`).
 */
export async function resolveOAuthLogin(params: {
  identity: ResolvedAuthOAuthIdentity;
  provider: AuthOAuthProviderId;
}): Promise<ResolveOAuthLoginResult> {
  await dbReady();
  const client = getRawClient();
  if (!client) {
    return { errorCode: "service_unavailable", ok: false };
  }

  // 1. Identité déjà liée
  const existingLink = await findOAuthAccount(
    params.provider,
    params.identity.providerAccountId
  );
  if (existingLink) {
    const user = await loadUserById(existingLink.userId);
    if (!user || user.is_blocked === true) {
      return { errorCode: "account_blocked", ok: false };
    }
    await touchOAuthAccountLastUsed(existingLink.id).catch(() => undefined);
    const session = await issueSessionForUser(user);
    return { isNewUser: false, ok: true, ...session };
  }

  // 2. Sans liaison existante, l'e-mail est requis pour rapprocher ou créer un compte.
  const email = params.identity.email?.trim().toLowerCase() ?? "";
  if (!email) {
    return { errorCode: "missing_email", ok: false };
  }

  const existingUser = await loadUserByEmail(email);
  if (existingUser) {
    if (existingUser.is_blocked === true) {
      return { errorCode: "account_blocked", ok: false };
    }
    if (!params.identity.emailVerified) {
      return { errorCode: "email_not_verified", ok: false };
    }
    const linked = await linkOAuthAccount({
      emailVerified: true,
      provider: params.provider,
      providerAccountId: params.identity.providerAccountId,
      providerEmail: email,
      providerLabel: params.identity.label,
      userId: existingUser.id,
    });
    if (!linked.ok) {
      return { errorCode: "conflict", ok: false };
    }
    const session = await issueSessionForUser(existingUser);
    return { isNewUser: false, ok: true, ...session };
  }

  // 3. Création automatique d'un compte Free sans mot de passe local.
  const created = await createUserWithOAuthLink({
    email,
    identity: params.identity,
    provider: params.provider,
  });
  if (!created.ok) {
    return { errorCode: "conflict", ok: false };
  }
  const session = await issueSessionForUser(created.user);
  return { isNewUser: true, ok: true, ...session };
}
