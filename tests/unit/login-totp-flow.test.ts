import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORIGINAL_JWT_SECRET = process.env.MAI_JWT_SECRET;

describe("Connexion avec 2FA TOTP active (remplace l'OTP e-mail)", () => {
  const sendVerificationEmail = vi.fn(async () => undefined);
  const generateVerificationCode = vi.fn(async () => "123456");
  const isUserTotpEnabled = vi.fn(async () => true);

  let passwordHash = "";

  beforeEach(async () => {
    process.env.MAI_JWT_SECRET =
      "secret-jwt-login-totp-flow-minimum-32-octets!!!!!!";
    vi.resetModules();
    sendVerificationEmail.mockClear();
    generateVerificationCode.mockClear();
    isUserTotpEnabled.mockReset();
    isUserTotpEnabled.mockResolvedValue(true);
    passwordHash = await bcrypt.hash("MotDePasseValide123!", 4);

    vi.doMock("@/lib/auth/totp", () => ({
      isUserTotpEnabled,
    }));
    vi.doMock("@/lib/auth/verification", () => ({
      generateVerificationCode,
      verifyVerificationCode: vi.fn(async () => false),
    }));
    vi.doMock("@/lib/site/email", () => ({
      sendVerificationEmail,
    }));
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: async () => undefined,
      getRawClient: () => async (strings: TemplateStringsArray) => {
        const query = strings.join(" ");
        if (query.includes("require_login_verification")) {
          return [{ require_login_verification: true }];
        }
        return [
          {
            avatar_url: null,
            email: "alice@exemple.fr",
            id: "user-alice",
            is_blocked: false,
            password_hash: passwordHash,
            phone: null,
            tier: "Free",
            token_version: 0,
            username: "alice",
          },
        ];
      },
    }));
  });

  afterEach(() => {
    if (ORIGINAL_JWT_SECRET === undefined) {
      delete process.env.MAI_JWT_SECRET;
    } else {
      process.env.MAI_JWT_SECRET = ORIGINAL_JWT_SECRET;
    }
    vi.restoreAllMocks();
  });

  it("retourne totp_required sans envoyer d'OTP e-mail lorsque la 2FA est active", async () => {
    const { loginUser } = await import("@/lib/auth/server/login");
    const result = await loginUser({
      identifier: "alice@exemple.fr",
      password: "MotDePasseValide123!",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.status).toBe("totp_required");
      expect(result.totpChallengeToken).toBeTruthy();
    }
    expect(generateVerificationCode).not.toHaveBeenCalled();
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it("échoue en service_unavailable si l'état TOTP est illisible (fail-closed)", async () => {
    isUserTotpEnabled.mockRejectedValueOnce(
      new Error("totp_state_unavailable")
    );
    const { loginUser } = await import("@/lib/auth/server/login");
    const result = await loginUser({
      identifier: "alice@exemple.fr",
      password: "MotDePasseValide123!",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("service_unavailable");
    }
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });
});
