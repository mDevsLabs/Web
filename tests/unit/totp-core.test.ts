import { describe, expect, it } from "vitest";
import {
  buildTotpOtpauthUrl,
  formatTotpSecret,
  generateTotpCode,
  generateTotpSecret,
  getTotpStep,
  verifyTotpCodeWithStep,
} from "@/lib/auth/totp/core";
import {
  BACKUP_CODE_ALPHABET,
  BACKUP_CODE_COUNT,
  BACKUP_CODE_LENGTH,
  BACKUP_CODE_MAX_INPUT_LENGTH,
  generateRecoveryCodes,
  hashTotpBackupCode,
  normalizeBackupCode,
  verifyTotpBackupCodeHash,
} from "@/lib/auth/totp/recovery-codes";
import {
  buildRecoveryCodesFileContent,
  RECOVERY_CODES_FILENAME,
} from "@/lib/auth/totp/recovery-file";
import {
  totpChallengeCodeSchema,
  totpRegenerateSchema,
} from "@/lib/auth/totp/validation";

describe("TOTP core (RFC 6238) & compatibilité applications", () => {
  it("produit le vecteur officiel RFC 6238 SHA-1 (6 chiffres, 30s)", () => {
    // Clé ASCII "12345678901234567890" encodée en Base32.
    const rfcSecretBase32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(generateTotpCode(rfcSecretBase32, 59 * 1000)).toBe("287082");
    expect(generateTotpCode(rfcSecretBase32, 1_111_111_109 * 1000)).toBe(
      "081804"
    );
    expect(generateTotpCode(rfcSecretBase32, 1_234_567_890 * 1000)).toBe(
      "005924"
    );
  });

  it("génère un secret Base32 160 bits sans padding et formate par blocs de 4", () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(secret).not.toContain("=");
    expect(formatTotpSecret(secret).split(" ")).toHaveLength(8);
  });

  it("construit une URI otpauth:// RFC 3986 compatible Microsoft / Google / Apple", () => {
    const url = buildTotpOtpauthUrl({
      accountLabel: "alice@exemple.fr",
      issuer: "mAI Web",
      secret: "JBSWY3DPEHPK3PXP==",
    });
    expect(url).toBe(
      "otpauth://totp/mAI%20Web:alice%40exemple.fr?secret=JBSWY3DPEHPK3PXP&issuer=mAI%20Web&algorithm=SHA1&digits=6&period=30"
    );
    expect(url).not.toContain("+");
  });

  it("retourne le pas de temps exact dans la fenêtre ±2 et accepte espaces/tirets", () => {
    const secret = generateTotpSecret();
    const now = 1_800_000_000_000;
    const expectedStep = getTotpStep(now);
    const code = generateTotpCode(secret, now);

    const match = verifyTotpCodeWithStep(secret, code, {
      timestampMs: now + 30_000,
    });
    expect(match).toEqual({ matched: true, step: expectedStep });

    // Fenêtre ±2 (±60 s) et normalisation des espaces/tirets
    const formattedCode = `${code.slice(0, 3)} ${code.slice(3)}`;
    expect(
      verifyTotpCodeWithStep(secret, formattedCode, {
        timestampMs: now + 60_000,
      })
    ).toEqual({ matched: true, step: expectedStep });

    expect(
      verifyTotpCodeWithStep(secret, "abcdef", { timestampMs: now })
    ).toEqual({ matched: false, step: null });
  });
});

describe("Codes de récupération (10 × 40 caractères)", () => {
  it("génère 10 codes uniques de 40 caractères sans ambiguïté formatés 8×5", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(BACKUP_CODE_COUNT);
    expect(new Set(codes).size).toBe(BACKUP_CODE_COUNT);

    const allowed = new Set(BACKUP_CODE_ALPHABET.split(""));
    for (const code of codes) {
      const groups = code.split("-");
      expect(groups).toHaveLength(8);
      expect(groups.every((group) => group.length === 5)).toBe(true);
      const normalized = normalizeBackupCode(code);
      expect(normalized).toHaveLength(BACKUP_CODE_LENGTH);
      for (const ch of normalized) {
        expect(allowed.has(ch)).toBe(true);
      }
      expect(code.length).toBeLessThanOrEqual(BACKUP_CODE_MAX_INPUT_LENGTH);
    }
  });

  it("accepte casse, espaces et tirets lors de la vérification scrypt", async () => {
    const [code] = generateRecoveryCodes(1);
    const hash = await hashTotpBackupCode(code);

    expect(await verifyTotpBackupCodeHash(code, hash)).toBe(true);
    expect(await verifyTotpBackupCodeHash(code.toLowerCase(), hash)).toBe(true);
    expect(
      await verifyTotpBackupCodeHash(code.replaceAll("-", " "), hash)
    ).toBe(true);
    expect(await verifyTotpBackupCodeHash("WRONG-CODE", hash)).toBe(false);
  });

  it("produit un fichier texte téléchargeable complet", () => {
    const codes = generateRecoveryCodes();
    const content = buildRecoveryCodesFileContent({
      accountLabel: "alice@exemple.fr",
      codes,
      generatedAt: new Date("2026-12-21T18:00:00.000Z"),
    });
    expect(RECOVERY_CODES_FILENAME).toMatch(/\.txt$/);
    expect(content).toContain("alice@exemple.fr");
    expect(content).toContain("40 caractères");
    expect(content).toContain(`01. ${codes[0]}`);
    expect(content).toContain(`10. ${codes[9]}`);
  });

  it("valide les bornes Zod (40+ car. pour challenge, mot de passe obligatoire pour regenerate)", () => {
    const [code] = generateRecoveryCodes(1);
    expect(totpChallengeCodeSchema.safeParse({ code }).success).toBe(true);
    expect(totpChallengeCodeSchema.safeParse({ code: "123456" }).success).toBe(
      true
    );
    expect(
      totpChallengeCodeSchema.safeParse({ code: "A".repeat(97) }).success
    ).toBe(false);

    expect(totpRegenerateSchema.safeParse({ code: "123456" }).success).toBe(
      false
    );
    expect(totpRegenerateSchema.safeParse({}).success).toBe(false);
    expect(
      totpRegenerateSchema.safeParse({ password: "secret-password" }).success
    ).toBe(true);
  });
});
