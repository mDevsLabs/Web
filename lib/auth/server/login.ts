import "server-only";

import bcrypt from "bcryptjs";
import { syncAccountState } from "@/lib/auth/account-state";
import { isStrictSixDigitCode } from "@/lib/auth/code-input";
import { shouldRequireLoginVerification } from "@/lib/auth/login-verification-policy";
import {
  createLoginVerifyChallengeToken,
  createOtpChallengeToken,
  createTotpChallengeToken,
} from "@/lib/auth/otp-challenge";
import { hasActiveUserPasskeys } from "@/lib/auth/passkey/store";
import { BCRYPT_TIMING_EQUALIZER_HASH } from "@/lib/auth/password-hashing";
import { isUserTotpEnabled } from "@/lib/auth/totp";
import {
  generateVerificationCode,
  verifyVerificationCode,
} from "@/lib/auth/verification";
import { dbReady, getHttpSql, getRawClient } from "@/lib/db/queries/connection";
import { isCloudflareRuntime } from "@/lib/runtime/platform";
import { sendVerificationEmail } from "@/lib/site/email";
import { signUserToken } from "./session";
import type { AuthActionResult } from "./types";

type AuthSqlRunner = <
  T extends Record<string, unknown> = Record<string, unknown>,
>(
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<T[]>;

/**
 * Résout le client SQL pour les requêtes mono-instruction d'authentification.
 * Sur Cloudflare Workers, préfère le pilote HTTP serverless (`getHttpSql()`)
 * afin d'éviter l'ouverture de sockets TCP `cloudflare:sockets` et le calcul
 * CPU SCRAM-SHA-256 à chaque connexion ; hors Cloudflare, conserve `getRawClient()`.
 */
async function resolveAuthSql(): Promise<AuthSqlRunner | null> {
  if (isCloudflareRuntime()) {
    try {
      const httpSql = getHttpSql();
      return (async (strings, ...values) =>
        (await httpSql(strings, ...values)) as unknown[]) as AuthSqlRunner;
    } catch {
      // Repli vers le client Postgres éphémère si la configuration HTTP échoue.
    }
  }
  await dbReady();
  const raw = getRawClient();
  if (!raw) {
    return null;
  }
  return (async <T extends Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T[]> => {
    const result = await raw<T[]>(strings, ...(values as never[]));
    return Array.from(result);
  }) as AuthSqlRunner;
}

function isMissingPgCryptoError(error: unknown): boolean {
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  return err?.code === "42883" || err?.cause?.code === "42883";
}

/**
 * 1. Connexion : validation des identifiants et envoi du code OTP
 */
export async function loginUser(params: {
  identifier: string;
  ip?: string;
  password?: string;
  returnTo?: string;
  userAgent?: string;
}): Promise<AuthActionResult> {
  const cleanIdentifier = (params.identifier || "").trim().toLowerCase();
  const password = params.password || "";

  if (!cleanIdentifier || !password) {
    return {
      code: "invalid_credentials",
      error: "Identifiant et mot de passe requis.",
      success: false,
    };
  }

  const sql = await resolveAuthSql();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Service momentanément indisponible.",
      success: false,
    };
  }

  type LoginUserRow = {
    avatar_url?: string | null;
    email: string;
    id: string;
    is_blocked?: boolean;
    password_hash?: string | null;
    pg_password_valid?: boolean | null;
    phone?: string | null;
    tier?: string;
    token_version?: number | string | null;
    username: string;
  };

  let rows: LoginUserRow[];
  let pgCryptoAvailable = true;
  try {
    // Vérification bcrypt déportée sur PostgreSQL (`pgcrypto`) uniquement pour
    // les hashs `$2a$` : `pgcrypto` ne reconnaît pas `$2b$` (produit par
    // `bcryptjs`) et le traite silencieusement en DES hérité, renvoyant `false`
    // sans erreur. Pour tout autre préfixe (`$2b$`, `$2y$`), on renvoie `NULL`
    // afin de basculer proprement sur `bcrypt.compare` côté Node.js.
    rows = await sql<LoginUserRow>`
      SELECT id::text, email, username, password_hash, tier, is_blocked,
             phone, avatar_url, COALESCE(token_version, 0) AS token_version,
             CASE
               WHEN password_hash IS NOT NULL AND password_hash LIKE '$2a$%'
               THEN password_hash = crypt(${password}, password_hash)
               ELSE NULL
             END AS pg_password_valid
      FROM users
      WHERE LOWER(email) = ${cleanIdentifier} OR LOWER(username) = ${cleanIdentifier}
      LIMIT 1
    `;
  } catch (error) {
    if (!isMissingPgCryptoError(error)) {
      throw error;
    }
    pgCryptoAvailable = false;
    rows = await sql<LoginUserRow>`
      SELECT id::text, email, username, password_hash, tier, is_blocked,
             phone, avatar_url, COALESCE(token_version, 0) AS token_version
      FROM users
      WHERE LOWER(email) = ${cleanIdentifier} OR LOWER(username) = ${cleanIdentifier}
      LIMIT 1
    `;
  }

  const user = rows[0];

  // Temps constant quel que soit l'identifiant : lorsque le compte est trouvé
  // et `pgcrypto` a renvoyé un booléen, on l'utilise directement (0 ms CPU
  // Node.js). Sinon (compte absent, mock de test ou pgcrypto indisponible),
  // on égalise le temps côté PostgreSQL ou via bcryptjs.
  let validPassword = false;
  if (user && typeof user.pg_password_valid === "boolean") {
    validPassword = user.pg_password_valid;
  } else if (!user && pgCryptoAvailable && !process.env.VITEST) {
    try {
      await sql`SELECT crypt(${password}, ${BCRYPT_TIMING_EQUALIZER_HASH}) AS dummy`;
    } catch {
      await bcrypt.compare(password, BCRYPT_TIMING_EQUALIZER_HASH);
    }
    validPassword = false;
  } else {
    const storedHash = user?.password_hash || BCRYPT_TIMING_EQUALIZER_HASH;
    validPassword = await bcrypt.compare(password, storedHash);
  }

  // Réponse unique : compte inexistant, mot de passe faux et compte bloqué ne
  // se distinguent plus (un 403 « compte bloqué» ne s'affichait qu'avec le BON
  // mot de passe, confirmant sa validité).
  if (!(user && validPassword) || user.is_blocked) {
    return {
      code: "invalid_credentials",
      error: "Identifiants invalides.",
      success: false,
    };
  }

  // Lorsque la 2FA TOTP est activée, elle REMPLACE l'OTP e-mail : aucune
  // session complète n'est émise et aucun code e-mail n'est envoyé avant la
  // validation du challenge TOTP de courte durée. Un état illisible est un
  // refus temporaire (503), jamais un contournement de la 2FA.
  let totpEnabled = false;
  try {
    totpEnabled = await isUserTotpEnabled(user.id);
  } catch {
    return {
      code: "service_unavailable",
      error: "Vérification 2FA indisponible. Réessayez dans un instant.",
      success: false,
    };
  }
  if (totpEnabled) {
    const totpChallengeToken = await createTotpChallengeToken({
      email: user.email,
      loginMethod: "email",
      ...(params.returnTo ? { returnTo: params.returnTo } : {}),
      userId: user.id,
    });
    if (!totpChallengeToken) {
      return {
        code: "service_unavailable",
        error: "Impossible d'initialiser la vérification 2FA.",
        success: false,
      };
    }
    return {
      email: user.email,
      status: "totp_required",
      success: true,
      totpChallengeToken,
    };
  }

  // Politique PARTAGÉE avec le backend Hono : un compte dont le réglage
  // administrateur désactive l'OTP ne doit pas recevoir un code ici mais un
  // jeton direct. Défaut sûr si la colonne est absente ou illisible.
  let requiresOtp = true;
  try {
    const flags = await sql<{ require_login_verification: unknown }>`
      SELECT require_login_verification
      FROM users
      WHERE id::text = ${user.id}::text
      LIMIT 1
    `;
    requiresOtp = shouldRequireLoginVerification(flags[0] ?? null);
  } catch {
    requiresOtp = true;
  }

  if (!requiresOtp) {
    // Même si l'OTP e-mail a été désactivé par un administrateur, un compte
    // ayant explicitement activé les clés d'accès passe par sa vérification.
    let passkeysActive = false;
    try {
      passkeysActive = await hasActiveUserPasskeys(user.id);
    } catch {
      passkeysActive = false;
    }
    if (passkeysActive) {
      const loginVerifyToken = await createLoginVerifyChallengeToken({
        email: user.email,
        initialStep: "passkey",
        loginMethod: "email",
        ...(params.returnTo ? { returnTo: params.returnTo } : {}),
        userId: user.id,
      });
      if (!loginVerifyToken) {
        return {
          code: "service_unavailable",
          error: "Impossible d'initialiser la vérification par clé d'accès.",
          success: false,
        };
      }
      return {
        email: user.email,
        loginVerifyToken,
        status: "passkey_required",
        success: true,
      };
    }

    const tier = user.tier || "Free";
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
      { tokenVersion: Number(user.token_version || 0) }
    );

    await syncAccountState(user.id, {
      blocked: false,
      tokenVersion: Number(user.token_version || 0),
    });

    return { success: true, tier, token };
  }

  const code = await generateVerificationCode(user.email, "login");
  await sendVerificationEmail(user.email, code, "login");
  const [challengeToken, loginVerifyToken] = await Promise.all([
    createOtpChallengeToken({
      action: "login",
      email: user.email,
    }),
    createLoginVerifyChallengeToken({
      email: user.email,
      initialStep: "email_otp",
      loginMethod: "email",
      ...(params.returnTo ? { returnTo: params.returnTo } : {}),
      userId: user.id,
    }),
  ]);

  return {
    ...(challengeToken ? { challengeToken } : {}),
    ...(loginVerifyToken ? { loginVerifyToken } : {}),
    email: user.email,
    status: "verification_required",
    success: true,
  };
}

/**
 * 2. Validation OTP Connexion et émission du jeton de session JWT
 */
export async function verifyLoginUser(params: {
  code: string;
  email: string;
  ip?: string;
  userAgent?: string;
}): Promise<AuthActionResult> {
  const cleanEmail = (params.email || "").trim().toLowerCase();
  const cleanCode = (params.code || "").trim();

  if (!cleanEmail || !cleanCode) {
    return {
      code: "invalid_request",
      error: "E-mail et code requis.",
      success: false,
    };
  }

  if (!isStrictSixDigitCode(cleanCode)) {
    return {
      code: "invalid_code",
      error: "Le code de vérification doit contenir exactement 6 chiffres.",
      success: false,
    };
  }

  const isValid = await verifyVerificationCode(cleanEmail, cleanCode, "login");
  if (!isValid) {
    return {
      code: "invalid_code",
      error: "Code invalide ou expiré.",
      success: false,
    };
  }

  const sql = await resolveAuthSql();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Service momentanément indisponible.",
      success: false,
    };
  }

  const rows = await sql<{
    avatar_url?: string;
    email: string;
    id: string;
    is_blocked?: boolean;
    phone?: string;
    tier?: string;
    token_version?: number | string | null;
    username: string;
  }>`
    SELECT id::text, email, username, tier, phone, avatar_url, is_blocked,
           COALESCE(token_version, 0) AS token_version
    FROM users
    WHERE LOWER(email) = ${cleanEmail}
    LIMIT 1
  `;

  if (rows.length === 0) {
    // Même réponse qu'un code invalide : « Compte introuvable » distinguait
    // une adresse existante d'une adresse inconnue.
    return {
      code: "invalid_code",
      error: "Code invalide ou expiré.",
      success: false,
    };
  }

  const user = rows[0];
  if (user.is_blocked) {
    return {
      code: "account_blocked",
      error: "Ce compte a été suspendu.",
      success: false,
    };
  }

  // Si la 2FA TOTP est activée, on exige le second facteur avant toute
  // émission de session complète. Un état illisible est un refus temporaire.
  let totpEnabledAfterPassword = false;
  try {
    totpEnabledAfterPassword = await isUserTotpEnabled(user.id);
  } catch {
    return {
      code: "service_unavailable",
      error: "Vérification 2FA indisponible. Réessayez dans un instant.",
      success: false,
    };
  }
  if (totpEnabledAfterPassword) {
    const totpChallengeToken = await createTotpChallengeToken({
      email: user.email,
      userId: user.id,
    });
    if (!totpChallengeToken) {
      return {
        code: "service_unavailable",
        error: "Impossible d'initialiser la vérification 2FA.",
        success: false,
      };
    }
    return {
      email: user.email,
      status: "totp_required",
      success: true,
      totpChallengeToken,
    };
  }

  const tier = user.tier || "Free";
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
    { tokenVersion: Number(user.token_version || 0) }
  );

  await syncAccountState(user.id, {
    blocked: false,
    tokenVersion: Number(user.token_version || 0),
  });

  return {
    success: true,
    tier,
    token,
  };
}

/**
 * Finalise une connexion après validation du challenge TOTP (ou code de secours).
 * Ne doit être appelée QU'après vérification réussie du challenge signé + code.
 */
export async function completeTotpLoginSession(params: {
  ip?: string;
  userAgent?: string;
  userId: string;
}): Promise<AuthActionResult> {
  const sql = await resolveAuthSql();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Service momentanément indisponible.",
      success: false,
    };
  }

  const rows = await sql<{
    avatar_url?: string | null;
    email: string;
    id: string;
    is_blocked?: boolean;
    phone?: string | null;
    tier?: string;
    token_version?: number | string | null;
    username: string;
  }>`
    SELECT id::text, email, username, tier, phone, avatar_url, is_blocked,
           COALESCE(token_version, 0) AS token_version
    FROM users
    WHERE id::text = ${params.userId}::text
    LIMIT 1
  `;

  const user = rows[0];
  if (!user || user.is_blocked) {
    return {
      code: "invalid_credentials",
      error: "Code de vérification invalide ou expiré.",
      success: false,
    };
  }

  const tier = user.tier || "Free";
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
    { tokenVersion: Number(user.token_version || 0) }
  );

  await syncAccountState(user.id, {
    blocked: false,
    tokenVersion: Number(user.token_version || 0),
  });

  return {
    success: true,
    tier,
    token,
  };
}

/**
 * Vérifie le mot de passe courant d'un compte en temps constant (pour les
 * actions sensibles TOTP : désactivation, régénération des codes de secours).
 */
export async function verifyUserPasswordById(
  userId: string,
  password: string
): Promise<boolean> {
  if (!userId || !password) {
    return false;
  }
  const sql = await resolveAuthSql();
  if (!sql) {
    return false;
  }
  let rows: { password_hash?: string | null; pg_valid?: boolean | null }[];
  try {
    rows = await sql<{
      password_hash?: string | null;
      pg_valid?: boolean | null;
    }>`
      SELECT password_hash,
             CASE
               WHEN password_hash IS NOT NULL AND password_hash LIKE '$2a$%'
               THEN password_hash = crypt(${password}, password_hash)
               ELSE NULL
             END AS pg_valid
      FROM users
      WHERE id::text = ${userId}::text
      LIMIT 1
    `;
  } catch (error) {
    if (!isMissingPgCryptoError(error)) {
      throw error;
    }
    rows = await sql<{ password_hash?: string | null }>`
      SELECT password_hash
      FROM users
      WHERE id::text = ${userId}::text
      LIMIT 1
    `;
  }
  if (typeof rows[0]?.pg_valid === "boolean") {
    return rows[0].pg_valid;
  }
  const storedHash = rows[0]?.password_hash || BCRYPT_TIMING_EQUALIZER_HASH;
  const matched = await bcrypt.compare(password, storedHash);
  return Boolean(rows[0]?.password_hash && matched);
}
