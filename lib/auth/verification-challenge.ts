import "server-only";

import { cookies } from "next/headers";
import { listConfiguredAuthOAuthProviders } from "@/lib/auth/oauth/config";
import { setLastLoginMethodCookie } from "@/lib/auth/oauth/last-method.server";
import {
  type AuthLoginMethod,
  getAuthOAuthProviderMeta,
} from "@/lib/auth/oauth/providers";
import {
  linkOAuthAccount,
  listUserOAuthAccounts,
} from "@/lib/auth/oauth/repository";
import {
  consumePendingOAuthTotpLink,
  LOGIN_VERIFY_COOKIE,
  OTP_CHALLENGE_COOKIE,
  TOTP_CHALLENGE_COOKIE,
  TOTP_OAUTH_LINK_COOKIE,
  verifyLoginVerifyChallengeToken,
  verifyTotpChallengeToken,
} from "@/lib/auth/otp-challenge";
import { getActiveUserPasskeyCredentials } from "@/lib/auth/passkey/store";
import { completeTotpLoginSession } from "@/lib/auth/server-auth";
import { setMaiSessionToken } from "@/lib/auth/session";
import { getUserTotpStatus } from "@/lib/auth/totp";
import type { VerificationMethodsPayload } from "@/lib/auth/verification-methods";
import { getRedisClient } from "@/lib/cache/redis-client";
import { maskEmail } from "@/lib/site/email";

export const VERIFICATION_EMAIL_COOLDOWN_SECONDS = 60;

const COOLDOWN_REDIS_PREFIX = "mai:auth:verify-cooldown:";
const devVerificationEmailCooldowns = new Map<string, number>();

/**
 * Vérifie et applique un délai anti-spam de 60 s par compte pour l'envoi
 * d'un code OTP de connexion par e-mail.
 */
export async function acquireVerificationEmailCooldown(params: {
  channel?: "email_otp";
  userId: string;
}): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> {
  const channel = params.channel ?? "email_otp";
  const key = `${COOLDOWN_REDIS_PREFIX}${channel}:${params.userId}`;
  const redis = await getRedisClient().catch(() => null);
  if (redis?.isReady) {
    try {
      const ok = await redis.set(key, "1", {
        EX: VERIFICATION_EMAIL_COOLDOWN_SECONDS,
        NX: true,
      });
      if (ok === "OK") {
        return { allowed: true };
      }
      const ttl = await redis.ttl(key).catch(() => 60);
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, ttl > 0 ? ttl : 60),
      };
    } catch {
      return { allowed: true };
    }
  }

  const now = Date.now();
  const expiresAt = devVerificationEmailCooldowns.get(key) ?? 0;
  if (expiresAt > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((expiresAt - now) / 1000)),
    };
  }
  devVerificationEmailCooldowns.set(
    key,
    now + VERIFICATION_EMAIL_COOLDOWN_SECONDS * 1000
  );
  return { allowed: true };
}

/**
 * Orchestration serveur de la vérification d'étape 2 (« Autres méthodes de
 * connexion ») : résolution unifiée du challenge actif, inventaire des
 * méthodes disponibles pour le compte et finalisation atomique de session
 * (incluant la liaison OAuth différée R-02b).
 */

export type ActiveVerificationChallenge = {
  email: string;
  hasPendingOAuthLink?: boolean;
  initialMethod: "email_otp" | "passkey" | "totp";
  jti?: string;
  loginMethod?: AuthLoginMethod;
  returnTo?: string;
  sourceCookie: "login_verify" | "totp";
  userId: string;
};

export async function resolveActiveVerificationChallenge(): Promise<ActiveVerificationChallenge | null> {
  const cookieStore = await cookies();

  const rawTotp = cookieStore.get(TOTP_CHALLENGE_COOKIE)?.value;
  if (rawTotp) {
    const totp = await verifyTotpChallengeToken(rawTotp);
    if (totp) {
      return {
        email: totp.email,
        ...(totp.hasPendingOAuthLink ? { hasPendingOAuthLink: true } : {}),
        initialMethod: "totp",
        ...(totp.jti ? { jti: totp.jti } : {}),
        ...(totp.loginMethod ? { loginMethod: totp.loginMethod } : {}),
        ...(totp.returnTo ? { returnTo: totp.returnTo } : {}),
        sourceCookie: "totp",
        userId: totp.userId,
      };
    }
  }

  const rawLoginVerify = cookieStore.get(LOGIN_VERIFY_COOKIE)?.value;
  if (rawLoginVerify) {
    const loginVerify = await verifyLoginVerifyChallengeToken(rawLoginVerify);
    if (loginVerify) {
      return {
        email: loginVerify.email,
        initialMethod: loginVerify.initialStep,
        ...(loginVerify.jti ? { jti: loginVerify.jti } : {}),
        ...(loginVerify.loginMethod
          ? { loginMethod: loginVerify.loginMethod }
          : {}),
        ...(loginVerify.returnTo ? { returnTo: loginVerify.returnTo } : {}),
        sourceCookie: "login_verify",
        userId: loginVerify.userId,
      };
    }
  }

  return null;
}

export async function clearAllVerificationChallengeCookies(): Promise<void> {
  try {
    const cookieStore = await cookies();
    cookieStore.delete(TOTP_CHALLENGE_COOKIE);
    cookieStore.delete(TOTP_OAUTH_LINK_COOKIE);
    cookieStore.delete(LOGIN_VERIFY_COOKIE);
    cookieStore.delete(OTP_CHALLENGE_COOKIE);
  } catch {
    // Contexte de test sans écriture cookies.
  }
}

export async function getAvailableVerificationMethods(
  challenge: ActiveVerificationChallenge
): Promise<VerificationMethodsPayload> {
  const configuredSet = new Set(listConfiguredAuthOAuthProviders());

  const [totpStatus, passkeyState, linkedAccounts] = await Promise.all([
    getUserTotpStatus(challenge.userId).catch(() => ({
      backupCodesRemaining: 0,
      enrolled: false,
      recoveryCodesTotal: 10,
      secretReadable: true,
      vaultConfigured: false,
      verified: false,
      verifiedAt: null,
    })),
    getActiveUserPasskeyCredentials(challenge.userId).catch(() => ({
      credentials: [],
      enabled: false,
    })),
    listUserOAuthAccounts(challenge.userId).catch(() => []),
  ]);

  // Exclut le fournisseur déjà utilisé comme facteur 1 pour éviter une
  // « double » vérification reposant sur le même fournisseur OAuth.
  const oauthProviders = linkedAccounts
    .filter(
      (account) =>
        configuredSet.has(account.provider) &&
        account.provider !== challenge.loginMethod
    )
    .map((account) => ({
      id: account.provider,
      label: getAuthOAuthProviderMeta(account.provider).label,
      providerEmail: account.providerEmail ?? account.providerLabel ?? null,
    }));

  const passkeyCount = passkeyState.enabled
    ? passkeyState.credentials.length
    : 0;
  const totpAvailable = Boolean(totpStatus.verified);
  const recoveryRemaining = totpAvailable ? totpStatus.backupCodesRemaining : 0;

  return {
    email: challenge.email,
    emailMasked: maskEmail(challenge.email),
    initialMethod: challenge.initialMethod,
    methods: {
      emailOtp: { available: true },
      oauth: {
        available: oauthProviders.length > 0,
        providers: oauthProviders,
      },
      passkey: {
        available: passkeyCount > 0,
        count: passkeyCount,
      },
      recoveryCode: {
        available: totpAvailable && recoveryRemaining > 0,
        remainingCount: recoveryRemaining,
      },
      totp: {
        available: totpAvailable,
      },
    },
  };
}

export type FinalizeVerificationResult =
  | { ok: true; returnTo?: string; tier?: string }
  | {
      code: "conflict" | "invalid_credentials";
      message: string;
      ok: false;
      status: 401 | 409;
    };

/**
 * Finalise une connexion après réussite de n'importe quelle méthode d'étape 2
 * (code e-mail, TOTP, code de récupération, clé d'accès ou OAuth lié).
 */
export async function finalizeVerificationSession(params: {
  challenge: Pick<
    ActiveVerificationChallenge,
    "hasPendingOAuthLink" | "jti" | "loginMethod" | "returnTo" | "userId"
  >;
  ip?: string;
  userAgent?: string;
}): Promise<FinalizeVerificationResult> {
  const { challenge } = params;

  if (challenge.hasPendingOAuthLink) {
    const pendingLink = challenge.jti
      ? await consumePendingOAuthTotpLink({
          jti: challenge.jti,
          userId: challenge.userId,
        })
      : null;
    if (!pendingLink) {
      await clearAllVerificationChallengeCookies();
      return {
        code: "invalid_credentials",
        message: "Code de vérification invalide ou expiré.",
        ok: false,
        status: 401,
      };
    }
    const linked = await linkOAuthAccount({
      emailVerified: pendingLink.emailVerified,
      provider: pendingLink.provider,
      providerAccountId: pendingLink.providerAccountId,
      providerEmail: pendingLink.providerEmail,
      providerLabel: pendingLink.providerLabel,
      userId: challenge.userId,
    });
    if (!linked.ok) {
      await clearAllVerificationChallengeCookies();
      return {
        code: "conflict",
        message: "Impossible de lier ce fournisseur OAuth à votre compte.",
        ok: false,
        status: 409,
      };
    }
  }

  const sessionResult = await completeTotpLoginSession({
    ip: params.ip,
    userAgent: params.userAgent ?? "",
    userId: challenge.userId,
  });

  if (!sessionResult.success || !sessionResult.token) {
    return {
      code: "invalid_credentials",
      message: "Code de vérification invalide ou expiré.",
      ok: false,
      status: 401,
    };
  }

  await setMaiSessionToken(sessionResult.token);
  await setLastLoginMethodCookie(challenge.loginMethod ?? "email");
  await clearAllVerificationChallengeCookies();

  return {
    ok: true,
    ...(challenge.returnTo ? { returnTo: challenge.returnTo } : {}),
    tier: sessionResult.tier,
  };
}
