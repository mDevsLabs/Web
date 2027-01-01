import { describe, expect, it } from "vitest";
import {
  checkPasswordPolicy,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "@/lib/auth/password-policy";

const LONG_PASSWORD = "x".repeat(PASSWORD_MAX_LENGTH + 1);

describe("politique de mot de passe partagée (password-policy)", () => {
  it("borne la longueur minimale et maximale", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(checkPasswordPolicy("")).not.toBeNull();
    expect(checkPasswordPolicy("a")).not.toBeNull();
    expect(checkPasswordPolicy("1234567")).not.toBeNull();
    expect(checkPasswordPolicy("12345678")).toBeNull();
    expect(checkPasswordPolicy("x".repeat(PASSWORD_MAX_LENGTH))).toBeNull();
    expect(checkPasswordPolicy(LONG_PASSWORD)).not.toBeNull();
    expect(checkPasswordPolicy(42)).not.toBeNull();
  });

  it("mesure la borne bcrypt en octets UTF-8, pas en unités UTF-16", () => {
    // 30 emojis = 120 octets : `password.length` vaut 60 (unités UTF-16) et
    // laissait passer un mot de passe que bcrypt tronquait.
    expect(checkPasswordPolicy("😀".repeat(30))).not.toBeNull();
    // 20 emojis = 80 octets : encore au-delà de la limite bcrypt.
    expect(checkPasswordPolicy("😀".repeat(20))).not.toBeNull();
    // 16 emojis = 64 octets : admis.
    expect(checkPasswordPolicy("😀".repeat(16))).toBeNull();
  });
});
