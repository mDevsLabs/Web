import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { signUserToken } from "@/lib/auth/server/session";
import {
  CLI_BROWSER_LOGIN_TTL_MS,
  CLI_SESSION_TTL_MS,
} from "@/lib/code/bridge-config";
import {
  decryptTunnelSecret,
  encryptTunnelSecret,
} from "@/lib/code/tunnel-vault";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";
import {
  cliBrowserLoginChallenge,
  cliDevice,
  cliDeviceSession,
} from "@/lib/db/schema";

/**
 * Gestion des sessions CLI persistantes 30 jours glissants (CLI-D23) et du
 * login CLI par navigateur (CLI-D22).
 *
 * Invariant : le jeton persistant n'est jamais stocké en clair en base
 * (empreinte SHA-256 uniquement), et le renouvellement silencieux émet un JWT
 * standard ≤ 7 j (`signUserToken`), préservant l'invariant de sécurité Web.
 */

const browserLoginPayloadSchema = z.object({
  email: z.string(),
  refreshToken: z.string().min(1),
  tier: z.string(),
  token: z.string().min(1),
  username: z.string(),
});

function parseBrowserLoginPayload(raw: string) {
  try {
    const parsed = browserLoginPayloadSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Version de session courante du compte, `null` si le compte est introuvable. */
async function readAccountTokenVersion(userId: string): Promise<number | null> {
  const sql = getRawClient();
  if (!sql) {
    return null;
  }
  const rows = await sql`
    SELECT token_version FROM users WHERE id::text = ${userId} LIMIT 1
  `;
  const account = rows[0] as { token_version: number | null } | undefined;
  return account ? Number(account.token_version ?? 0) : null;
}

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

function generateUserCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(8);
  let out = "";
  for (let i = 0; i < 8; i += 1) {
    if (i === 4) out += "-";
    out += alphabet[(bytes[i] ?? 0) % alphabet.length];
  }
  return out;
}

export async function issueCliDeviceSession(params: {
  userId: string;
  deviceId?: string | null;
}): Promise<{
  sessionId: string;
  refreshToken: string;
  expiresAt: string;
}> {
  const db = await dbReady();
  const refreshToken = `maicli_${randomBytes(32).toString("base64url")}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CLI_SESSION_TTL_MS);
  const tokenVersion = await readAccountTokenVersion(params.userId);

  const [row] = await db
    .insert(cliDeviceSession)
    .values({
      deviceId: params.deviceId ?? null,
      expiresAt,
      lastUsedAt: now,
      tokenHash: hashToken(refreshToken),
      tokenVersion,
      userId: params.userId,
    })
    .returning({ id: cliDeviceSession.id });

  return {
    expiresAt: expiresAt.toISOString(),
    refreshToken,
    sessionId: row.id,
  };
}

export async function refreshCliAccessToken(rawRefreshToken: string): Promise<
  | {
      ok: true;
      token: string;
      refreshToken: string;
      expiresAt: string;
      deviceId: string | null;
      userId: string;
    }
  | {
      ok: false;
      code: "session_revoked" | "session_expired" | "account_blocked";
      message: string;
    }
> {
  const trimmed = rawRefreshToken.trim();
  if (!trimmed || trimmed.length > 256) {
    return {
      code: "session_expired",
      message: "Session CLI invalide. Reconnectez-vous avec « mai login ».",
      ok: false,
    };
  }

  const db = await dbReady();
  const now = new Date();
  const [session] = await db
    .select()
    .from(cliDeviceSession)
    .where(eq(cliDeviceSession.tokenHash, hashToken(trimmed)))
    .limit(1);

  if (!session) {
    return {
      code: "session_revoked",
      message:
        "Cette session CLI a été révoquée. Reconnectez-vous avec « mai login ».",
      ok: false,
    };
  }

  // SEC-39 : détection de rejeu d'un ancien jeton déjà roté/révoqué —
  // révocation immédiate de toute la famille de sessions de l'appareil/utilisateur.
  if (session.revokedAt) {
    await db
      .update(cliDeviceSession)
      .set({ revokedAt: now })
      .where(
        and(
          eq(cliDeviceSession.userId, session.userId),
          ...(session.deviceId
            ? [eq(cliDeviceSession.deviceId, session.deviceId)]
            : []),
          isNull(cliDeviceSession.revokedAt)
        )
      );
    return {
      code: "session_revoked",
      message:
        "Rejeu de jeton CLI détecté : toutes les sessions de cet appareil ont été révoquées. Reconnectez-vous avec « mai login ».",
      ok: false,
    };
  }

  if (session.expiresAt.getTime() <= now.getTime()) {
    return {
      code: "session_expired",
      message:
        "Votre session CLI de 30 jours a expiré. Reconnectez-vous proprement avec « mai login » (vos conversations et votre appareil restent préservés).",
      ok: false,
    };
  }

  if (session.deviceId) {
    const [device] = await db
      .select({ revokedAt: cliDevice.revokedAt })
      .from(cliDevice)
      .where(eq(cliDevice.id, session.deviceId))
      .limit(1);
    if (device?.revokedAt) {
      await db
        .update(cliDeviceSession)
        .set({ revokedAt: now })
        .where(eq(cliDeviceSession.id, session.id));
      return {
        code: "session_revoked",
        message:
          "Cet appareil a été révoqué depuis mAI. Reconnectez-vous avec « mai login ».",
        ok: false,
      };
    }
  }

  // Relire l'état autoritaire du compte (is_blocked, tier, token_version).
  const sql = getRawClient();
  if (!sql) {
    return {
      code: "account_blocked",
      message: "Base de données indisponible pour vérifier votre session CLI.",
      ok: false,
    };
  }
  const rows = await sql`
    SELECT id, email, username, tier, is_blocked, token_version
    FROM users
    WHERE id::text = ${session.userId}
    LIMIT 1
  `;
  const account = rows[0] as
    | {
        id: string | number;
        email: string;
        username: string;
        tier: string | null;
        is_blocked: boolean | null;
        token_version: number | null;
      }
    | undefined;

  if (!account || account.is_blocked) {
    return {
      code: "account_blocked",
      message: "Ce compte n'est plus autorisé.",
      ok: false,
    };
  }

  // S-01 : mot de passe, e-mail, pseudonyme ou forfait modifié depuis
  // l'émission. Le jeton de rafraîchissement ne survit pas à ce changement.
  const accountTokenVersion = Number(account.token_version ?? 0);
  if (
    typeof session.tokenVersion === "number" &&
    session.tokenVersion !== accountTokenVersion
  ) {
    await db
      .update(cliDeviceSession)
      .set({ revokedAt: now })
      .where(eq(cliDeviceSession.id, session.id));
    return {
      code: "session_revoked",
      message:
        "Votre compte a été modifié depuis cette connexion. Reconnectez-vous avec « mai login ».",
      ok: false,
    };
  }

  // SEC-39 : rotation atomique du jeton de refresh à chaque usage (l'ancien est révoqué).
  const nextRefreshToken = `maicli_${randomBytes(32).toString("base64url")}`;
  const nextExpiry = new Date(now.getTime() + CLI_SESSION_TTL_MS);
  const rotated = await db
    .update(cliDeviceSession)
    .set({ revokedAt: now, lastUsedAt: now })
    .where(
      and(
        eq(cliDeviceSession.id, session.id),
        isNull(cliDeviceSession.revokedAt)
      )
    )
    .returning({ id: cliDeviceSession.id });

  if (rotated.length === 0) {
    // Course concurrente ou rejeu d'un jeton déjà utilisé : révocation de la famille.
    await db
      .update(cliDeviceSession)
      .set({ revokedAt: now })
      .where(
        and(
          eq(cliDeviceSession.userId, session.userId),
          ...(session.deviceId
            ? [eq(cliDeviceSession.deviceId, session.deviceId)]
            : []),
          isNull(cliDeviceSession.revokedAt)
        )
      );
    return {
      code: "session_revoked",
      message:
        "Conflit ou rejeu de jeton CLI détecté. Reconnectez-vous avec « mai login ».",
      ok: false,
    };
  }

  await db.insert(cliDeviceSession).values({
    deviceId: session.deviceId ?? null,
    expiresAt: nextExpiry,
    lastUsedAt: now,
    tokenHash: hashToken(nextRefreshToken),
    tokenVersion: accountTokenVersion,
    userId: session.userId,
  });

  const token = await signUserToken(
    {
      email: account.email,
      sub: String(account.id),
      tier: account.tier || "free",
      user_id: String(account.id),
      username: account.username,
    },
    { tokenVersion: accountTokenVersion }
  );

  return {
    deviceId: session.deviceId ?? null,
    expiresAt: nextExpiry.toISOString(),
    ok: true,
    refreshToken: nextRefreshToken,
    token,
    userId: String(account.id),
  };
}

export async function revokeCliDeviceSessions(params: {
  userId: string;
  deviceId?: string;
  refreshToken?: string;
}): Promise<number> {
  const db = await dbReady();
  const now = new Date();

  if (params.refreshToken) {
    const updated = await db
      .update(cliDeviceSession)
      .set({ revokedAt: now })
      .where(
        and(
          eq(cliDeviceSession.userId, params.userId),
          eq(cliDeviceSession.tokenHash, hashToken(params.refreshToken)),
          isNull(cliDeviceSession.revokedAt)
        )
      )
      .returning({ id: cliDeviceSession.id });
    return updated.length;
  }

  if (params.deviceId) {
    const updated = await db
      .update(cliDeviceSession)
      .set({ revokedAt: now })
      .where(
        and(
          eq(cliDeviceSession.userId, params.userId),
          eq(cliDeviceSession.deviceId, params.deviceId),
          isNull(cliDeviceSession.revokedAt)
        )
      )
      .returning({ id: cliDeviceSession.id });
    return updated.length;
  }

  const updated = await db
    .update(cliDeviceSession)
    .set({ revokedAt: now })
    .where(
      and(
        eq(cliDeviceSession.userId, params.userId),
        isNull(cliDeviceSession.revokedAt)
      )
    )
    .returning({ id: cliDeviceSession.id });
  return updated.length;
}

/**
 * Révoque toutes les sessions CLI d'un compte après une mutation sensible.
 * Un échec est journalisé sans annuler la mutation : la comparaison de
 * `tokenVersion` au rafraîchissement refuse de toute façon ces sessions.
 */
export async function revokeAllCliSessionsAfterAccountChange(
  userId: string
): Promise<void> {
  try {
    await revokeCliDeviceSessions({ userId });
  } catch (error) {
    console.warn(
      "[cli-session] révocation des sessions CLI impossible:",
      error instanceof Error ? error.message : "erreur inconnue"
    );
  }
}

export async function startBrowserLoginChallenge(params: {
  deviceName?: string;
  platform?: string;
}): Promise<{
  pollCode: string;
  userCode: string;
  expiresAt: string;
  verificationPath: string;
}> {
  const db = await dbReady();
  const pollCode = randomBytes(24).toString("base64url");
  const userCode = generateUserCode();
  const expiresAt = new Date(Date.now() + CLI_BROWSER_LOGIN_TTL_MS);

  await db.insert(cliBrowserLoginChallenge).values({
    codeHash: hashToken(pollCode),
    deviceName: params.deviceName?.slice(0, 120) ?? null,
    expiresAt,
    platform: params.platform?.slice(0, 32) ?? null,
    status: "pending",
    userCode,
  });

  return {
    expiresAt: expiresAt.toISOString(),
    pollCode,
    userCode,
    verificationPath: `/settings?tab=devices&cliLogin=${encodeURIComponent(userCode)}`,
  };
}

export async function approveBrowserLoginChallenge(params: {
  userCode: string;
  userId: string;
  userEmail: string;
  username: string;
  tier: string;
  tokenVersion?: number;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const db = await dbReady();
  const now = new Date();
  const normalizedCode = params.userCode.trim().toUpperCase();

  const [challenge] = await db
    .select()
    .from(cliBrowserLoginChallenge)
    .where(
      and(
        eq(cliBrowserLoginChallenge.userCode, normalizedCode),
        eq(cliBrowserLoginChallenge.status, "pending"),
        gt(cliBrowserLoginChallenge.expiresAt, now)
      )
    )
    .limit(1);

  if (!challenge) {
    return {
      message: "Code de connexion CLI invalide ou expiré.",
      ok: false,
    };
  }

  const accessToken = await signUserToken(
    {
      email: params.userEmail,
      sub: params.userId,
      tier: params.tier,
      user_id: params.userId,
      username: params.username,
    },
    { tokenVersion: params.tokenVersion ?? 0 }
  );
  const { refreshToken } = await issueCliDeviceSession({
    userId: params.userId,
  });

  const payload = JSON.stringify({
    email: params.userEmail,
    refreshToken,
    tier: params.tier,
    token: accessToken,
    username: params.username,
  });

  const updated = await db
    .update(cliBrowserLoginChallenge)
    .set({
      approvedAt: now,
      approvedByUserId: params.userId,
      issuedTokenEncrypted: encryptTunnelSecret(payload),
      status: "approved",
    })
    .where(
      and(
        eq(cliBrowserLoginChallenge.id, challenge.id),
        eq(cliBrowserLoginChallenge.status, "pending"),
        gt(cliBrowserLoginChallenge.expiresAt, now)
      )
    )
    .returning({ id: cliBrowserLoginChallenge.id });

  if (updated.length === 0) {
    return {
      message: "Code de connexion CLI déjà utilisé ou expiré.",
      ok: false,
    };
  }

  return { ok: true };
}

export async function pollBrowserLoginChallenge(pollCode: string): Promise<
  | { status: "pending" }
  | { status: "expired" | "denied" }
  | {
      status: "approved";
      token: string;
      refreshToken: string;
      email: string;
      username: string;
      tier: string;
    }
> {
  const db = await dbReady();
  const now = new Date();
  const [challenge] = await db
    .select()
    .from(cliBrowserLoginChallenge)
    .where(eq(cliBrowserLoginChallenge.codeHash, hashToken(pollCode.trim())))
    .limit(1);

  if (!challenge) {
    return { status: "expired" };
  }
  if (challenge.expiresAt.getTime() <= now.getTime()) {
    return { status: "expired" };
  }
  if (challenge.status === "denied") {
    return { status: "denied" };
  }
  if (challenge.status === "consumed") {
    return { status: "expired" };
  }
  if (challenge.status !== "approved" || !challenge.issuedTokenEncrypted) {
    return { status: "pending" };
  }

  // BUG-71 : décrypter et valider la charge utile AVANT de consommer le challenge
  // afin qu'un payload corrompu ou une erreur transitoire ne brûle pas le login.
  const preDecrypted = decryptTunnelSecret(challenge.issuedTokenEncrypted);
  if (!preDecrypted) {
    console.error("[cli-session] Échec décryptage charge utile challenge.");
    return { status: "expired" };
  }
  const preParsed = parseBrowserLoginPayload(preDecrypted);
  if (!preParsed) {
    console.error("[cli-session] Charge utile JSON de challenge invalide.");
    return { status: "expired" };
  }

  // Consommation atomique (anti-TOCTOU) : un seul poll concurrent peut
  // transitionner `approved` -> `consumed` et récupérer le jeton émis.
  const consumed = await db
    .update(cliBrowserLoginChallenge)
    .set({
      consumedAt: now,
      status: "consumed",
    })
    .where(
      and(
        eq(cliBrowserLoginChallenge.id, challenge.id),
        eq(cliBrowserLoginChallenge.status, "approved"),
        gt(cliBrowserLoginChallenge.expiresAt, now)
      )
    )
    .returning({
      issuedTokenEncrypted: cliBrowserLoginChallenge.issuedTokenEncrypted,
    });

  const won = consumed[0];
  if (!won?.issuedTokenEncrypted) {
    return { status: "expired" };
  }

  // Efface immédiatement le texte chiffré résiduel après lecture gagnante.
  await db
    .update(cliBrowserLoginChallenge)
    .set({ issuedTokenEncrypted: null })
    .where(eq(cliBrowserLoginChallenge.id, challenge.id))
    .catch((err) => {
      console.error("[cli-session] Échec purge ciphertext résiduel:", err);
    });

  return {
    email: preParsed.email,
    refreshToken: preParsed.refreshToken,
    status: "approved",
    tier: preParsed.tier,
    token: preParsed.token,
    username: preParsed.username,
  };
}
