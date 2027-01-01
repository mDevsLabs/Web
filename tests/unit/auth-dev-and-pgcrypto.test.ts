import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockDb = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  sqlCalls: [] as string[],
}));

vi.mock("@/lib/db/queries/connection", () => {
  const sql = async (strings: TemplateStringsArray, ..._values: unknown[]) => {
    const text = strings.join("?");
    mockDb.sqlCalls.push(text);
    if (text.includes("require_login_verification")) {
      return [{ require_login_verification: false }];
    }
    if (text.includes("FROM users")) {
      return mockDb.rows;
    }
    return [];
  };
  return {
    dbReady: async () => undefined,
    getRawClient: () => sql,
  };
});

vi.mock("@/lib/auth/account-state", () => ({
  syncAccountState: vi.fn(async () => undefined),
}));

vi.mock("@/lib/auth/totp", () => ({
  isUserTotpEnabled: vi.fn(async () => false),
}));

vi.mock("@/lib/auth/passkey/store", () => ({
  hasActiveUserPasskeys: vi.fn(async () => false),
}));

import {
  isLocalDevFallbackAllowed,
  readMaiJwtSecret,
} from "@/lib/auth/jwt-secret";
import {
  BCRYPT_ROUNDS,
  BCRYPT_TIMING_EQUALIZER_HASH,
  bcryptCostOfHash,
} from "@/lib/auth/password-hashing";
import { loginUser, verifyUserPasswordById } from "@/lib/auth/server/login";
import { sendVerificationEmail } from "@/lib/site/email";

const VALID_TEST_SECRET = "test-secret-for-dev-login-32-bytes!!";

describe("Correctif pgcrypto $2b$ et égaliseur de temps", () => {
  beforeEach(() => {
    mockDb.rows = [];
    mockDb.sqlCalls = [];
    vi.stubEnv("MAI_JWT_SECRET", VALID_TEST_SECRET);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("utilise un préfixe $2a$ compatible pgcrypto et bcryptjs pour TIMING_EQUALIZER_HASH", () => {
    expect(BCRYPT_TIMING_EQUALIZER_HASH.startsWith("$2a$12$")).toBe(true);
    expect(bcryptCostOfHash(BCRYPT_TIMING_EQUALIZER_HASH)).toBe(BCRYPT_ROUNDS);
  });

  it("valide un compte haché en $2b$ via le repli bcrypt.compare quand pg_password_valid vaut null", async () => {
    const hash2b = await bcrypt.hash("MotDePasseValide123!", 4);
    expect(hash2b.startsWith("$2b$")).toBe(true);

    mockDb.rows = [
      {
        avatar_url: null,
        email: "dev-user@example.test",
        id: "42",
        is_blocked: false,
        password_hash: hash2b,
        pg_password_valid: null,
        phone: "",
        tier: "Pro",
        token_version: 0,
        username: "devuser",
      },
    ];

    const res = await loginUser({
      identifier: "dev-user@example.test",
      password: "MotDePasseValide123!",
    });

    expect(res.success).toBe(true);
    if (!res.success) {
      throw new Error(`Connexion attendue en succès : ${res.error}`);
    }
    expect(res.token).toBeTruthy();
    expect(mockDb.sqlCalls[0]).toContain("LIKE '$2a$%'");
  });

  it("vérifie aussi un mot de passe $2b$ dans verifyUserPasswordById quand pg_valid vaut null", async () => {
    const hash2b = await bcrypt.hash("AutreSecret456!", 4);
    mockDb.rows = [
      {
        password_hash: hash2b,
        pg_valid: null,
      },
    ];

    await expect(verifyUserPasswordById("42", "AutreSecret456!")).resolves.toBe(
      true
    );
    await expect(
      verifyUserPasswordById("42", "MauvaisMotDePasse")
    ).resolves.toBe(false);
    expect(mockDb.sqlCalls[0]).toContain("LIKE '$2a$%'");
  });
});

describe("Secret JWT éphémère et OTP console strictement bornés au dev local", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("refuse le secret éphémère sous Vitest, CI, Vercel ou production", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("MAI_JWT_SECRET", "");
    vi.stubEnv("JWT_SECRET", "");
    // VITEST est actif pendant les tests unitaires : repli bloqué.
    expect(isLocalDevFallbackAllowed()).toBe(false);
    expect(readMaiJwtSecret()).toBeNull();
  });

  it("génère un secret éphémère de 32 octets uniquement en dev local sans secret explicite", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VITEST", "");
    vi.stubEnv("CI", "");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("MAI_JWT_SECRET", "");
    vi.stubEnv("JWT_SECRET", "");
    vi.stubEnv("MAI_DEV_EPHEMERAL_JWT_SECRET", "");

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const secret = readMaiJwtSecret();
    expect(secret).not.toBeNull();
    expect(secret?.byteLength).toBeGreaterThanOrEqual(32);

    // Un secret explicitement fourni mais trop court reste rejeté.
    vi.stubEnv("MAI_JWT_SECRET", "trop-court");
    expect(readMaiJwtSecret()).toBeNull();
    warnSpy.mockRestore();
  });

  it("journalise l'OTP de connexion en dev local sans SMTP, en masquant l'e-mail, et jamais pour le PIN", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VITEST", "");
    vi.stubEnv("CI", "");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("GOOGLE_SCRIPTS_URL", "");
    vi.stubEnv("GOOGLE_SCRIPT_URL", "");
    vi.stubEnv("GMAIL_USER", "");
    vi.stubEnv("GMAIL_APP_PASSWORD", "");

    const warnings: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => {
      warnings.push(args.map((arg) => String(arg)).join(" "));
    });

    await sendVerificationEmail("alice@example.test", "654321", "login");
    const loginLog = warnings.join("\n");
    expect(loginLog).toContain("654321");
    expect(loginLog).toContain("al***@example.test");
    expect(loginLog).not.toContain("alice@example.test");

    warnings.length = 0;
    await sendVerificationEmail("alice@example.test", "999888", "reset_pin");
    expect(warnings.join("\n")).not.toContain("999888");
  });
});
