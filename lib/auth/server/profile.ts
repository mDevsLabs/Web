import "server-only";

import bcrypt from "bcryptjs";
import { bumpAccountTokenVersion } from "@/lib/auth/account-state";
import { BCRYPT_ROUNDS } from "@/lib/auth/password-hashing";
import { checkPasswordPolicy } from "@/lib/auth/password-policy";
import {
  generateVerificationCode,
  verifyVerificationCode,
} from "@/lib/auth/verification";
import { revokeAllCliSessionsAfterAccountChange } from "@/lib/code/cli-session-service";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";
import { sendVerificationEmail } from "@/lib/site/email";
import { trySignRefreshedToken } from "./session";
import type { AuthActionResult } from "./types";
import {
  LEADING_AT_PATTERN,
  NEW_EMAIL_ACTION,
  normalizePhone,
  PROFILE_AUTO_LOGOUT_MAX_MINUTES,
  PROFILE_EMAIL_PATTERN,
  PROFILE_PHONE_PATTERN,
  PROFILE_USERNAME_PATTERN,
} from "./validation";

/**
 * Met à jour le profil de l'utilisateur directement dans Neon.
 *
 * Toutes les validations passent AVANT la moindre écriture, puis un seul
 * UPDATE est émis : une validation tardive en échec ne laisse plus un profil
 * à moitié modifié. Un changement d'e-mail n'est jamais appliqué ici : il passe
 * par un code envoyé à la nouvelle adresse (cf. `confirmUserEmailChange`).
 */
export async function updateUserProfile(params: {
  userId: string;
  body: {
    username?: string;
    email?: string;
    phone?: string;
    password?: string;
    currentPassword?: string;
    newsletter?: boolean;
    notify_limits?: boolean;
    auto_logout_minutes?: number;
  };
}): Promise<AuthActionResult> {
  await dbReady();
  const sql = getRawClient();
  if (!sql)
    return { error: "Service momentanément indisponible.", success: false };

  const {
    username,
    email,
    phone,
    password,
    currentPassword,
    newsletter,
    notify_limits: notifyLimits,
    auto_logout_minutes: autoLogoutMinutes,
  } = params.body;

  type ProfileUserRow = {
    email: string | null;
    password_hash: string | null;
    pg_current_valid?: boolean | null;
    username: string | null;
  };
  let currentUser: ProfileUserRow[];
  try {
    currentUser = await sql<ProfileUserRow[]>`
      SELECT email, password_hash, username,
             CASE
               WHEN password_hash IS NOT NULL
                 AND ${Boolean(currentPassword)}::boolean
                 AND password_hash LIKE '$2a$%'
               THEN password_hash = crypt(${currentPassword ?? ""}, password_hash)
               ELSE NULL
             END AS pg_current_valid
      FROM users WHERE id::text = ${params.userId}::text LIMIT 1
    `;
  } catch (err) {
    const code =
      (err as { code?: string; cause?: { code?: string } })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    if (code !== "42883") {
      throw err;
    }
    currentUser = await sql<ProfileUserRow[]>`
      SELECT email, password_hash, username FROM users WHERE id::text = ${params.userId}::text LIMIT 1
    `;
  }
  if (currentUser.length === 0) {
    return { error: "Utilisateur introuvable.", success: false };
  }

  // Un compte créé via OAuth peut ne pas avoir de mot de passe local (`NULL`).
  // Tant qu'il n'en possède pas, la session stricte (`requireSensitiveUser`)
  // autorise la mise à jour du profil et la création d'un premier mot de passe.
  // Dès qu'un hash existe, le mot de passe actuel redevient obligatoire.
  const storedHash = currentUser[0].password_hash?.trim() || null;
  if (storedHash) {
    if (!currentPassword) {
      return {
        error:
          "Le mot de passe actuel est obligatoire pour modifier vos informations.",
        success: false,
      };
    }
    const passMatch =
      typeof currentUser[0].pg_current_valid === "boolean"
        ? currentUser[0].pg_current_valid
        : await bcrypt.compare(currentPassword, storedHash);
    if (!passMatch) {
      return { error: "Le mot de passe actuel est incorrect.", success: false };
    }
  }

  // Valeurs validées, écrites en une seule fois en fin de fonction.
  let cleanUsername: string | null = null;
  let pendingEmail: string | null = null;
  let newHash: string | null = null;
  const phoneProvided = phone !== undefined;
  const cleanPhone = phone ? normalizePhone(phone) : null;
  if (cleanPhone && !PROFILE_PHONE_PATTERN.test(cleanPhone)) {
    return { error: "Numéro de téléphone invalide.", success: false };
  }

  // Bornes strictes : `auto_logout_minutes` pilotait la durée de session et
  // acceptait un entier négatif, nul ou démesuré.
  if (
    autoLogoutMinutes !== undefined &&
    !(
      Number.isInteger(autoLogoutMinutes) &&
      autoLogoutMinutes >= 1 &&
      autoLogoutMinutes <= PROFILE_AUTO_LOGOUT_MAX_MINUTES
    )
  ) {
    return {
      error: "Durée de déconnexion automatique invalide (1 à 10 080 minutes).",
      success: false,
    };
  }

  if (username?.trim()) {
    cleanUsername = username
      .trim()
      .toLowerCase()
      .replace(LEADING_AT_PATTERN, "");
    if (!PROFILE_USERNAME_PATTERN.test(cleanUsername)) {
      return {
        error:
          "Le nom d'utilisateur doit comporter entre 2 et 30 caractères (lettres minuscules, chiffres, _).",
        success: false,
      };
    }
    const existing = await sql`
      SELECT id FROM users WHERE LOWER(username) = ${cleanUsername} AND id::text != ${params.userId}::text LIMIT 1
    `;
    if (existing.length > 0) {
      return {
        error: "Ce nom d'utilisateur est déjà pris par un autre compte.",
        success: false,
      };
    }
  }

  if (email?.trim()) {
    const cleanEmail = email.trim().toLowerCase();
    const existing = await sql`
      SELECT id FROM users WHERE LOWER(email) = ${cleanEmail} AND id::text != ${params.userId}::text LIMIT 1
    `;
    if (existing.length > 0) {
      return {
        error: "Cette adresse email est déjà utilisée par un autre compte.",
        success: false,
      };
    }
    // Jamais appliqué ici : la nouvelle adresse doit d'abord être vérifiée.
    const currentEmail = (currentUser[0].email || "").trim().toLowerCase();
    if (cleanEmail !== currentEmail) {
      if (cleanEmail.length > 320 || !PROFILE_EMAIL_PATTERN.test(cleanEmail)) {
        return { error: "Adresse email invalide.", success: false };
      }
      pendingEmail = cleanEmail;
    }
  }

  if (phone !== undefined) {
    if (cleanPhone) {
      const existing = await sql`
 SELECT id FROM users WHERE phone = ${cleanPhone} AND id::text != ${params.userId}::text LIMIT 1
      `;
      if (existing.length > 0) {
        return {
          error: "Ce numéro de téléphone est déjà utilisé par un autre compte.",
          success: false,
        };
      }
    }
  }

  if (password?.trim()) {
    const policyError = checkPasswordPolicy(password);
    if (policyError) {
      return {
        error: policyError,
        success: false,
      };
    }
    // Hachage bcrypt déporté sur PostgreSQL (`pgcrypto`) avec repli bcryptjs.
    try {
      const pgHashRows = await sql<{ hash: string | null }[]>`
        SELECT crypt(${password}, gen_salt('bf', ${BCRYPT_ROUNDS})) AS hash
      `;
      const pgHash = pgHashRows[0]?.hash;
      newHash =
        typeof pgHash === "string" && pgHash.startsWith("$2")
          ? pgHash
          : await bcrypt.hash(password, BCRYPT_ROUNDS);
    } catch {
      newHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    }
  }

  // Toutes les validations sont passées : l'écriture ci-dessous est unique et
  // donc atomique. Un échec de validation tardive ne laisse plus un username
  // modifié derrière un conflit d'e-mail.

  try {
    await sql`
      UPDATE users SET
        username = COALESCE(${cleanUsername}::text, username),
        phone = CASE WHEN ${phoneProvided}::boolean THEN ${cleanPhone}::varchar ELSE phone END,
        newsletter = COALESCE(${newsletter ?? null}::boolean, newsletter),
        notify_limits = COALESCE(${notifyLimits ?? null}::boolean, notify_limits),
        password_hash = COALESCE(${newHash}::text, password_hash)
      WHERE id::text = ${params.userId}::text
    `;
  } catch (err) {
    // Unicité arbitrée par la base, pas par le SELECT de confort.
    if ((err as { code?: string })?.code === "23505") {
      return {
        error:
          "Ce nom d'utilisateur ou ce numéro est déjà utilisé par un autre compte.",
        success: false,
      };
    }
    throw err;
  }

  if (autoLogoutMinutes !== undefined) {
    // Colonne absente du DDL de réparation : écriture tolérante, isolée du
    // reste pour qu'un schéma ancien ne fasse pas échouer tout le profil.
    await sql`
      UPDATE users SET auto_logout_minutes = ${autoLogoutMinutes} WHERE id::text = ${params.userId}::text
    `.catch((err: unknown) => {
      console.warn(
        "[auth] auto_logout_minutes non enregistré:",
        err instanceof Error ? err.message : err
      );
    });
  }

  // Changement de mot de passe OU de pseudonyme : toutes les sessions
  // existantes sont révoquées (token_version incrémenté + révocation Redis).
  // Un pseudonyme est une identité lisible : le laisser vivre dans un jeton
  // émis avant le renommage perpétuait l'ancienne identité. Le porteur courant
  // reçoit un jeton neuf, sinon la modification le déconnecterait lui-même.
  const currentUsername = (currentUser[0].username || "").trim().toLowerCase();
  const usernameChanged = Boolean(
    cleanUsername && cleanUsername !== currentUsername
  );
  let refreshedToken: string | undefined;
  if (newHash || usernameChanged) {
    const nextVersion = await bumpAccountTokenVersion(params.userId);
    await revokeAllCliSessionsAfterAccountChange(params.userId);
    if (nextVersion !== null) {
      const refreshed = await sql<
        {
          avatar_url: string | null;
          email: string | null;
          phone: string | null;
          tier: string | null;
          username: string | null;
        }[]
      >`
        SELECT email, username, phone, avatar_url, tier
        FROM users WHERE id::text = ${params.userId}::text LIMIT 1
      `;
      const row = refreshed[0];
      if (row) {
        refreshedToken = await trySignRefreshedToken({
          avatarUrl: row.avatar_url,
          email: row.email || "",
          id: params.userId,
          phone: row.phone,
          tier: row.tier || "Free",
          tokenVersion: nextVersion,
          username: row.username || "Utilisateur",
        });
      }
    }
  }

  if (pendingEmail) {
    try {
      const code = await generateVerificationCode(
        pendingEmail,
        NEW_EMAIL_ACTION
      );
      await sendVerificationEmail(pendingEmail, code, NEW_EMAIL_ACTION);
    } catch (err) {
      console.warn(
        "[auth] envoi du code de changement d'e-mail impossible:",
        err instanceof Error ? err.message : err
      );
      return {
        error:
          "Profil enregistré, mais le code de vérification de la nouvelle adresse n'a pas pu être envoyé. Réessayez.",
        success: false,
      };
    }
    return {
      email: pendingEmail,
      status: "email_verification_required",
      success: true,
      ...(refreshedToken ? { token: refreshedToken } : {}),
    };
  }

  return {
    success: true,
    ...(refreshedToken ? { token: refreshedToken } : {}),
  };
}

/**
 * Applique un changement d'e-mail une fois validé le code reçu sur la nouvelle
 * adresse. Le code est consommé de façon atomique, puis l'unicité est
 * recontrôlée : l'adresse a pu être prise entre la demande et la confirmation.
 */
export async function confirmUserEmailChange(params: {
  code: string;
  email: string;
  userId: string;
}): Promise<AuthActionResult> {
  await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return { error: "Service momentanément indisponible.", success: false };
  }

  const cleanEmail = params.email.trim().toLowerCase();
  if (!(cleanEmail && PROFILE_EMAIL_PATTERN.test(cleanEmail))) {
    return { error: "Adresse email invalide.", success: false };
  }

  const accepted = await verifyVerificationCode(
    cleanEmail,
    params.code,
    NEW_EMAIL_ACTION
  );
  if (!accepted) {
    return {
      code: "invalid_code",
      error: "Code de vérification invalide ou expiré.",
      success: false,
    };
  }

  // Unicité et écriture dans la MÊME instruction : entre le SELECT de contrôle
  // et l'UPDATE, une autre inscription pouvait prendre l'adresse, et deux
  // comptes finissaient avec le même e-mail (le login en choisissait un au
  // hasard). Le `NOT EXISTS` est comparé en minuscules, comme le login.
  let updated: { id: string }[];
  try {
    updated = await sql<{ id: string }[]>`
      UPDATE users SET email = ${cleanEmail}
      WHERE id::text = ${params.userId}::text
        AND NOT EXISTS (
          SELECT 1 FROM users other
          WHERE LOWER(other.email) = ${cleanEmail}
            AND other.id::text <> ${params.userId}::text
        )
      RETURNING id::text AS id
    `;
  } catch (err) {
    // `23505` : l'index unique a tranché entre le NOT EXISTS et l'écriture.
    if ((err as { code?: string })?.code === "23505") {
      updated = [];
    } else {
      throw err;
    }
  }
  if (updated.length === 0) {
    // Soit le compte a disparu, soit l'adresse est prise : dans les deux cas,
    // rien n'a été écrit.
    return {
      code: "email_unavailable",
      error:
        "Cette adresse email est déjà utilisée par un autre compte, ou le compte est introuvable.",
      success: false,
    };
  }

  // Une adresse réattribuée ne doit jamais rouvrir la session d'un ancien
  // titulaire : le jeton portait l'ancienne adresse, et la résolution legacy
  // pouvait la rattacher au NOUVEAU compte. On incrémente `token_version` (et
  // publie la révocation Redis) puis on rend un jeton neuf au seul porteur
  // courant, qui reste connecté.
  const nextVersion = await bumpAccountTokenVersion(params.userId);
  await revokeAllCliSessionsAfterAccountChange(params.userId);
  let refreshedToken: string | undefined;
  if (nextVersion !== null) {
    const rows = await sql<
      {
        avatar_url: string | null;
        email: string | null;
        phone: string | null;
        tier: string | null;
        username: string | null;
      }[]
    >`
      SELECT email, username, phone, avatar_url, tier
      FROM users WHERE id::text = ${params.userId}::text LIMIT 1
    `;
    const row = rows[0];
    if (row) {
      refreshedToken = await trySignRefreshedToken({
        avatarUrl: row.avatar_url,
        email: row.email || cleanEmail,
        id: params.userId,
        phone: row.phone,
        tier: row.tier || "Free",
        tokenVersion: nextVersion,
        username: row.username || "Utilisateur",
      });
    }
  }

  return {
    email: cleanEmail,
    success: true,
    ...(refreshedToken ? { token: refreshedToken } : {}),
  };
}

/**
 * URL de l'avatar actuellement persisté. Lue AVANT le remplacement pour pouvoir
 * supprimer l'ancien objet de stockage : sans elle, chaque changement laissait
 * un avatar orphelin public.
 */
export async function getUserAvatarUrl(userId: string): Promise<string | null> {
  await dbReady();
  const sql = getRawClient();
  if (!sql) return null;
  try {
    const rows = await sql<{ avatar_url: string | null }[]>`
      SELECT avatar_url FROM users WHERE id::text = ${userId}::text LIMIT 1
    `;
    return rows[0]?.avatar_url ?? null;
  } catch {
    return null;
  }
}

/**
 * Définit l'URL de l'avatar d'un utilisateur dans Neon et la propage au profil Vibe/Quizzly.
 */
export async function setUserAvatar(
  userId: string,
  avatarUrl: string
): Promise<boolean> {
  await dbReady();
  const sql = getRawClient();
  if (!sql) return false;

  try {
    await sql`UPDATE users SET avatar_url = ${avatarUrl} WHERE id::text = ${userId}::text`;
    await sql`UPDATE profiles SET avatar_url = ${avatarUrl} WHERE user_id::text = ${userId}::text`.catch(
      () => {}
    );
    return true;
  } catch {
    return false;
  }
}
