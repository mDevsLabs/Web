import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const sendVerificationEmailMock = vi.fn().mockResolvedValue(true);
vi.mock("@/lib/site/email", () => ({
  sendVerificationEmail: (...args: unknown[]) =>
    sendVerificationEmailMock(...args),
}));

const regenerateVerificationCodeMock = vi.fn(async (..._args: unknown[]) => ({
  code: "654321",
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
}));

vi.mock("@/lib/auth/verification", () => ({
  generateVerificationCode: vi.fn(async () => "123456"),
  regenerateVerificationCode: (...args: unknown[]) =>
    regenerateVerificationCodeMock(...args),
  verifyVerificationCode: vi.fn(async () => true),
}));

const invalidatePersistedTierMock = vi.fn();
vi.mock("@/lib/db/users", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/users")>();
  return {
    ...actual,
    invalidatePersistedTier: (...args: [string]) => {
      invalidatePersistedTierMock(...args);
      return actual.invalidatePersistedTier(...args);
    },
    invalidatePersistedTierAsync: async (...args: [string]) => {
      invalidatePersistedTierMock(...args);
      return actual.invalidatePersistedTierAsync(...args);
    },
  };
});

let currentDbTier = "Max";
const executedQueries: string[] = [];

const makeRunner = () => {
  const runner = (strings: TemplateStringsArray, ..._values: unknown[]) => {
    const sql = strings.join("?");
    executedQueries.push(sql);
    if (sql.includes("FROM subscription_codes")) {
      return Promise.resolve([]);
    }
    if (sql.includes("FROM verification_codes")) {
      // Demande créée il y a 2 minutes (> 1 min pour passer le cooldown).
      return Promise.resolve([
        {
          attempts: 0,
          expires_at: new Date(Date.now() + 8 * 60_000).toISOString(),
        },
      ]);
    }
    if (
      sql.includes("SELECT tier FROM users") ||
      sql.includes("id::text AS id, tier")
    ) {
      return Promise.resolve([{ id: "42", tier: currentDbTier }]);
    }
    if (sql.includes("SET token_version")) {
      return Promise.resolve([{ token_version: 2 }]);
    }
    if (sql.includes("UPDATE users") && sql.includes("SET tier")) {
      return Promise.resolve([
        {
          avatar_url: null,
          email: "alice@example.com",
          id: "42",
          phone: "",
          username: "alice",
        },
      ]);
    }
    return Promise.resolve([]);
  };
  runner.unsafe = (query: string) => {
    executedQueries.push(query);
    if (query.includes("FROM users")) {
      return Promise.resolve([{ id: "42", tier: currentDbTier }]);
    }
    return Promise.resolve([]);
  };
  return runner;
};

vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: vi.fn().mockResolvedValue(undefined),
  getRawClient: () => makeRunner(),
}));

vi.mock("@/lib/db/queries", () => ({
  dbReady: vi.fn().mockResolvedValue(undefined),
  getRawClient: () => makeRunner(),
}));

import { createOtpChallengeToken } from "@/lib/auth/otp-challenge";
import {
  redeemUpgradeCodeForUser,
  resendVerificationCodeUser,
} from "@/lib/auth/server-auth";
import { getPersistedTier, invalidatePersistedTierAsync } from "@/lib/db/users";

describe("F-08 — rachat amont /verify-code protégé contre rétrogradation et avec bump token_version", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    executedQueries.length = 0;
    sendVerificationEmailMock.mockClear();
    invalidatePersistedTierMock.mockClear();
    process.env.MAI_JWT_SECRET = "test-secret-test-secret-test-secret-32";
    process.env.MAI_API_URL = "https://upstream.mai.test";
    process.env.MAI_PLUS_CODE = "";
    process.env.MAI_PRO_CODE = "";
    process.env.MAI_MAX_CODE = "";
  });

  afterEach(() => {
    process.env = { ...prevEnv };
    vi.unstubAllGlobals();
  });

  it("refuse qu'un code Plus retourné par l'amont rétrograde un compte Max", async () => {
    currentDbTier = "Max";
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ success: true, tier: "Plus", token: "old-tok" }),
            { status: 200 }
          )
      )
    );

    const res = await redeemUpgradeCodeForUser({
      code: "UPSTREAM-PLUS",
      email: "alice@example.com",
      sessionToken: "sess-tok",
      userId: "42",
    });

    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.code).toBe("downgrade_refused");
    }
    expect(
      executedQueries.some(
        (q) => q.includes("UPDATE users") && q.includes("SET tier")
      )
    ).toBe(false);
  });

  it("incrémente token_version, invalide le cache de forfait et réémet un jeton après upgrade amont", async () => {
    currentDbTier = "Free";
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              success: true,
              tier: "Plus",
              token: "upstream-tok",
            }),
            { status: 200 }
          )
      )
    );

    const res = await redeemUpgradeCodeForUser({
      code: "UPSTREAM-PLUS",
      email: "alice@example.com",
      sessionToken: "sess-tok",
      userId: "42",
    });

    expect(res.success).toBe(true);
    expect(executedQueries.some((q) => q.includes("SET token_version"))).toBe(
      true
    );
    expect(invalidatePersistedTierMock).toHaveBeenCalledWith("42");
  });
});

describe("F-19 — renvoi d'OTP sans challenge signé refusé", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    sendVerificationEmailMock.mockClear();
    regenerateVerificationCodeMock.mockClear();
    process.env.MAI_JWT_SECRET = "test-secret-test-secret-test-secret-32";
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it("refuse resendVerificationCodeUser sans challenge signé valide", async () => {
    const res = await resendVerificationCodeUser({
      action: "login",
      email: "alice@example.com",
    });

    expect(res.success).toBe(false);
    if (!res.success) {
      expect(["auth_required", "access_denied"]).toContain(res.code);
    }
    expect(regenerateVerificationCodeMock).not.toHaveBeenCalled();
    expect(sendVerificationEmailMock).not.toHaveBeenCalled();
  });

  it("refuse un challenge signé pour un autre e-mail ou une autre action, et accepte le bon challenge", async () => {
    const wrongEmailChallenge = await createOtpChallengeToken({
      action: "login",
      email: "bob@example.com",
    });
    const wrongActionChallenge = await createOtpChallengeToken({
      action: "register",
      email: "alice@example.com",
    });

    const wrongEmailRes = await resendVerificationCodeUser({
      action: "login",
      challengeToken: wrongEmailChallenge,
      email: "alice@example.com",
    });
    expect(wrongEmailRes.success).toBe(false);

    const wrongActionRes = await resendVerificationCodeUser({
      action: "login",
      challengeToken: wrongActionChallenge,
      email: "alice@example.com",
    });
    expect(wrongActionRes.success).toBe(false);
    expect(sendVerificationEmailMock).not.toHaveBeenCalled();

    const validChallenge = await createOtpChallengeToken({
      action: "login",
      email: "alice@example.com",
    });
    const okRes = await resendVerificationCodeUser({
      action: "login",
      challengeToken: validChallenge,
      email: "alice@example.com",
    });
    expect(okRes.success).toBe(true);
    expect(regenerateVerificationCodeMock).toHaveBeenCalledTimes(1);
    expect(sendVerificationEmailMock).toHaveBeenCalledTimes(1);
  });
});

describe("F-07 — invalidation explicite du cache de forfait", () => {
  it("retourne immédiatement le nouveau tier après mutation et invalidation", async () => {
    currentDbTier = "Max";
    await invalidatePersistedTierAsync("42");
    const first = await getPersistedTier({ userId: "42" });
    expect(first).toEqual({ ok: true, tier: "max" });

    currentDbTier = "Free";
    // Avant invalidation : en cache.
    const cached = await getPersistedTier({ userId: "42" });
    expect(cached).toEqual({ ok: true, tier: "max" });

    await invalidatePersistedTierAsync("42");
    const after = await getPersistedTier({ userId: "42" });
    expect(after).toEqual({ ok: true, tier: "free" });
  });
});
