// BUG-L08 / BUG-L10 — la connexion par mot de passe ne doit JAMAIS lever
// d'exception sur un hash absent, et un hash produit par la réinitialisation
// administrateur doit être vérifiable par le flux de connexion.
import { readFileSync } from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { describe, expect, it, vi } from "vitest";
import {
  createSafeBcryptCompare,
  TIMING_EQUALIZER_HASH,
} from "@/lib/auth/safe-bcrypt";

const realCompare = createSafeBcryptCompare((password, hash) =>
  bcrypt.compare(password, hash)
);

describe("safeBcryptCompare — hash absent (CWE-476)", () => {
  it.each([null, undefined, "", "   "])(
    "retourne false sans lever pour le hash %p",
    async (hash) => {
      const compare = vi.fn(async () => true);
      const safe = createSafeBcryptCompare(compare);

      await expect(safe("motdepasse", hash)).resolves.toBe(false);
      expect(compare).not.toHaveBeenCalled();
    }
  );

  it("exécute un compare factice à temps constant quand demandé", async () => {
    const compare = vi.fn(async () => false);
    const safe = createSafeBcryptCompare(compare);

    await expect(
      safe("motdepasse", null, { timingEqualizer: true })
    ).resolves.toBe(false);
    expect(compare).toHaveBeenCalledTimes(1);
    expect(compare).toHaveBeenCalledWith("motdepasse", TIMING_EQUALIZER_HASH);
  });

  it("un hash malformé est un refus, pas une exception", async () => {
    await expect(realCompare("motdepasse", "$2b$12$tronque")).resolves.toBe(
      false
    );
  });

  it("accepte un mot de passe correct et refuse un mauvais", async () => {
    const hash = await bcrypt.hash("MotDePasse!2026", 10);

    await expect(realCompare("MotDePasse!2026", hash)).resolves.toBe(true);
    await expect(realCompare("mauvais", hash)).resolves.toBe(false);
  });
});

describe("hachage administrateur — BUG-L10", () => {
  const files = [
    "app/(chat)/site/actions/admin-users.ts",
    "apps/site/app/actions/admin-users.ts",
  ];

  it.each(files)("%s n'utilise plus de repli PBKDF2", (file) => {
    const source = readFileSync(path.resolve(process.cwd(), file), "utf8");
    // La requête d'audit citée en commentaire est légitime ; c'est la
    // PRODUCTION d'un hash `$pbkdf2$` qui est interdite.
    expect(source).not.toMatch(/pbkdf2(Sync)?\s*\(/);
    expect(source).not.toMatch(/\$pbkdf2\$\$?\{/);
  });

  it.each(files)("%s hache en bcrypt avec le coût partagé", (file) => {
    const source = readFileSync(path.resolve(process.cwd(), file), "utf8");
    // L'hôte utilise `BCRYPT_ROUNDS` (12) ; la copie `apps/site` conserve son
    // propre coût. Les deux restent des bcrypt vérifiables.
    expect(source).toMatch(/bcrypt\.hash\(plainText,\s*(BCRYPT_ROUNDS|10)\)/);
  });

  it("le hash admin (coût 10) est vérifiable par le comparateur de connexion", async () => {
    // Même coût que `hashPassword` : la connexion doit accepter ce mot de passe.
    const hash = await bcrypt.hash("MotDePasse!2026", 10);

    expect(hash.startsWith("$2")).toBe(true);
    await expect(realCompare("MotDePasse!2026", hash)).resolves.toBe(true);
  });
});
