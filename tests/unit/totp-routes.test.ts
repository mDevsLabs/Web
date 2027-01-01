import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORIGINAL_MCP_KEY = process.env.MCP_ENCRYPTION_KEY;
const ORIGINAL_JWT_SECRET = process.env.MAI_JWT_SECRET;

type StoredTotpRow = {
  backupCodes: string[];
  createdAt: Date;
  lastUsedStep: number | null;
  secret: string;
  userId: string;
  verified: boolean;
  verifiedAt: Date | null;
};

describe("Routes TOTP, anti-rejeu, ré-enrôlement protégé et codes 10×40", () => {
  let storedRow: StoredTotpRow | null = null;
  let cookieJar = new Map<string, string>();
  let sessionCookieSet: string | null = null;
  let mockUser: { email: string; id: string; username: string } | null = {
    email: "alice@exemple.fr",
    id: "user-alice",
    username: "alice",
  };
  let mockPasswordValid = false;

  beforeEach(() => {
    storedRow = null;
    cookieJar = new Map();
    sessionCookieSet = null;
    mockUser = {
      email: "alice@exemple.fr",
      id: "user-alice",
      username: "alice",
    };
    mockPasswordValid = false;
    process.env.MCP_ENCRYPTION_KEY =
      "cle-maitresse-totp-routes-test-minimum-32-octets!!";
    process.env.MAI_JWT_SECRET =
      "secret-jwt-totp-challenge-test-minimum-32-octets!!";
    vi.resetModules();

    vi.doMock("next/headers", () => ({
      cookies: async () => ({
        delete: (name: string) => {
          cookieJar.delete(name);
        },
        get: (name: string) => {
          const value = cookieJar.get(name);
          return value === undefined ? undefined : { name, value };
        },
        set: (name: string, value: string) => {
          cookieJar.set(name, value);
        },
      }),
    }));

    vi.doMock("@/lib/auth/require-user", () => ({
      requireSensitiveUser: async () =>
        mockUser ? { user: mockUser, userId: mockUser.id } : null,
      requireUser: async () =>
        mockUser ? { user: mockUser, userId: mockUser.id } : null,
      unauthorizedResponse: () =>
        Response.json({ code: "unauthorized" }, { status: 401 }),
    }));

    vi.doMock("@/lib/auth/session", () => ({
      setMaiSessionToken: async (token: string) => {
        sessionCookieSet = token;
      },
    }));

    vi.doMock("@/lib/auth/server-auth", () => ({
      completeTotpLoginSession: async ({ userId }: { userId: string }) => ({
        success: true,
        tier: "Free",
        token: `jwt-final-${userId}`,
      }),
      verifyUserPasswordById: async () => mockPasswordValid,
    }));

    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: async () => ({
        delete: () => ({
          where: () => ({
            returning: async () => {
              if (!storedRow) {
                return [];
              }
              const removed = storedRow;
              storedRow = null;
              return [{ userId: removed.userId }];
            },
          }),
        }),
        insert: () => ({
          values: (row: Omit<StoredTotpRow, "createdAt">) => ({
            onConflictDoUpdate: () => ({
              returning: async () => {
                storedRow = { ...row, createdAt: new Date() };
                return [storedRow];
              },
            }),
          }),
        }),
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => (storedRow ? [storedRow] : []),
            }),
          }),
        }),
        update: () => ({
          set: (patch: Partial<StoredTotpRow>) => ({
            where: () => ({
              returning: async () => {
                if (!storedRow) {
                  return [];
                }
                storedRow = { ...storedRow, ...patch };
                return [storedRow];
              },
            }),
          }),
        }),
      }),
    }));
  });

  afterEach(async () => {
    const rl = await import("@/lib/ratelimit");
    rl.clearKeyedRateLimitsForTests();
    if (ORIGINAL_MCP_KEY === undefined) {
      delete process.env.MCP_ENCRYPTION_KEY;
    } else {
      process.env.MCP_ENCRYPTION_KEY = ORIGINAL_MCP_KEY;
    }
    if (ORIGINAL_JWT_SECRET === undefined) {
      delete process.env.MAI_JWT_SECRET;
    } else {
      process.env.MAI_JWT_SECRET = ORIGINAL_JWT_SECRET;
    }
    vi.restoreAllMocks();
  });

  function sameOriginPost(url: string, body?: unknown): Request {
    return new Request(url, {
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        "content-type": "application/json",
        origin: "https://mai.example",
        "sec-fetch-site": "same-origin",
      },
      method: "POST",
    });
  }

  it("refuse l'enrôlement avec 503 explicite si MCP_ENCRYPTION_KEY est absent", async () => {
    delete process.env.MCP_ENCRYPTION_KEY;
    const { POST: enrollPost } = await import(
      "@/app/(auth)/api/auth/totp/enroll/route"
    );
    const res = await enrollPost(
      sameOriginPost("https://mai.example/api/auth/totp/enroll")
    );
    expect(res.status).toBe(503);
    const json = (await res.json()) as { message: string };
    expect(json.message).toContain(
      "La double authentification est momentanément indisponible"
    );
  });

  it("exécute le cycle complet avec 10 codes de 40 caractères, anti-rejeu, ré-enrôlement protégé et régénération par mot de passe", async () => {
    const { GET: statusGet } = await import(
      "@/app/(auth)/api/auth/totp/status/route"
    );
    const { POST: enrollPost } = await import(
      "@/app/(auth)/api/auth/totp/enroll/route"
    );
    const { POST: verifyPost } = await import(
      "@/app/(auth)/api/auth/totp/verify/route"
    );
    const { POST: challengePost } = await import(
      "@/app/(auth)/api/auth/totp/challenge/route"
    );
    const { POST: disablePost } = await import(
      "@/app/(auth)/api/auth/totp/disable/route"
    );
    const { POST: regeneratePost } = await import(
      "@/app/(auth)/api/auth/totp/backup-codes/regenerate/route"
    );
    const { generateTotpCode, verifyUserTotp } = await import(
      "@/lib/auth/totp"
    );
    const { createTotpChallengeToken, TOTP_CHALLENGE_COOKIE } = await import(
      "@/lib/auth/otp-challenge"
    );

    // 1. Enrôlement initial : 10 codes de 40 caractères (47 avec tirets)
    const enrollRes = await enrollPost(
      sameOriginPost("https://mai.example/api/auth/totp/enroll")
    );
    expect(enrollRes.status).toBe(200);
    const enrollJson = (await enrollRes.json()) as {
      backupCodes: string[];
      otpauthUrl: string;
      qrDataUrl: string;
      secret: string;
    };
    expect(enrollJson.backupCodes).toHaveLength(10);
    expect(enrollJson.backupCodes[0]).toHaveLength(47);
    expect(enrollJson.qrDataUrl.startsWith("data:image/png;base64,")).toBe(
      true
    );

    // 2. Status n'expose jamais le secret ni les codes
    const statusRes = await statusGet();
    const statusJson = (await statusRes.json()) as Record<string, unknown>;
    expect(statusJson.enrolled).toBe(true);
    expect(statusJson.verified).toBe(false);
    expect(statusJson.recoveryCodesTotal).toBe(10);
    expect(statusJson.secret).toBeUndefined();
    expect(statusJson.backupCodes).toBeUndefined();

    // 3. Activation via un code TOTP valide
    const validCode = generateTotpCode(enrollJson.secret);
    const verifyRes = await verifyPost(
      sameOriginPost("https://mai.example/api/auth/totp/verify", {
        code: validCode,
      })
    );
    expect(verifyRes.status).toBe(200);
    expect(storedRow?.verified).toBe(true);
    expect(storedRow?.lastUsedStep).not.toBeNull();

    // 3b. Anti-rejeu : même pas de temps refusé, pas suivant accepté
    const replayed = await verifyUserTotp({
      code: validCode,
      requireVerified: true,
      userId: "user-alice",
    });
    expect(replayed).toBe(false);

    const nextStepMs = Date.now() + 30_000;
    const nextCode = generateTotpCode(enrollJson.secret, nextStepMs);
    const nextAccepted = await verifyUserTotp({
      code: nextCode,
      requireVerified: true,
      timestampMs: nextStepMs,
      userId: "user-alice",
    });
    expect(nextAccepted).toBe(true);

    // 3c. Verrouillage enroll : refus 403 sans preuve si la 2FA est déjà vérifiée
    const blockedEnroll = await enrollPost(
      sameOriginPost("https://mai.example/api/auth/totp/enroll")
    );
    expect(blockedEnroll.status).toBe(403);
    expect(storedRow?.verified).toBe(true);

    // 4. Challenge refusé sans cookie de challenge
    const noCookieRes = await challengePost(
      sameOriginPost("https://mai.example/api/auth/totp/challenge", {
        code: validCode,
      })
    );
    expect(noCookieRes.status).toBe(401);

    // 5. Challenge refusé avec un mauvais code puis accepté avec un code de récupération 40 car. (usage unique)
    const token = await createTotpChallengeToken({
      email: "alice@exemple.fr",
      userId: "user-alice",
    });
    expect(token).toBeTruthy();
    cookieJar.set(TOTP_CHALLENGE_COOKIE, token!);

    const wrongRes = await challengePost(
      sameOriginPost("https://mai.example/api/auth/totp/challenge", {
        code: "000000",
      })
    );
    expect(wrongRes.status).toBe(401);
    expect(sessionCookieSet).toBeNull();

    const backupCode = enrollJson.backupCodes[0];
    const okBackupRes = await challengePost(
      sameOriginPost("https://mai.example/api/auth/totp/challenge", {
        code: backupCode,
      })
    );
    expect(okBackupRes.status).toBe(200);
    expect(sessionCookieSet).toBe("jwt-final-user-alice");

    // Rejeu du même code de récupération refusé
    cookieJar.set(TOTP_CHALLENGE_COOKIE, token!);
    sessionCookieSet = null;
    const replayBackupRes = await challengePost(
      sameOriginPost("https://mai.example/api/auth/totp/challenge", {
        code: backupCode,
      })
    );
    expect(replayBackupRes.status).toBe(401);
    expect(sessionCookieSet).toBeNull();

    // 6. Régénération des codes : mot de passe OBLIGATOIRE (code TOTP seul refusé)
    const totpOnlyRegen = await regeneratePost(
      sameOriginPost(
        "https://mai.example/api/auth/totp/backup-codes/regenerate",
        { code: generateTotpCode(enrollJson.secret) }
      )
    );
    expect(totpOnlyRegen.status).toBe(400);

    mockPasswordValid = false;
    const wrongPassRegen = await regeneratePost(
      sameOriginPost(
        "https://mai.example/api/auth/totp/backup-codes/regenerate",
        { password: "bad-password" }
      )
    );
    expect(wrongPassRegen.status).toBe(403);

    mockPasswordValid = true;
    const okRegen = await regeneratePost(
      sameOriginPost(
        "https://mai.example/api/auth/totp/backup-codes/regenerate",
        { password: "correct-password" }
      )
    );
    expect(okRegen.status).toBe(200);
    const regenJson = (await okRegen.json()) as { backupCodes: string[] };
    expect(regenJson.backupCodes).toHaveLength(10);
    expect(regenJson.backupCodes[0]).toHaveLength(47);

    // 7. Remplacement autorisé avec preuve valide
    const replaceRes = await enrollPost(
      sameOriginPost("https://mai.example/api/auth/totp/enroll", {
        password: "correct-password",
      })
    );
    expect(replaceRes.status).toBe(200);
    expect(storedRow?.verified).toBe(false);
    expect(storedRow?.lastUsedStep).toBeNull();

    // 8. Désactivation refusée sans garde (mauvais mot de passe) puis acceptée avec mot de passe valide
    mockPasswordValid = false;
    const badDisable = await disablePost(
      sameOriginPost("https://mai.example/api/auth/totp/disable", {
        password: "wrong-password",
      })
    );
    expect(badDisable.status).toBe(403);
    expect(storedRow).not.toBeNull();

    mockPasswordValid = true;
    const okDisable = await disablePost(
      sameOriginPost("https://mai.example/api/auth/totp/disable", {
        password: "correct-password",
      })
    );
    expect(okDisable.status).toBe(200);
    expect(storedRow).toBeNull();
  });

  it("refuse les mutations cross-origin en 403", async () => {
    const { POST: enrollPost } = await import(
      "@/app/(auth)/api/auth/totp/enroll/route"
    );
    const res = await enrollPost(
      new Request("https://mai.example/api/auth/totp/enroll", {
        headers: {
          origin: "https://evil.example",
          "sec-fetch-site": "cross-site",
        },
        method: "POST",
      })
    );
    expect(res.status).toBe(403);
  });

  it("réaligne un last_used_step aberrant dans le futur et retourne 503 si le secret est indéchiffrable", async () => {
    const { POST: enrollPost } = await import(
      "@/app/(auth)/api/auth/totp/enroll/route"
    );
    const { POST: verifyPost } = await import(
      "@/app/(auth)/api/auth/totp/verify/route"
    );
    const { POST: challengePost } = await import(
      "@/app/(auth)/api/auth/totp/challenge/route"
    );
    const { generateTotpCode } = await import("@/lib/auth/totp");
    const { createTotpChallengeToken, TOTP_CHALLENGE_COOKIE } = await import(
      "@/lib/auth/otp-challenge"
    );

    const enrollRes = await enrollPost(
      sameOriginPost("https://mai.example/api/auth/totp/enroll")
    );
    const enrollJson = (await enrollRes.json()) as { secret: string };
    const now = Date.now();
    await verifyPost(
      sameOriginPost("https://mai.example/api/auth/totp/verify", {
        code: generateTotpCode(enrollJson.secret, now),
      })
    );

    // Simule un last_used_step corrompu très loin dans le futur (ex. horloge avancée)
    if (storedRow) {
      storedRow = {
        ...storedRow,
        lastUsedStep: Math.floor(now / 30_000) + 500,
      };
    }
    const token = await createTotpChallengeToken({
      email: "alice@exemple.fr",
      userId: "user-alice",
    });
    expect(token).toBeTruthy();
    if (token) {
      cookieJar.set(TOTP_CHALLENGE_COOKIE, token);
    }

    const healedRes = await challengePost(
      sameOriginPost("https://mai.example/api/auth/totp/challenge", {
        code: generateTotpCode(enrollJson.secret, now),
      })
    );
    expect(healedRes.status).toBe(200);
    expect(sessionCookieSet).toBe("jwt-final-user-alice");

    // Simule une clé MCP_ENCRYPTION_KEY différente (secret stocké indéchiffrable)
    process.env.MCP_ENCRYPTION_KEY =
      "autre-cle-maitresse-totp-incompatible-minimum-32-octets!!";
    if (token) {
      cookieJar.set(TOTP_CHALLENGE_COOKIE, token);
    }
    sessionCookieSet = null;
    const undecryptableRes = await challengePost(
      sameOriginPost("https://mai.example/api/auth/totp/challenge", {
        code: generateTotpCode(enrollJson.secret, now + 60_000),
      })
    );
    expect(undecryptableRes.status).toBe(503);
    expect(sessionCookieSet).toBeNull();
  });
});
