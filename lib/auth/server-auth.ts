import "server-only";

import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { classifyClientIp } from "@/auth-login-security";
import { shouldRequireLoginVerification } from "@/auth-login-verification-policy";
import { checkPasswordPolicy } from "@/auth-password-policy";
import { decideResend, normalizeResendAction } from "@/auth-resend-policy";
import {
  bumpAccountTokenVersion,
  syncAccountState,
} from "@/lib/auth/account-state";
import { requireMaiJwtSecret } from "@/lib/auth/jwt-secret";
import {
  createOtpChallengeToken,
  createTotpChallengeToken,
  verifyOtpChallengeToken,
} from "@/lib/auth/otp-challenge";
import {
  assertTimingEqualizerCost,
  BCRYPT_ROUNDS,
  BCRYPT_TIMING_EQUALIZER_HASH,
} from "@/lib/auth/password-hashing";
import { getTierRank } from "@/lib/auth/plan";
import {
  MAI_SESSION_AUDIENCES,
  MAI_SESSION_ISSUER,
  MAI_SESSION_TOKEN_TYPE,
} from "@/lib/auth/session-claims";
import { hashSessionToken } from "@/lib/auth/session-revocation";
import { isUserTotpEnabled } from "@/lib/auth/totp";
import {
  generateVerificationCode,
  regenerateVerificationCode,
  verifyVerificationCode,
} from "@/lib/auth/verification";
import { MAI_API_URL } from "@/lib/constants";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";
import { invalidatePersistedTierAsync } from "@/lib/db/users";
import { sendVerificationEmail } from "@/lib/site/email";

export type AuthActionResult =
  | {
      success: true;
      challengeToken?: string;
      email?: string;
      status?: string;
      token?: string;
      totpChallengeToken?: string;
      tier?: string;
    }
  | { success: false; error: string; code?: string };

function getJwtSecret(): Uint8Array {
  return requireMaiJwtSecret();
}

// Durée de vie unique du produit, alignée sur le backend historique (`7d`) et
// sur le `maxAge` du cookie. Le signataire Next émettait 30 j sans rotation :
// un jeton révoqué restait rejouable presque un mois.
export const SESSION_TOKEN_LIFETIME = "7d";

/**
 * Revendications d'origine des jetons de session.
 *
 * Sans `iss`/`aud`, un JWT signé avec `MAI_JWT_SECRET` pour n'importe quel
 * autre usage (service interne, preview, autre application du même domaine)
 * était accepté comme session. L'émetteur Next les pose désormais
 * systématiquement ; `apps/site` les exige.
 *
 * Les vérificateurs (hôte ET `apps/site`) les exigent désormais, ainsi que
 * `typ`, `jti` et `ver` : un jeton d'un autre usage signé avec le même secret
 * — SSE, Vibe local, déverrouillage PIN — n'est plus accepté comme session.
 * Les jetons émis AVANT ce changement n'en portent pas : une session d'avant
 * déploiement est refusée et l'utilisateur se reconnecte une fois (durée de
 * vie 7 j, aucun jeton ne survit au-delà).
 */
export {
  MAI_SESSION_AUDIENCES,
  MAI_SESSION_ISSUER,
} from "@/lib/auth/session-claims";

// L'égaliseur de temps doit partager le coût du hachage réel : une dérive
// rouvre l'oracle d'énumération de comptes.
assertTimingEqualizerCost();

/**
 * Signe un JWT de session avec son identifiant unique (`jti`) et la version de
 * session du compte (`ver`).
 *
 * `jti` permet de révoquer UNE session sans conserver le jeton en clair ;
 * `ver` permet de révoquer TOUTES les sessions d'un compte en incrémentant
 * `users.token_version` (changement de mot de passe, blocage, déconnexion
 * globale, suppression).
 */
export async function signUserToken(
  payload: Record<string, unknown>,
  options?: { tokenVersion?: number }
): Promise<string> {
  const jti =
    typeof payload.jti === "string" && payload.jti
      ? payload.jti
      : globalThis.crypto.randomUUID();
  const tokenVersion = Number(options?.tokenVersion ?? payload.ver ?? 0);
  return new SignJWT({
    ...payload,
    jti,
    // `typ` est un claim, pas seulement l'en-tête protégé : c'est ce que le
    // vérificateur de session exige pour distinguer un jeton SSE ou Vibe.
    typ: MAI_SESSION_TOKEN_TYPE,
    ver: tokenVersion,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(MAI_SESSION_ISSUER)
    .setAudience([...MAI_SESSION_AUDIENCES])
    .setIssuedAt()
    .setExpirationTime(SESSION_TOKEN_LIFETIME)
    .sign(getJwtSecret());
}

/** Lit le `jti` d'un jeton qu'on vient d'émettre (aucune vérification : c'est
 *  notre propre signature, et seules les valeurs internes sont lues). */
function readTokenJti(token: string): string | null {
  try {
    const encoded = token.split(".")[1];
    if (!encoded) return null;
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as { jti?: unknown };
    return typeof parsed.jti === "string" && parsed.jti ? parsed.jti : null;
  } catch {
    return null;
  }
}

export function parseUserAgent(ua: string) {
  const uaLower = (ua || "").toLowerCase();
  let os = "linux";
  let osVersion = "Linux";

  if (uaLower.includes("iphone")) {
    os = "apple";
    osVersion = "iPhone (iOS)";
  } else if (uaLower.includes("ipad")) {
    os = "apple";
    osVersion = "iPad (iPadOS)";
  } else if (uaLower.includes("mac os") || uaLower.includes("macintosh")) {
    os = "apple";
    osVersion = "macOS";
  } else if (
    uaLower.includes("windows nt 10.0") ||
    uaLower.includes("windows 11") ||
    uaLower.includes("windows 10")
  ) {
    os = "microsoft";
    osVersion = "Windows 10/11";
  } else if (uaLower.includes("win")) {
    os = "microsoft";
    osVersion = "Windows";
  } else if (uaLower.includes("android")) {
    os = "google";
    osVersion = "Android";
  } else if (uaLower.includes("ubuntu")) {
    os = "linux";
    osVersion = "Ubuntu Linux";
  } else if (uaLower.includes("debian")) {
    os = "linux";
    osVersion = "Debian Linux";
  } else if (uaLower.includes("fedora")) {
    os = "linux";
    osVersion = "Fedora Linux";
  }

  let model = "Navigateur Web";
  let version = "";

  if (uaLower.includes("mai-cli") || uaLower.includes("mai cli")) {
    model = "mAI CLI";
    version = "Terminal";
  } else if (uaLower.includes("firefox")) {
    model = "Firefox";
    const m = ua.match(/Firefox\/(\d+(\.\d+)?)/);
    if (m) version = m[1];
  } else if (uaLower.includes("chrome") && !uaLower.includes("edg")) {
    model = "Chrome";
    const m = ua.match(/Chrome\/(\d+(\.\d+)?)/);
    if (m) version = m[1];
  } else if (uaLower.includes("edg")) {
    model = "Edge";
    const m = ua.match(/Edg\/(\d+(\.\d+)?)/);
    if (m) version = m[1];
  } else if (uaLower.includes("safari") && !uaLower.includes("chrome")) {
    model = "Safari";
    const m = ua.match(/Version\/(\d+(\.\d+)?)/);
    if (m) version = m[1];
  }

  return {
    device_model: model,
    device_name: `${osVersion} · ${model}`,
    device_version: version,
    os,
  };
}

/**
 * Enregistre un appareil connecté SANS jamais persister le JWT.
 *
 * La table `connected_devices` contenait le jeton complet en clair : une fuite
 * de base (ou une lecture support) suffisait à rejouer n'importe quelle session.
 * Seules l'empreinte SHA-256 et le `jti` sont stockés — le premier pour
 * reconnaître l'appareil courant, le second pour révoquer une session précise
 * (`DELETE /v1/devices/:id`). Une clé API n'est jamais un appareil : c'est un
 * identifiant de programme, pas une session navigateur.
 */
export async function recordConnectedDevice(params: {
  ip: string;
  token: string;
  userAgent: string;
  userId: string;
}): Promise<void> {
  if (!params.token) return;
  // Une clé API (`mai-…`) ne doit jamais entrer dans `connected_devices` : le
  // handler `GET /v1/devices` le faisait, exposant la clé en clair.
  if (/^(mai|mproject)_?/i.test(params.token) && !params.token.includes(".")) {
    return;
  }
  try {
    await dbReady();
    const sql = getRawClient();
    if (!sql) return;

    const tokenHash = `sha256:${hashSessionToken(params.token)}`;
    const jti = readTokenJti(params.token);
    // Une IP privée ou illisible ne doit pas être présentée comme une adresse
    // publique : `classifyClientIp` renvoie `Local` ou `Inconnue`.
    const connectionIp = classifyClientIp(params.ip).ip;

    const existing = await sql`
      SELECT id FROM connected_devices
      WHERE token = ${tokenHash} OR token_hash = ${tokenHash}
      LIMIT 1
    `.catch(() => []);

    if (existing.length === 0) {
      const { os, device_model, device_version, device_name } = parseUserAgent(
        params.userAgent || ""
      );
      await sql`
        INSERT INTO connected_devices (user_id, token, token_hash, token_jti, os, device_model, device_version, ip_address, device_name, last_active)
        VALUES (${params.userId}::text, ${tokenHash}, ${tokenHash}, ${jti}, ${os}, ${device_model}, ${device_version}, ${connectionIp}, ${device_name}, NOW())
      `.catch(() => {});
    } else {
      await sql`
        UPDATE connected_devices
        SET last_active = NOW(), token_jti = COALESCE(${jti}, token_jti)
        WHERE token_hash = ${tokenHash} OR token = ${tokenHash}
      `.catch(() => {});
    }
  } catch (err) {
    console.warn("[server-auth] Erreur enregistrement connected_device:", err);
  }
}

/**
 * 1. Connexion : validation des identifiants et envoi du code OTP
 */
export async function loginUser(params: {
  identifier: string;
  ip?: string;
  password?: string;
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

  await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Base de données indisponible.",
      success: false,
    };
  }

  const rows = await sql<
    {
      avatar_url?: string | null;
      email: string;
      id: string;
      is_blocked?: boolean;
      password_hash?: string | null;
      phone?: string | null;
      tier?: string;
      token_version?: number | string | null;
      username: string;
    }[]
  >`
    SELECT id::text, email, username, password_hash, tier, is_blocked,
           phone, avatar_url, COALESCE(token_version, 0) AS token_version
    FROM users
    WHERE LOWER(email) = ${cleanIdentifier} OR LOWER(username) = ${cleanIdentifier}
    LIMIT 1
  `;

  const user = rows[0];

  // Temps constant quel que soit l'identifiant : bcrypt tourne aussi quand le
  // compte n'existe pas (ou n'a pas de hash local), sur un hash constant qui
  // n'accepte jamais. Avant, la comparaison n'était faite que sur un compte
  // existant — une différence de temps mesurable révélait son existence.
  const storedHash = user?.password_hash || BCRYPT_TIMING_EQUALIZER_HASH;
  const validPassword = await bcrypt.compare(password, storedHash);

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

  // Politique PARTAGÉE avec le backend Hono : un compte dont le réglage
  // administrateur désactive l'OTP ne doit pas recevoir un code ici mais un
  // jeton direct. Défaut sûr si la colonne est absente ou illisible.
  let requiresOtp = true;
  try {
    const flags = await sql<{ require_login_verification: unknown }[]>`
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
    // Si la 2FA TOTP est activée, aucune session complète n'est émise avant
    // la validation du challenge TOTP de courte durée.
    if (await isUserTotpEnabled(user.id)) {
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

    // La session directe est enregistrée exactement comme celle issue de
    // l'OTP : sans cela elle serait invisible et impossible à révoquer.
    await recordConnectedDevice({
      ip: params.ip || "Inconnue",
      token,
      userAgent: params.userAgent || "",
      userId: user.id,
    });
    await syncAccountState(user.id, {
      blocked: false,
      tokenVersion: Number(user.token_version || 0),
    });

    return { success: true, tier, token };
  }

  const code = await generateVerificationCode(user.email, "login");
  await sendVerificationEmail(user.email, code, "login");
  const challengeToken = await createOtpChallengeToken({
    action: "login",
    email: user.email,
  });

  return {
    ...(challengeToken ? { challengeToken } : {}),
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

  const isValid = await verifyVerificationCode(cleanEmail, cleanCode, "login");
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
      error: "Base de données indisponible.",
      success: false,
    };
  }

  const rows = await sql<
    {
      avatar_url?: string;
      email: string;
      id: string;
      is_blocked?: boolean;
      phone?: string;
      tier?: string;
      token_version?: number | string | null;
      username: string;
    }[]
  >`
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
  // émission de session complète.
  if (await isUserTotpEnabled(user.id)) {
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

  await recordConnectedDevice({
    ip: params.ip || "Inconnue",
    token,
    userAgent: params.userAgent || "",
    userId: user.id,
  });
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
  await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Base de données indisponible.",
      success: false,
    };
  }

  const rows = await sql<
    {
      avatar_url?: string | null;
      email: string;
      id: string;
      is_blocked?: boolean;
      phone?: string | null;
      tier?: string;
      token_version?: number | string | null;
      username: string;
    }[]
  >`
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

  await recordConnectedDevice({
    ip: params.ip || "Inconnue",
    token,
    userAgent: params.userAgent || "",
    userId: user.id,
  });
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
  await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return false;
  }
  const rows = await sql<{ password_hash?: string | null }[]>`
    SELECT password_hash
    FROM users
    WHERE id::text = ${userId}::text
    LIMIT 1
  `;
  const storedHash = rows[0]?.password_hash || BCRYPT_TIMING_EQUALIZER_HASH;
  const matched = await bcrypt.compare(password, storedHash);
  return Boolean(rows[0]?.password_hash && matched);
}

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
      error: "Base de données indisponible.",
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
      error: "Base de données indisponible.",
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

  const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
  let inserted: { id: string }[];
  try {
    inserted = await sql<{ id: string }[]>`
      INSERT INTO users (email, username, password_hash, tier, created_at)
      VALUES (${cleanEmail}, ${cleanUsername}, ${hashedPassword}, 'Free', NOW())
      RETURNING id::text
    `;
  } catch (err) {
    // `23505` : la contrainte `UNIQUE (lower(email|username))` a tranché entre
    // le contrôle préalable et l'insertion. C'est un refus métier, jamais un
    // 500 : le contrôle préalable n'est qu'un confort, l'index est l'arbitre.
    if ((err as { code?: string })?.code === "23505") {
      return {
        code: "already_exists",
        error: "Impossible de créer le compte avec ces informations.",
        success: false,
      };
    }
    throw err;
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

  await recordConnectedDevice({
    ip: params.ip || "Inconnue",
    token,
    userAgent: params.userAgent || "",
    userId: newUserId,
  });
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
      error: "Base de données indisponible.",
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

// Un pseudonyme purement numérique se confond avec un ID dans les colonnes
// polymorphes : au moins une lettre ou un underscore est exigé.
const PROFILE_USERNAME_PATTERN = /^(?=.*[a-z_])[a-z0-9_]{2,30}$/;
const PROFILE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// `phone` sert d'identifiant de connexion : il est normalisé (espaces, points,
// parenthèses, tirets retirés) puis validé, sinon deux écritures du même numéro
// créent deux identités distinctes et le login ne retrouve plus le compte.
const PROFILE_PHONE_PATTERN = /^\+?\d{6,15}$/;
const PROFILE_AUTO_LOGOUT_MAX_MINUTES = 10_080; // 7 jours
const LEADING_AT_PATTERN = /^@/;
const NEW_EMAIL_ACTION = "verify_new_email";

function normalizePhone(input: string): string {
  return input.replace(/[\s().-]/g, "").trim();
}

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
  if (!sql) return { error: "Base de données indisponible.", success: false };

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

  if (!currentPassword) {
    return {
      error:
        "Le mot de passe actuel est obligatoire pour modifier vos informations.",
      success: false,
    };
  }

  const currentUser = await sql<
    {
      email: string | null;
      password_hash: string | null;
      username: string | null;
    }[]
  >`
    SELECT email, password_hash, username FROM users WHERE id::text = ${params.userId}::text LIMIT 1
  `;
  if (currentUser.length === 0) {
    return { error: "Utilisateur introuvable.", success: false };
  }

  // Un compte sans mot de passe local (hash NULL) faisait planter bcrypt.
  const storedHash = currentUser[0].password_hash;
  const passMatch = storedHash
    ? await bcrypt.compare(currentPassword, storedHash)
    : false;
  if (!passMatch) {
    return { error: "Le mot de passe actuel est incorrect.", success: false };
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
    newHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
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
    return { error: "Base de données indisponible.", success: false };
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

type PlanTierLabel = "Free" | "Plus" | "Pro" | "Max";

class PlanActionError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function normalizePlanTierLabel(tier?: string | null): PlanTierLabel | null {
  const lower = (tier || "").trim().toLowerCase();
  if (lower === "free" || lower === "gratuit") return "Free";
  if (lower === "plus") return "Plus";
  if (lower === "pro") return "Pro";
  if (lower === "max") return "Max";
  return null;
}

function isUndefinedTableError(error: unknown): boolean {
  const err = error as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = err?.code ?? err?.cause?.code;
  return code === "42P01";
}

function readEnvUpgradeCodes(): Record<string, PlanTierLabel> {
  const map: Record<string, PlanTierLabel> = {};
  const entries: [string | undefined, PlanTierLabel][] = [
    [process.env.MAI_PLUS_CODE || process.env.PLUS_CODE, "Plus"],
    [process.env.MAI_PRO_CODE || process.env.PRO_CODE, "Pro"],
    [process.env.MAI_MAX_CODE || process.env.MAX_CODE, "Max"],
  ];
  for (const [raw, tier] of entries) {
    const clean = raw?.trim().toUpperCase();
    if (clean) {
      map[clean] = tier;
    }
  }
  return map;
}

type SqlQueryRunner = NonNullable<ReturnType<typeof getRawClient>>;

async function runInSqlTransaction<T>(
  sql: SqlQueryRunner,
  fn: (tx: SqlQueryRunner) => Promise<T>
): Promise<T> {
  const maybeBegin = (
    sql as unknown as {
      begin?: (cb: (tx: SqlQueryRunner) => Promise<T>) => Promise<T>;
    }
  ).begin;
  if (typeof maybeBegin === "function") {
    return await maybeBegin.call(sql, fn);
  }
  return await fn(sql);
}

async function trySignRefreshedToken(params: {
  avatarUrl?: string | null;
  email: string;
  id: string;
  phone?: string | null;
  tier: string;
  tokenVersion?: number;
  username: string;
}): Promise<string | undefined> {
  if (!(process.env.MAI_JWT_SECRET || process.env.JWT_SECRET)) {
    return undefined;
  }
  try {
    return await signUserToken(
      {
        avatarUrl: params.avatarUrl || null,
        email: params.email,
        id: params.id,
        phone: params.phone || "",
        sub: params.id,
        tier: params.tier,
        username: params.username,
      },
      { tokenVersion: params.tokenVersion }
    );
  } catch {
    return undefined;
  }
}

type UpdatedUserRow = {
  avatar_url?: string | null;
  email: string;
  id: string;
  phone?: string | null;
  username: string;
};

async function updateUserTierRow(
  runner: SqlQueryRunner,
  params: { email?: string; tier: PlanTierLabel; userId: string }
): Promise<UpdatedUserRow | null> {
  const byId = await runner<UpdatedUserRow[]>`
    UPDATE users
    SET tier = ${params.tier}
    WHERE id::text = ${params.userId}::text
    RETURNING id::text AS id, email, username, phone, avatar_url
  `;
  if (byId.length > 0) {
    return byId[0];
  }

  const cleanEmail = (params.email || "").trim().toLowerCase();
  if (cleanEmail) {
    const byEmail = await runner<UpdatedUserRow[]>`
      UPDATE users
      SET tier = ${params.tier}
      WHERE email IS NOT NULL AND LOWER(email) = ${cleanEmail}
      RETURNING id::text AS id, email, username, phone, avatar_url
    `;
    if (byEmail.length > 0) {
      return byEmail[0];
    }
  }

  return null;
}

/**
 * Forfait ACTUEL du compte, lu sur l'ID canonique. Sert à refuser une
 * rétrogradation : un code ne fait que monter dans l'ordre
 * Free < Plus < Pro < Max.
 */
async function readCurrentTier(
  runner: SqlQueryRunner,
  userId: string
): Promise<PlanTierLabel | null> {
  const rows = await runner<{ tier: string | null }[]>`
    SELECT tier FROM users WHERE id::text = ${userId}::text LIMIT 1
  `;
  return rows[0] ? normalizePlanTierLabel(rows[0].tier) : null;
}

async function finalizeTierChange(params: {
  notifyUpgradeEmail: boolean;
  sql: SqlQueryRunner;
  tier: PlanTierLabel;
  user: UpdatedUserRow;
}): Promise<AuthActionResult> {
  await params.sql`
    UPDATE mprojects_api_keys SET plan = ${params.tier} WHERE user_id = ${params.user.id}::text
  `.catch(() => {});

  // F-07 : invalider le cache de forfait local et Redis dès la mutation.
  await invalidatePersistedTierAsync(params.user.id);

  if (params.notifyUpgradeEmail && params.user.email) {
    await sendVerificationEmail(
      params.user.email,
      "",
      "subscription_unlocked",
      {
        tier: params.tier,
        username: params.user.username,
      }
    ).catch((mailErr) => {
      console.warn(
        "[auth] envoi email remerciements souscription:",
        mailErr instanceof Error ? mailErr.message : mailErr
      );
    });
  }

  // Un changement de forfait (montée comme descente) incrémente la version de
  // session : l'ancien jeton portait `payload.tier`, qui ne doit plus décider
  // quoi que ce soit. Le jeton retourné porte la nouvelle version.
  const tokenVersion =
    (await bumpAccountTokenVersion(params.user.id)) ?? undefined;

  const token = await trySignRefreshedToken({
    avatarUrl: params.user.avatar_url,
    email: params.user.email,
    id: params.user.id,
    phone: params.user.phone,
    tier: params.tier,
    tokenVersion,
    username: params.user.username,
  });

  return {
    success: true,
    tier: params.tier,
    ...(token ? { token } : {}),
  };
}

/**
 * Active un code d'upgrade (Plus, Pro ou Max) directement sur Neon PostgreSQL,
 * avec repli vers les variables d'environnement puis vers le backend Val Town
 * durant la phase de transition.
 */
export async function redeemUpgradeCodeForUser(params: {
  code: string;
  email?: string;
  sessionToken?: string;
  userId: string;
}): Promise<AuthActionResult> {
  const inputCode = (params.code || "").trim().toUpperCase();
  if (!inputCode) {
    return {
      code: "invalid_request",
      error: "Saisissez un code.",
      success: false,
    };
  }

  await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Base de données indisponible.",
      success: false,
    };
  }

  type CodeRow = {
    expires_at: Date | string | null;
    id: number;
    is_active: boolean;
    max_uses: number | string | null;
    tier: string;
    uses_count: number | string | null;
  };

  let codeRow: CodeRow | null = null;
  let hasRedemptionsTable = true;

  // 1. Recherche dans la table `subscription_codes` de Neon
  try {
    const rows = await sql<CodeRow[]>`
      SELECT id, code, tier, max_uses, uses_count, is_active, expires_at
      FROM subscription_codes
      WHERE UPPER(code) = UPPER(${inputCode})
      LIMIT 1
    `;
    codeRow = rows[0] ?? null;
  } catch (err) {
    if (!isUndefinedTableError(err)) {
      console.warn(
        "[auth] lecture subscription_codes impossible, bascule repli:",
        err instanceof Error ? err.message : err
      );
    }
  }

  if (codeRow) {
    const matchedCodeId = codeRow.id;
    if (!codeRow.is_active) {
      return {
        code: "invalid_code",
        error: "Ce code d'abonnement est désactivé.",
        success: false,
      };
    }

    if (codeRow.expires_at && new Date(codeRow.expires_at) < new Date()) {
      return {
        code: "invalid_code",
        error: "Ce code d'abonnement a expiré.",
        success: false,
      };
    }

    const maxUses = Number(codeRow.max_uses ?? 0);
    const usesCount = Number(codeRow.uses_count ?? 0);
    if (maxUses > 0 && usesCount >= maxUses) {
      return {
        code: "invalid_code",
        error: "Ce code a atteint son quota maximal d'utilisations.",
        success: false,
      };
    }

    const targetTier = normalizePlanTierLabel(codeRow.tier);
    if (!targetTier || targetTier === "Free") {
      return {
        code: "invalid_code",
        error: "Ce code ne correspond à aucun forfait payant valide.",
        success: false,
      };
    }

    // Un code ne RÉTROGRADE jamais : un compte Max saisissant un code Plus
    // perdait ses avantages par une simple saisie.
    const currentTier = await readCurrentTier(sql, params.userId);
    if (currentTier && getTierRank(targetTier) < getTierRank(currentTier)) {
      return {
        code: "downgrade_refused",
        error: `Ce code débloque le forfait ${targetTier}, inférieur à votre forfait actuel (${currentTier}).`,
        success: false,
      };
    }

    // La table de rachats porte la contrainte UNIQUE(code_id, user_id) : son
    // absence (base non migrée) est le seul cas où l'insertion n'est pas
    // possible.
    try {
      await sql`SELECT 1 FROM subscription_code_redemptions LIMIT 1`;
    } catch (err) {
      if (isUndefinedTableError(err)) {
        hasRedemptionsTable = false;
      }
    }

    let updatedUser: UpdatedUserRow | null = null;
    try {
      updatedUser = await runInSqlTransaction(sql, async (tx) => {
        // Le RACHAT est inséré d'abord : la contrainte UNIQUE(code_id,
        // user_id) départage deux requêtes concurrentes du même compte avant
        // que le compteur d'utilisation ne soit incrémenté. L'ordre inverse
        // (compteur puis journal) consommait deux usages pour un seul rachat.
        if (hasRedemptionsTable) {
          const rachat = await tx<{ id: number }[]>`
            INSERT INTO subscription_code_redemptions (code_id, user_id)
            VALUES (${matchedCodeId}, ${params.userId}::text)
            ON CONFLICT DO NOTHING
            RETURNING id
          `;
          if (rachat.length === 0) {
            throw new PlanActionError(
              "already_redeemed",
              "Vous avez déjà débloqué votre forfait avec ce code."
            );
          }
        }

        const claim = await tx<{ id: number }[]>`
          UPDATE subscription_codes
          SET uses_count = COALESCE(uses_count, 0) + 1,
              is_active = CASE
                WHEN COALESCE(max_uses, 0) > 0
                  AND COALESCE(uses_count, 0) + 1 >= max_uses
                THEN FALSE
                ELSE is_active
              END
          WHERE id = ${matchedCodeId}
            AND is_active = TRUE
            AND (
              COALESCE(max_uses, 0) <= 0
              OR COALESCE(uses_count, 0) < max_uses
            )
            AND (expires_at IS NULL OR expires_at > NOW())
          RETURNING id
        `;
        if (claim.length === 0) {
          throw new PlanActionError(
            "invalid_code",
            "Ce code a atteint son quota maximal d'utilisations."
          );
        }

        const userRow = await updateUserTierRow(tx, {
          email: params.email,
          tier: targetTier,
          userId: params.userId,
        });
        if (!userRow) {
          throw new PlanActionError(
            "user_not_found",
            "Compte utilisateur introuvable."
          );
        }

        return userRow;
      });
    } catch (err) {
      if (err instanceof PlanActionError) {
        return { code: err.code, error: err.message, success: false };
      }
      throw err;
    }

    return finalizeTierChange({
      notifyUpgradeEmail: true,
      sql,
      tier: targetTier,
      user: updatedUser,
    });
  }

  // 2. Repli vers les variables d'environnement Next.js.
  //
  // Tolérance TRANSITOIRE : ces codes n'ont ni plafond ni date d'expiration, et
  // ils sont donc journalisés comme les autres (un rachat par compte) au lieu
  // d'être utilisables indéfiniment sans trace. La cible reste la table
  // `subscription_codes`.
  const envTier = readEnvUpgradeCodes()[inputCode] ?? null;
  if (envTier) {
    const currentTier = await readCurrentTier(sql, params.userId);
    if (currentTier && getTierRank(envTier) < getTierRank(currentTier)) {
      return {
        code: "downgrade_refused",
        error: `Ce code débloque le forfait ${envTier}, inférieur à votre forfait actuel (${currentTier}).`,
        success: false,
      };
    }

    let updatedUser: UpdatedUserRow | null = null;
    try {
      updatedUser = await runInSqlTransaction(sql, async (tx) => {
        const rachat = await tx<{ id: number }[]>`
          INSERT INTO subscription_code_redemptions (code_id, user_id, code_label)
          VALUES (NULL, ${params.userId}::text, ${inputCode}::text)
          ON CONFLICT DO NOTHING
          RETURNING id
        `;
        if (rachat.length === 0) {
          throw new PlanActionError(
            "already_redeemed",
            "Vous avez déjà débloqué votre forfait avec ce code."
          );
        }
        return updateUserTierRow(tx, {
          email: params.email,
          tier: envTier,
          userId: params.userId,
        });
      });
    } catch (err) {
      if (err instanceof PlanActionError) {
        return { code: err.code, error: err.message, success: false };
      }
      throw err;
    }

    if (!updatedUser) {
      return {
        code: "user_not_found",
        error: "Compte utilisateur introuvable.",
        success: false,
      };
    }

    return finalizeTierChange({
      notifyUpgradeEmail: true,
      sql,
      tier: envTier,
      user: updatedUser,
    });
  }

  // 3. Repli transitoire vers Val Town si le code n'est configuré que là-bas
  const upstreamBase = (process.env.MAI_API_URL || MAI_API_URL || "").trim();
  if (params.sessionToken && upstreamBase) {
    try {
      const upstreamRes = await fetch(`${upstreamBase}/verify-code`, {
        body: JSON.stringify({ code: inputCode }),
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${params.sessionToken}`,
          "Content-Type": "application/json",
        },
        method: "POST",
        signal: AbortSignal.timeout(10_000),
      });

      const upstreamData = (await upstreamRes.json().catch(() => null)) as {
        error?: unknown;
        success?: unknown;
        tier?: unknown;
        token?: unknown;
      } | null;

      if (upstreamRes.ok && upstreamData?.success) {
        const resolvedTier =
          normalizePlanTierLabel(
            typeof upstreamData.tier === "string" ? upstreamData.tier : null
          ) ?? "Plus";
        // F-08 : refuser toute rétrogradation même sur le chemin amont,
        // invalider le cache de forfait, incrémenter token_version et réémettre
        // un jeton signé avec la nouvelle version.
        const currentTier = await readCurrentTier(sql, params.userId);
        if (
          currentTier &&
          getTierRank(resolvedTier) < getTierRank(currentTier)
        ) {
          return {
            code: "downgrade_refused",
            error: `Ce code débloque le forfait ${resolvedTier}, inférieur à votre forfait actuel (${currentTier}).`,
            success: false,
          };
        }

        const updatedUser = await updateUserTierRow(sql, {
          email: params.email,
          tier: resolvedTier,
          userId: params.userId,
        });
        if (!updatedUser) {
          return {
            code: "user_not_found",
            error: "Compte utilisateur introuvable.",
            success: false,
          };
        }

        return finalizeTierChange({
          notifyUpgradeEmail: false,
          sql,
          tier: resolvedTier,
          user: updatedUser,
        });
      }

      if (
        upstreamRes.status >= 400 &&
        upstreamRes.status < 500 &&
        typeof upstreamData?.error === "string" &&
        upstreamData.error.trim()
      ) {
        return {
          code: "invalid_code",
          error: upstreamData.error,
          success: false,
        };
      }
    } catch {
      // Val Town injoignable : on renvoie simplement l'échec standard ci-dessous.
    }
  }

  return {
    code: "invalid_code",
    error: "Code invalide ou expiré.",
    success: false,
  };
}

/**
 * Repasse un utilisateur au forfait Free sur simple confirmation, sans code.
 */
export async function downgradeUserToFree(params: {
  email?: string;
  userId: string;
}): Promise<AuthActionResult> {
  await dbReady();
  const sql = getRawClient();
  if (!sql) {
    return {
      code: "service_unavailable",
      error: "Base de données indisponible.",
      success: false,
    };
  }

  const updatedUser = await updateUserTierRow(sql, {
    email: params.email,
    tier: "Free",
    userId: params.userId,
  });

  if (!updatedUser) {
    return {
      code: "user_not_found",
      error: "Compte utilisateur introuvable.",
      success: false,
    };
  }

  return finalizeTierChange({
    notifyUpgradeEmail: false,
    sql,
    tier: "Free",
    user: updatedUser,
  });
}
