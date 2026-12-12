import { describe, expect, it } from "vitest";
import { checkRegexPatternSafety } from "@/lib/security/regex-guard";

describe("Garde ReDoS (M-13)", () => {
  it("refuse un quantificateur imbriqué qui figerait l'event loop", () => {
    // `(a+)+$` sur 64 000 « a » non suivis de fin de chaîne est le cas
    // canonique : il doit être refusé AVANT compilation.
    expect(checkRegexPatternSafety("(a+)+$").ok).toBe(false);
    expect(checkRegexPatternSafety("(a*)*b").ok).toBe(false);
    expect(checkRegexPatternSafety("(?:\\w+\\s?)*").ok).toBe(false);
    expect(checkRegexPatternSafety("(a{1,}){2,}").ok).toBe(false);
  });

  it("refuse les références arrière, non analysables statiquement", () => {
    expect(checkRegexPatternSafety("(a)\\1").ok).toBe(false);
  });

  it("accepte les motifs courants et bornés", () => {
    expect(checkRegexPatternSafety("^[a-z]+@[a-z]+\\.[a-z]{2,}$").ok).toBe(
      true
    );
    expect(checkRegexPatternSafety("(foo|bar)+").ok).toBe(true);
    expect(checkRegexPatternSafety("(a{2,3})+").ok).toBe(true);
    expect(checkRegexPatternSafety("\\d{3}-\\d{4}").ok).toBe(true);
  });

  it("borne la longueur du motif", () => {
    expect(checkRegexPatternSafety("a".repeat(401)).ok).toBe(false);
    expect(checkRegexPatternSafety("a".repeat(400)).ok).toBe(true);
  });
});
