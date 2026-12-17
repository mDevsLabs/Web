import { describe, expect, it } from "vitest";
import { MAX_VERIFICATION_ATTEMPTS } from "@/lib/auth/verification";

describe("règles de vérification", () => {
  it("limite le nombre de tentatives à 5", () => {
    expect(MAX_VERIFICATION_ATTEMPTS).toBe(5);
  });
});
