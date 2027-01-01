import "server-only";

import bcrypt from "bcryptjs";
import { syncAccountState } from "@/lib/auth/account-state";
import { isStrictSixDigitCode } from "@/lib/auth/code-input";
import {
  createOtpChallengeToken,
  verifyOtpChallengeToken,
} from "@/lib/auth/otp-challenge";
import { BCRYPT_ROUNDS } from "@/lib/auth/password-hashing";
import { checkPasswordPolicy } from "@/lib/auth/password-policy";
import { decideResend, normalizeResendAction } from "@/lib/auth/resend-policy";
import {
  generateVerificationCode,
  regenerateVerificationCode,
  verifyVerificationCode,
} from "@/lib/auth/verification";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";
import { sendVerificationEmail } from "@/lib/site/email";
import { signUserToken } from "./session";
import type { AuthActionResult } from "./types";
import { PROFILE_USERNAME_PATTERN } from "./validation";

/**
 * 3. Inscription : contrôle des champs et envoi de l'OTP
 */
export async function registerUser(params: {
  email: string;
  password?: string;
  username: string;
}): Promise<AuthActionResult> {
  const cleanEmail = (params.email || "").trim().toLowerCase();
  const cleanUsername = (params.username || "")
    .trim()
    .toLowerCase()
    .replace(/^@/, "");
  const password = params.password || "";

  if (!cleanEmail || !cleanUsername || !password) {
    return {
      code: "invalid_request",
      error: "Tous les champs sont requis.",
      success: false,
    };
  }

  const passwordError = checkPasswordPolicy(password);
  if (passwordError) {
    return {
      code: "invalid_password",
      error: passwordError,
      success: false,
    };
  }

  if (!PROFILE_USERNAME_PATTERN.test(cleanUsername)) {
    return {
      code: "invalid_username",
      error:
        "Le nom d'utilisateur doit comporter entre 2 et 30 caractères (lettres minuscules, chiffres, _).",
      success: false,
    };
  }

  await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Service momentanément indisponible.",
      success: false,
    };
  }

  const existing = await sql`
    SELECT email FROM users
    WHERE LOWER(email) = ${cleanEmail} OR LOWER(username) = ${cleanUsername}
    LIMIT 1
  `;

  if (existing.length > 0) {
    // Réponse NEUTRE : « déjà pris » confirmait l'existence d'une adresse ou
    // d'un pseudonyme. Le titulaire légitime est prévenu sur son adresse ;
    // l'appelant reçoit exactement la même réponse qu'un envoi réussi.
    const holderEmail = String(existing[0]?.email || "")
      .trim()
      .toLowerCase();
    if (holderEmail && holderEmail === cleanEmail) {
      await sendVerificationEmail(holderEmail, "", "account_exists", {
        username: cleanUsername,
      }).catch((mailErr) => {
        console.warn(
          "[auth] envoi e-mail compte existant:",
          mailErr instanceof Error ? mailErr.message : mailErr
        );
      });
    }
    const challengeToken = await createOtpChallengeToken({
      action: "register",
      email: cleanEmail,
    });
    return {
      ...(challengeToken ? { challengeToken } : {}),
      email: cleanEmail,
      status: "verification_required",
      success: true,
    };
  }

  const code = await generateVerificationCode(cleanEmail, "register");
  await sendVerificationEmail(cleanEmail, code, "register");
  const challengeToken = await createOtpChallengeToken({
    action: "register",
    email: cleanEmail,
  });

  return {
    ...(challengeToken ? { challengeToken } : {}),
    email: cleanEmail,
    status: "verification_required",
    success: true,
  };
}

/**
 * 4. Validation OTP Inscription, création du compte et émission du JWT
 */
export async function verifyRegisterUser(params: {
  code: string;
  email: string;
  ip?: string;
  password?: string;
  userAgent?: string;
  username: string;
}): Promise<AuthActionResult> {
  const cleanEmail = (params.email || "").trim().toLowerCase();
  const cleanUsername = (params.username || "")
    .trim()
    .toLowerCase()
    .replace(/^@/, "");
  const cleanCode = (params.code || "").trim();
  const password = params.password || "";

  if (!cleanEmail || !cleanUsername || !cleanCode || !password) {
    return {
      code: "invalid_request",
      error: "Champs manquants.",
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

  const passwordError = checkPasswordPolicy(password);
  if (passwordError) {
    return {
      code: "invalid_password",
      error: passwordError,
      success: false,
    };
  }

  const isValid = await verifyVerificationCode(
    cleanEmail,
    cleanCode,
    "register"
  );
  if (!isValid) {
    return {
      code: "invalid_code",
      error: "Code invalide ou expiré.",
      success: false,
    };
  }

  await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Service momentanément indisponible.",
      success: false,
    };
  }

  // Vérifier à nouveau la disponibilité avant l'insertion
  const conflict = await sql`
    SELECT id FROM users
    WHERE LOWER(email) = ${cleanEmail} OR LOWER(username) = ${cleanUsername}
    LIMIT 1
  `;
  if (conflict.length > 0) {
    // Ne pas confirmer QUEL champ est déjà pris : le code OTP prouve la
    // maîtrise de l'adresse, pas la disponibilité du pseudonyme.
    return {
      code: "already_exists",
      error: "Impossible de créer le compte avec ces informations.",
      success: false,
    };
  }

  // Hachage bcrypt déporté sur PostgreSQL (`pgcrypto`) afin de ne pas bloquer
  // le CPU serverless, avec repli transparent vers bcryptjs si absent (42883).
  let inserted: { id: string }[];
  try {
    inserted = await sql<{ id: string }[]>`
      INSERT INTO users (email, username, password_hash, tier, created_at)
      VALUES (${cleanEmail}, ${cleanUsername}, crypt(${password}, gen_salt('bf', ${BCRYPT_ROUNDS})), 'Free', NOW())
      RETURNING id::text
    `;
  } catch (err) {
    const code =
      (err as { code?: string; cause?: { code?: string } })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    if (code === "42883") {
      const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
      try {
        inserted = await sql<{ id: string }[]>`
          INSERT INTO users (email, username, password_hash, tier, created_at)
          VALUES (${cleanEmail}, ${cleanUsername}, ${hashedPassword}, 'Free', NOW())
          RETURNING id::text
        `;
      } catch (retryErr) {
        if ((retryErr as { code?: string })?.code === "23505") {
          return {
            code: "already_exists",
            error: "Impossible de créer le compte avec ces informations.",
            success: false,
          };
        }
        throw retryErr;
      }
    } else if (code === "23505") {
      // `23505` : la contrainte `UNIQUE (lower(email|username))` a tranché entre
      // le contrôle préalable et l'insertion. C'est un refus métier, jamais un
      // 500 : le contrôle préalable n'est qu'un confort, l'index est l'arbitre.
      return {
        code: "already_exists",
        error: "Impossible de créer le compte avec ces informations.",
        success: false,
      };
    } else {
      throw err;
    }
  }

  const newUserId = inserted[0]?.id;
  if (!newUserId) {
    return {
      code: "database_error",
      error: "Impossible de créer le compte.",
      success: false,
    };
  }

  const token = await signUserToken(
    {
      avatarUrl: null,
      email: cleanEmail,
      id: newUserId,
      phone: "",
      sub: newUserId,
      tier: "Free",
      username: cleanUsername,
    },
    { tokenVersion: 0 }
  );

  await syncAccountState(newUserId, {
    blocked: false,
    tokenVersion: 0,
  });

  return {
    success: true,
    tier: "Free",
    token,
  };
}

/**
 * 5. Renvoi d'un code OTP existant (exige le challenge signé issu du 1er facteur)
 */
export async function resendVerificationCodeUser(params: {
  action: string;
  challengeToken?: string | null;
  email: string;
}): Promise<AuthActionResult> {
  const cleanEmail = (params.email || "").trim().toLowerCase();
  const normalizedAction = normalizeResendAction(params.action);

  if (!cleanEmail || !normalizedAction) {
    return {
      code: "invalid_request",
      error: "E-mail ou action invalide.",
      success: false,
    };
  }

  const challengeValid = await verifyOtpChallengeToken({
    action: normalizedAction,
    email: cleanEmail,
    token: params.challengeToken,
  });
  if (!challengeValid) {
    return {
      code: "access_denied",
      error:
        "Session de vérification expirée ou invalide. Veuillez recommencer la connexion.",
      success: false,
    };
  }

  await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Service momentanément indisponible.",
      success: false,
    };
  }

  const pending = await sql<{ attempts: number; expires_at: Date }[]>`
    SELECT attempts, expires_at FROM verification_codes
    WHERE email = ${cleanEmail} AND action = ${normalizedAction}
    LIMIT 1
  `;

  const row = pending[0];
  const decision = decideResend(
    row
      ? {
          attempts: Number(row.attempts || 0),
          expiresAt: new Date(row.expires_at).getTime(),
        }
      : null,
    5
  );

  if (!decision.allowed) {
    if (decision.reason === "too_many_attempts") {
      return {
        code: "too_many_attempts",
        error: "Trop de tentatives. Recommencez la demande.",
        success: false,
      };
    }
    return {
      code: "no_pending_request",
      error: "Aucune demande en cours ou délai expiré. Recommencez la demande.",
      success: false,
    };
  }

  // Anti-spam 1 minute
  if (row) {
    const expiresAt = new Date(row.expires_at).getTime();
    const diffMinutes = (expiresAt - Date.now()) / 60_000;
    if (diffMinutes > 9) {
      return {
        code: "rate_limited",
        error: "Veuillez patienter 1 minute avant de renvoyer un code.",
        success: false,
      };
    }
  }

  const regen = await regenerateVerificationCode(cleanEmail, normalizedAction);
  if (!regen) {
    return {
      code: "no_pending_request",
      error: "Demande expirée. Recommencez.",
      success: false,
    };
  }

  await sendVerificationEmail(cleanEmail, regen.code, normalizedAction);
  return { success: true };
}
