import { describe, expect, it, vi } from "vitest";
import {
  isStrictSixDigitCode,
  preventInvalidRecoveryKeyDown,
  preventNonDigitKeyDown,
  sanitizeRecoveryCodeInput,
  sanitizeSixDigitCode,
} from "@/lib/auth/code-input";
import {
  totpChallengeCodeSchema,
  totpVerifyCodeSchema,
} from "@/lib/auth/totp/validation";

describe("Validation et nettoyage stricts des codes OTP e-mail et TOTP", () => {
  it("nettoie un code 6 chiffres en retirant lettres, tirets, parenthèses et chiffres excédentaires", () => {
    expect(sanitizeSixDigitCode("- ( 12a34b56789 -")).toBe("123456");
    expect(sanitizeSixDigitCode("1234567")).toBe("123456");
    expect(sanitizeSixDigitCode("abcdef")).toBe("");
    expect(isStrictSixDigitCode("123456")).toBe(true);
    expect(isStrictSixDigitCode("1234567")).toBe(false);
    expect(isStrictSixDigitCode("12345a")).toBe(false);
    expect(isStrictSixDigitCode("- ( - - - -")).toBe(false);
  });

  it("bloque au clavier tout caractère non numérique hors raccourcis et navigation", () => {
    const blocked = (key: string, opts?: Partial<{ ctrlKey: boolean }>) => {
      const preventDefault = vi.fn();
      preventNonDigitKeyDown({
        altKey: false,
        ctrlKey: opts?.ctrlKey ?? false,
        key,
        metaKey: false,
        preventDefault,
      });
      return preventDefault.mock.calls.length > 0;
    };

    expect(blocked("5")).toBe(false);
    expect(blocked("Backspace")).toBe(false);
    expect(blocked("v", { ctrlKey: true })).toBe(false);
    expect(blocked("-")).toBe(true);
    expect(blocked("(")).toBe(true);
    expect(blocked("a")).toBe(true);
    expect(blocked(" ")).toBe(true);
  });

  it("filtre strictement les codes de récupération sur [A-Z0-9-] en majuscules", () => {
    expect(sanitizeRecoveryCodeInput("ab234-(cd567)!")).toBe("AB234-CD567");

    const preventDefault = vi.fn();
    preventInvalidRecoveryKeyDown({
      altKey: false,
      ctrlKey: false,
      key: "(",
      metaKey: false,
      preventDefault,
    });
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it("impose exactement 6 chiffres sur totpVerifyCodeSchema", () => {
    expect(totpVerifyCodeSchema.safeParse({ code: "123456" }).success).toBe(
      true
    );
    expect(totpVerifyCodeSchema.safeParse({ code: "1234567" }).success).toBe(
      false
    );
    expect(totpVerifyCodeSchema.safeParse({ code: "12345a" }).success).toBe(
      false
    );
    expect(totpVerifyCodeSchema.safeParse({ code: "- ( ---" }).success).toBe(
      false
    );
  });

  it("refuse les symboles et les codes numériques > 6 chiffres sur totpChallengeCodeSchema tout en acceptant les codes de récupération", () => {
    expect(totpChallengeCodeSchema.safeParse({ code: "123456" }).success).toBe(
      true
    );
    expect(
      totpChallengeCodeSchema.safeParse({
        code: "ABCDE-FGHIJ-23456-789AB-CDEFG-HIJKL-MNPQR-STUVW",
      }).success
    ).toBe(true);
    expect(totpChallengeCodeSchema.safeParse({ code: "1234567" }).success).toBe(
      false
    );
    expect(
      totpChallengeCodeSchema.safeParse({ code: "12345678" }).success
    ).toBe(false);
    expect(
      totpChallengeCodeSchema.safeParse({
        code: "- ( - - - - - - - - - - - - - - - -",
      }).success
    ).toBe(false);
  });
});
