import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AGE_CONFIRMATION_STORAGE_KEY,
  AGE_CONFIRMATION_VALUE,
  isStoredAgeConfirmation,
} from "@/lib/blackline/age-confirmation";

const ROOT = process.cwd();

/**
 * La mémorisation de la confirmation d'âge est un opt-out LOCAL.
 *
 * Elle ne doit accepter qu'une valeur versionnée exacte — une donnée absente,
 * inconnue ou corrompue vaut « non confirmé » — et n'être écrite qu'après une
 * acceptation explicite depuis l'hôte.
 */
describe("mémorisation locale de la confirmation d'âge", () => {
  it("n'accepte que la valeur versionnée exacte", () => {
    expect(isStoredAgeConfirmation(AGE_CONFIRMATION_VALUE)).toBe(true);
    expect(isStoredAgeConfirmation(null)).toBe(false);
    expect(isStoredAgeConfirmation("")).toBe(false);
    expect(isStoredAgeConfirmation("true")).toBe(false);
    expect(isStoredAgeConfirmation("pegi-16:v2")).toBe(false);
  });

  it("utilise une clé namespacée et versionnée", () => {
    expect(AGE_CONFIRMATION_STORAGE_KEY).toBe("mai.blackline.age-confirmation");
    expect(AGE_CONFIRMATION_VALUE).toBe("pegi-16:v1");
  });

  it("reste fail-safe : toute lecture ou écriture est protégée", () => {
    const source = readFileSync(
      join(ROOT, "lib/blackline/age-confirmation.ts"),
      "utf8"
    );
    expect(source).toContain("try {");
    expect(source).toContain("catch {");
    expect(source).not.toContain("server-only");
  });

  it("n'écrit qu'après une acceptation explicite", () => {
    const host = readFileSync(
      join(ROOT, "components/blackline/blackline-host.tsx"),
      "utf8"
    );
    expect(host).toContain('result === "accepted" && remember');
    expect(host).toContain("storeAgeConfirmation()");
  });
});
