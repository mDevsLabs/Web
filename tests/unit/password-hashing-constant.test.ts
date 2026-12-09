import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BCRYPT_ROUNDS } from "@/lib/auth/password-hashing";

const HASHING_SOURCES = [
  "lib/auth/server-auth.ts",
  "app/(chat)/site/actions/admin-users.ts",
];

describe("Coût bcrypt unique (F-05)", () => {
  it("fixe le coût à 12", () => {
    expect(BCRYPT_ROUNDS).toBe(12);
  });

  it("aucune écriture de mot de passe ne code un coût en dur", () => {
    for (const relative of HASHING_SOURCES) {
      const source = readFileSync(
        path.join(process.cwd(), relative),
        "utf8"
      );
      // Les appels de hachage doivent consommer la constante partagée ; un
      // littéral `10` réintroduirait le hash plus faible côté Next.
      const hardCoded = source.match(/bcrypt\.hash\([^)]*,\s*\d+\s*\)/g);
      expect(hardCoded, `${relative} code un coût bcrypt en dur`).toBeNull();
      if (source.includes("bcrypt.hash(")) {
        expect(source).toContain("BCRYPT_ROUNDS");
      }
    }
  });
});
